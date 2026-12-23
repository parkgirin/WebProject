import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRig } from "../src/rig/default-rig.ts";
import { renderSvgEditor } from "../src/editor/svg-editor.ts";
import type { EditorViewState } from "../src/editor/types.ts";
import { applyArmsDownPose } from "../src/presets/pose-presets.ts";
import { getCameraFacingLimbSurface, getCommonSphereTangentPlane, getCommonSphereTangentPlanes, getJointTubeSurface, getJointViewRadius, getJointWorldTransform, getProjectedCircleConnectionSurface, getProjectedTubeGeometry, PROJECTION_ORIGIN, projectPoint, projectSphereCircle } from "../src/rig/geometry.ts";
import { RigState } from "../src/rig/rig-state.ts";
import { applyAvatarProportionPreset } from "../src/presets/avatar-presets.ts";

const torsoSurfacePoints = (markup: string) => {
  const value = markup.match(/data-face-id="torso" data-torso-surface[^>]* points="([^"]+)/)?.[1];
  return value?.split(" ").map((point) => {
    const [x, y] = point.split(",").map(Number);
    return { x, y };
  });
};

test("limb tube creates circular eight-sided surfaces from joint x/y/z coordinates", () => {
  const rig = createDefaultRig();
  const shoulder = rig.joints.find((joint) => joint.id === "left-shoulder")!;
  const elbow = rig.joints.find((joint) => joint.id === "left-elbow")!;
  elbow.z = 48;
  const surface = getJointTubeSurface(rig, shoulder.id, elbow.id);

  assert.equal(surface.length, 8);
  for (const quad of surface) {
    for (const point of [quad.points[0], quad.points[1]]) {
      const distance = Math.hypot(point.x - 268, point.y - 224, point.z - shoulder.z);
      assert.ok(Math.abs(distance - shoulder.radius) < 1e-8);
    }
  }
  assert.ok(surface.some((quad) => quad.points.some((point) => point.z !== 0)));
});

test("perspective strength changes projection only and does not rotate the authored limb surface", () => {
  const rig = createDefaultRig();
  rig.viewYRotation = 35;
  rig.worldRotation = { x: 18, y: -27, z: 12 };
  rig.projectionStrength = 0;
  const flatSurface = getCameraFacingLimbSurface(rig, "left-shoulder", "left-elbow")!;
  const flatTube = getJointTubeSurface(rig, "left-shoulder", "left-elbow");

  rig.projectionStrength = 100;
  const perspectiveSurface = getCameraFacingLimbSurface(rig, "left-shoulder", "left-elbow")!;
  const perspectiveTube = getJointTubeSurface(rig, "left-shoulder", "left-elbow");

  assert.deepEqual(perspectiveSurface.points, flatSurface.points);
  assert.deepEqual(
    perspectiveTube.map((quad) => quad.points),
    flatTube.map((quad) => quad.points),
  );
  assert.notDeepEqual(
    perspectiveSurface.points.map((point) => projectPoint(rig, point, point.z)),
    flatSurface.points.map((point) => projectPoint({ ...rig, projectionStrength: 0 }, point, point.z)),
  );
});

test("world Z rotation is applied exactly once to limb centres and surface sections", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.viewYRotation = 0;
  rig.worldRotation = { x: 0, y: 0, z: 0 };
  const unrotated = getCameraFacingLimbSurface(rig, "left-shoulder", "left-elbow")!.points
    .map((point) => projectPoint(rig, point, point.z));

  rig.worldRotation = { x: 0, y: 0, z: 90 };
  const rotated = getCameraFacingLimbSurface(rig, "left-shoulder", "left-elbow")!.points
    .map((point) => projectPoint(rig, point, point.z));
  const expected = unrotated.map((point) => ({
    x: PROJECTION_ORIGIN.x - (point.y - PROJECTION_ORIGIN.y),
    y: PROJECTION_ORIGIN.y + (point.x - PROJECTION_ORIGIN.x),
  }));

  rotated.forEach((point, index) => {
    assert.ok(Math.abs(point.x - expected[index].x) < 1e-8);
    assert.ok(Math.abs(point.y - expected[index].y) < 1e-8);
  });
});

test("X and Y world rotations use the shared sphere projection in actual SVG output", () => {
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  for (const worldRotation of [{ x: 32, y: 0, z: 0 }, { x: 0, y: -57, z: 0 }]) {
    const rig = createDefaultRig();
    rig.worldRotation = worldRotation;
    rig.projectionStrength = 35;
    const host = { innerHTML: "" } as SVGSVGElement;
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

    const match = host.innerHTML.match(/<circle class="body-joint" data-body-joint data-joint-id="left-elbow" cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/);
    assert.ok(match, `missing projected elbow at ${JSON.stringify(worldRotation)}`);
    const joint = rig.joints.find((candidate) => candidate.id === "left-elbow")!;
    const world = getJointWorldTransform(rig, joint.id);
    const bodyRadius = (joint.bodyRadius ?? joint.radius) * getJointViewRadius(rig, joint) / joint.radius;
    const expected = projectSphereCircle(rig, world, joint.z, bodyRadius);

    assert.ok(Math.abs(Number(match[1]) - expected.center.x) < 1e-8);
    assert.ok(Math.abs(Number(match[2]) - expected.center.y) < 1e-8);
    assert.ok(Math.abs(Number(match[3]) - expected.radius) < 1e-8);
    assert.match(host.innerHTML, /data-face-id="left-upper-arm"/);
    assert.doesNotMatch(host.innerHTML, /(?:NaN|Infinity)/);
  }
});

test("far body parts do not erase a nearer joint outline", () => {
  const rig = createDefaultRig();
  rig.worldRotation = { x: 0, y: -79, z: 0 };
  rig.projectionStrength = 35;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const maskFor = (jointId: string) => host.innerHTML.match(new RegExp(
    `<mask[^>]*data-outline-mask-joint-id="${jointId}"[^>]*>([\\s\\S]*?)<\\/mask>`,
  ))?.[1] ?? "";
  const nearMask = maskFor("right-wrist");
  const farMask = maskFor("left-wrist");

  assert.ok(nearMask);
  assert.ok(farMask);
  assert.doesNotMatch(nearMask, /data-mask-joint-id="left-wrist"/);
  assert.doesNotMatch(nearMask, /data-mask-face-id="left-lower-arm"/);
  assert.match(farMask, /data-mask-joint-id="right-wrist"/);
  assert.match(host.innerHTML, /body-joint-outline[^>]*mask="url\(#joint-outline-mask-/);
  assert.doesNotMatch(host.innerHTML, /body-occlusion-mask-/);
});

test("connected tubes always erase their shared interior joint arcs", () => {
  const rig = createDefaultRig();
  const elbow = rig.joints.find((joint) => joint.id === "left-elbow")!;
  const shoulder = rig.joints.find((joint) => joint.id === "left-shoulder")!;
  // Put the joints above their attached surfaces in authored layer order.
  // Connectivity must still remove the interior seam.
  elbow.renderOrder = 1000;
  shoulder.renderOrder = 1000;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const maskFor = (jointId: string) => host.innerHTML.match(new RegExp(
    `<mask[^>]*data-outline-mask-joint-id="${jointId}"[^>]*>([\\s\\S]*?)<\\/mask>`,
  ))?.[1] ?? "";

  assert.match(maskFor("left-elbow"), /data-mask-face-id="left-upper-arm"/);
  assert.match(maskFor("left-elbow"), /data-mask-face-id="left-lower-arm"/);
  assert.match(maskFor("left-shoulder"), /data-mask-surface-id="peer-capsule:shoulder-band"/);
  assert.match(maskFor("left-shoulder"), /data-mask-surface-id="torso-surface"/);
});

test("tube junctions connect when authored edges share their end joint", () => {
  const rig = createDefaultRig();
  const upperArm = rig.faces.find((face) => face.id === "left-upper-arm")!;
  const lowerArm = rig.faces.find((face) => face.id === "left-lower-arm")!;
  // Both lines terminate at the elbow. Frame triangles use this winding
  // regularly, so the join cannot depend on one line starting there.
  upperArm.cameraFacingLimb = { startJointId: "left-shoulder", endJointId: "left-elbow" };
  lowerArm.cameraFacingLimb = { startJointId: "left-wrist", endJointId: "left-elbow" };
  rig.joints.find((joint) => joint.id === "left-elbow")!.bodyVisible = false;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-bridge-joint-id="left-elbow"/);
});

test("projected circle connections follow the two common external tangents", () => {
  const start = { x: 80, y: 120 };
  const end = { x: 230, y: 210 };
  const startRadius = 24;
  const endRadius = 38;
  const points = getProjectedCircleConnectionSurface(start, end, startRadius, endRadius)!;

  for (const [startPoint, endPoint] of [[points[0], points[1]], [points[3], points[2]]] as const) {
    const edge = { x: endPoint.x - startPoint.x, y: endPoint.y - startPoint.y };
    const startNormal = { x: startPoint.x - start.x, y: startPoint.y - start.y };
    const endNormal = { x: endPoint.x - end.x, y: endPoint.y - end.y };
    assert.ok(Math.abs(Math.hypot(startNormal.x, startNormal.y) - startRadius) < 1e-8);
    assert.ok(Math.abs(Math.hypot(endNormal.x, endNormal.y) - endRadius) < 1e-8);
    assert.ok(Math.abs(startNormal.x * edge.x + startNormal.y * edge.y) < 1e-8);
    assert.ok(Math.abs(endNormal.x * edge.x + endNormal.y * edge.y) < 1e-8);
  }
});

test("frame faces use the outward common tangent plane of their three spheres", () => {
  const spheres = [
    { center: { x: 0, y: 0, z: 0 }, radius: 2 },
    { center: { x: 8, y: 0, z: 0 }, radius: 3 },
    { center: { x: 1, y: 7, z: 1 }, radius: 1.5 },
  ] as const;
  const interior = { x: 2, y: 2, z: -10 };
  const plane = getCommonSphereTangentPlane([...spheres], interior)!;

  assert.ok(plane);
  const interiorDistance = plane.normal.x * interior.x + plane.normal.y * interior.y
    + plane.normal.z * interior.z - plane.offset;
  assert.ok(interiorDistance < 0);
  plane.contacts.forEach((contact, index) => {
    const sphere = spheres[index];
    assert.ok(Math.abs(Math.hypot(
      contact.x - sphere.center.x,
      contact.y - sphere.center.y,
      contact.z - sphere.center.z,
    ) - sphere.radius) < 1e-8);
    assert.ok(Math.abs(
      plane.normal.x * contact.x + plane.normal.y * contact.y + plane.normal.z * contact.z - plane.offset,
    ) < 1e-8);
  });
});

test("a frame face derives two stable non-parallel tangent surfaces from unequal spheres", () => {
  const spheres = [
    { center: { x: 0, y: 0, z: 0 }, radius: 2 },
    { center: { x: 8, y: 0, z: 0 }, radius: 3 },
    { center: { x: 1, y: 7, z: 1 }, radius: 1.5 },
  ] as const;
  const planes = getCommonSphereTangentPlanes([...spheres]);

  assert.equal(planes.length, 2);
  assert.ok(Math.abs(
    planes[0].normal.x * planes[1].normal.x
      + planes[0].normal.y * planes[1].normal.y
      + planes[0].normal.z * planes[1].normal.z
    + 1,
  ) > 1e-4, "unequal sphere surfaces are not forced into parallel opposite planes");
  for (const plane of planes) {
    plane.contacts.forEach((contact, index) => {
      const sphere = spheres[index];
      assert.ok(Math.abs(Math.hypot(
        contact.x - sphere.center.x,
        contact.y - sphere.center.y,
        contact.z - sphere.center.z,
      ) - sphere.radius) < 1e-8);
      assert.ok(Math.abs(
        plane.normal.x * contact.x + plane.normal.y * contact.y + plane.normal.z * contact.z - plane.offset,
      ) < 1e-8);
    });
  }
});

test("frame faces do not invent a centre-plane fill when three spheres have no common tangent plane", () => {
  const plane = getCommonSphereTangentPlane([
    { center: { x: 0, y: 0, z: 0 }, radius: 10 },
    { center: { x: 1, y: 0, z: 0 }, radius: 1 },
    { center: { x: 0, y: 1, z: 0 }, radius: 1 },
  ], { x: 0, y: 0, z: -10 });

  assert.equal(plane, null);
});

test("a tangent-frame boundary case emits no zero-area triangle", () => {
  const radius = 1 + 1 / Math.sqrt(2);
  const planes = getCommonSphereTangentPlanes([
    { center: { x: 0, y: 0, z: 0 }, radius: 1 },
    { center: { x: 1, y: 0, z: 0 }, radius },
    { center: { x: 0, y: 1, z: 0 }, radius },
  ]);

  assert.equal(planes.length, 0);
});

test("equal projected radii retain the perpendicular capsule rule", () => {
  assert.deepEqual(
    getProjectedCircleConnectionSurface({ x: 0, y: 0 }, { x: 0, y: 40 }, 10, 10),
    [{ x: -10, y: 0 }, { x: -10, y: 40 }, { x: 10, y: 40 }, { x: 10, y: 0 }],
  );
});

test("tube side silhouettes and terminal caps share the same projected 3D rings", () => {
  const rig = createDefaultRig();
  rig.viewYRotation = 37;
  rig.worldRotation = { x: 24, y: -31, z: 13 };
  rig.projectionStrength = 48;
  const geometry = getProjectedTubeGeometry(
    rig,
    { x: 120, y: 160, z: -18 },
    { x: 245, y: 285, z: 52 },
    18,
    31,
  );

  assert.ok(geometry);
  assert.ok(geometry.startSection.includes(geometry.side[0]));
  assert.ok(geometry.endSection.includes(geometry.side[1]));
  assert.ok(geometry.endSection.includes(geometry.side[2]));
  assert.ok(geometry.startSection.includes(geometry.side[3]));
  assert.notEqual(geometry.side[0], geometry.side[3]);
  assert.notEqual(geometry.side[1], geometry.side[2]);
});

test("unequal sphere tubes use external tangent contact rings", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.viewYRotation = 0;
  rig.worldRotation = { x: 0, y: 0, z: 0 };
  const start = { x: 100, y: 100, z: 0 };
  const end = { x: 300, y: 100, z: 0 };
  const geometry = getProjectedTubeGeometry(rig, start, end, 10, 30)!;
  const tangentScale = Math.sqrt(1 - .1 ** 2);

  assert.ok(Math.abs(geometry.startSectionRadius - 10 * tangentScale) < 1e-8);
  assert.ok(Math.abs(geometry.endSectionRadius - 30 * tangentScale) < 1e-8);
  assert.deepEqual(geometry.startCenter, projectPoint(rig, { x: 99, y: 100 }, 0));
  assert.deepEqual(geometry.endCenter, projectPoint(rig, { x: 297, y: 100 }, 0));
});

test("tube section sample identities do not rotate with the camera", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  const start = { x: 300, y: 300, z: 0 };
  const end = { x: 300, y: 300, z: 100 };
  rig.viewYRotation = -1;
  const before = getProjectedTubeGeometry(rig, start, end, 20, 20)!.startSection[0];
  rig.viewYRotation = 1;
  const after = getProjectedTubeGeometry(rig, start, end, 20, 20)!.startSection[0];

  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 5);
});

test("bent legs keep their outer silhouettes without synthetic joint seams", () => {
  const rig = createDefaultRig();
  const leftKnee = rig.joints.find((joint) => joint.id === "left-knee")!;
  const rightKnee = rig.joints.find((joint) => joint.id === "right-knee")!;
  const leftAnkle = rig.joints.find((joint) => joint.id === "left-ankle")!;
  const rightAnkle = rig.joints.find((joint) => joint.id === "right-ankle")!;
  leftKnee.x -= 34;
  rightKnee.x += 26;
  leftAnkle.x += 18;
  rightAnkle.x -= 12;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  for (const faceId of ["left-upper-leg", "left-lower-leg", "right-upper-leg", "right-lower-leg"]) {
    assert.match(host.innerHTML, new RegExp(`data-face-id="${faceId}"[\\s\\S]*?data-face-outline-id="${faceId}"`));
  }
  assert.doesNotMatch(host.innerHTML, /data-leg-gap-outline/);
  assert.doesNotMatch(host.innerHTML, /data-bend-crease-joint-id=/);
  assert.doesNotMatch(host.innerHTML, /data-bend-mask-joint-id=/);
});

test("leg outlines stay inside their depth-masked surface items", () => {
  const rig = createDefaultRig();
  for (const jointId of ["left-hip", "left-knee", "left-ankle"]) {
    rig.joints.find((joint) => joint.id === jointId)!.z = -30;
  }
  for (const jointId of ["right-hip", "right-knee", "right-ankle"]) {
    rig.joints.find((joint) => joint.id === jointId)!.z = 30;
  }
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.doesNotMatch(host.innerHTML, /data-leg-gap-outline/);
  for (const faceId of ["left-upper-leg", "right-upper-leg"]) {
    assert.match(host.innerHTML, new RegExp(
      `<g class="body-face-item"[^>]*>[\\s\\S]*?data-face-id="${faceId}"[\\s\\S]*?data-face-outline-id="${faceId}"`,
    ));
  }
});

test("camera-facing limb uses the apparent sphere circles instead of authored axis endpoints", () => {
  const rig = createDefaultRig();
  const surface = getCameraFacingLimbSurface(rig, "left-shoulder", "left-elbow")!;
  const shoulder = rig.joints.find((joint) => joint.id === "left-shoulder")!;
  const first = surface.points[0];
  const last = surface.points[3];

  assert.equal(first.x, last.x);
  assert.equal(first.z, last.z);
  assert.equal(Math.abs(first.y - last.y), shoulder.radius * 2);

  rig.viewYRotation = 90;
  const sideSurface = getCameraFacingLimbSurface(rig, "left-shoulder", "left-elbow")!;
  const sideFirst = projectPoint(rig, sideSurface.points[0], sideSurface.points[0].z);
  const sideLast = projectPoint(rig, sideSurface.points[3], sideSurface.points[3].z);
  assert.ok(Math.abs(sideFirst.x - sideLast.x) > 1);
  assert.ok(Math.abs(sideFirst.y - sideLast.y) < 1e-8);
});

test("saved standard rigs migrate their limb faces to camera-facing rendering", () => {
  const rig = createDefaultRig();
  rig.joints = rig.joints.filter((joint) => joint.id !== "neck-base");
  rig.peerGroups.find((group) => group.id === "shoulder-band")!.centerJointId = "chest";
  rig.joints.find((joint) => joint.id === "chest")!.isVirtual = true;
  for (const face of rig.faces) delete face.cameraFacingLimb;
  new RigState(rig);
  assert.deepEqual(rig.faces.find((face) => face.id === "left-upper-arm")?.cameraFacingLimb, {
    startJointId: "left-shoulder", endJointId: "left-elbow",
  });
  assert.deepEqual(rig.faces.find((face) => face.id === "neck")?.cameraFacingLimb, {
    startJointId: "neck-base", endJointId: "head",
  });
  const neckBase = rig.joints.find((joint) => joint.id === "neck-base");
  assert.equal(neckBase?.parentJointId, "chest");
  assert.equal(neckBase?.bodyVisible, true);
  assert.equal(rig.peerGroups.find((group) => group.id === "shoulder-band")?.centerJointId, undefined);
  assert.equal(rig.joints.find((joint) => joint.id === "chest")?.isVirtual, undefined);
});

test("neck uses the same sphere-tangent tube boundary as limbs", () => {
  const rig = createDefaultRig();
  const neckBase = rig.joints.find((joint) => joint.id === "neck-base")!;
  const head = rig.joints.find((joint) => joint.id === "head")!;
  neckBase.radius = 20;
  head.radius = 12;
  head.z = 36;

  const surface = getCameraFacingLimbSurface(rig, "neck-base", "head")!;
  const start = getJointWorldTransform(rig, "neck-base");
  const end = getJointWorldTransform(rig, "head");
  const distance = Math.hypot(end.x - start.x, end.y - start.y, head.z - neckBase.z);
  const tangentScale = Math.sqrt(1 - ((neckBase.radius - head.radius) / distance) ** 2);

  assert.ok(surface);
  assert.ok(Math.abs(Math.hypot(
    surface.points[0].x - surface.points[3].x,
    surface.points[0].y - surface.points[3].y,
    surface.points[0].z - surface.points[3].z,
  ) - neckBase.radius * tangentScale * 2) < 1e-8);
  assert.ok(Math.abs(Math.hypot(
    surface.points[1].x - surface.points[2].x,
    surface.points[1].y - surface.points[2].y,
    surface.points[1].z - surface.points[2].z,
  ) - head.radius * tangentScale * 2) < 1e-8);
});

test("head, neck-base, and torso clip the neck through shared local-depth masks", () => {
  const rig = createDefaultRig();
  rig.worldRotation = { x: 18, y: -42, z: -34 };
  rig.projectionStrength = 35;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-connected-sphere-outline-face-id="neck"/);
  assert.match(host.innerHTML, /data-connected-sphere-tube-outline[^>]*data-face-outline-id="neck"/);
  const neckTubeMask = host.innerHTML.match(/<mask[^>]*data-tube-occlusion-face-id="neck"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  assert.match(neckTubeMask, /data-tube-depth-occluder="shape:head-base"/);
  assert.doesNotMatch(host.innerHTML, /data-capsule-chain-outline="shoulder-chest"/);
  assert.match(host.innerHTML, /<mask[^>]*data-polygon-tube-occlusion-face-id="neck"/);
  assert.doesNotMatch(host.innerHTML, /data-polygon-depth-occluder="peer-capsule:shoulder-band"/);
  assert.doesNotMatch(host.innerHTML, /torso-connection-outline-mask-neck/);
  assert.doesNotMatch(host.innerHTML, /<mask id="surface-occlusion-mask-neck"/);
  const neckStart = host.innerHTML.indexOf('data-render-surface="face:neck"');
  const neckEnd = host.innerHTML.indexOf('data-render-surface="', neckStart + 30);
  const neckMarkup = host.innerHTML.slice(neckStart, neckEnd >= 0 ? neckEnd : undefined);
  assert.match(neckMarkup, /data-tube-cap="end"/);
  assert.doesNotMatch(host.innerHTML, /data-surface-intersection-face-id="neck"/);
  assert.doesNotMatch(host.innerHTML, /data-tube-section-face-id="neck"/);
  assert.doesNotMatch(host.innerHTML, /data-surface-occlusion-face-id="left-upper-arm"/);
});

test("the mask toggle keeps complete geometry and disables every mask application", () => {
  const rig = createDefaultRig();
  rig.worldRotation = { x: 18, y: -42, z: -34 };
  rig.projectionStrength = 35;
  const render = (masksEnabled: boolean) => {
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, masksEnabled, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
      paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    return host.innerHTML;
  };

  const masked = render(true);
  const unmasked = render(false);
  const bodyMarkup = (svg: string) => svg.match(/<g data-layer="body"[\s\S]*?<g data-layer="editor-guides">/)?.[0] ?? "";

  assert.match(masked, /<mask[^>]*data-surface-occlusion-face-id="neck"/);
  assert.match(bodyMarkup(masked), /mask="url\(#(?:surface-occlusion-mask-|polygon-tube-occlusion-mask-)/);
  assert.match(bodyMarkup(masked), /class="body-face body-composite-fill connection-interior-cover"[^>]*data-connection-coverage/);
  assert.match(bodyMarkup(unmasked), /class="show-outlines show-source-outlines"/);
  assert.doesNotMatch(unmasked, /<mask\b/, "mask-disabled rendering must not build SVG mask definitions");
  assert.doesNotMatch(bodyMarkup(unmasked), /mask="url\(#/);
  assert.doesNotMatch(bodyMarkup(unmasked), /data-connection-coverage/);
  assert.match(bodyMarkup(unmasked), /class="body-face"[^>]*data-torso-(?:surface|transition|depth-patches)/);
  assert.equal(
    (masked.match(/data-face-id="neck"/g) ?? []).length,
    (unmasked.match(/data-face-id="neck"/g) ?? []).length,
  );
});

test("mask-disabled rendering does not construct surface visibility masks", () => {
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: false, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, createDefaultRig(), { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.doesNotMatch(host.innerHTML, /<mask\b/);
  assert.doesNotMatch(host.innerHTML, /data-surface-visibility-id=/);
  assert.doesNotMatch(host.innerHTML, /data-(?:tube|sphere|polygon|surface)-depth-occluder=/);
});

test("spheres connected to tubes expose only their joined outer contour", () => {
  const state = new RigState(createDefaultRig());
  state.rotateJointsInCameraPlane(["left-wrist"], 70);
  const rig = state.rig;
  const render = (masksEnabled: boolean) => {
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, masksEnabled, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
      paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    return host.innerHTML;
  };
  const jointMarkup = (html: string, jointId: string) => {
    const start = html.indexOf(`data-render-surface="joint:${jointId}"`);
    const end = html.indexOf('data-render-surface="', start + 30);
    assert.ok(start >= 0);
    return html.slice(start, end >= 0 ? end : undefined);
  };

  for (const markup of [render(false), render(true)]) {
    const elbow = jointMarkup(markup, "left-elbow");
    assert.match(elbow, /data-shared-tube-joint-outline/);
    assert.doesNotMatch(elbow, /<circle class="body-joint-outline"/);
    const wrist = jointMarkup(markup, "left-wrist");
    assert.match(wrist, /data-shared-tube-joint-outline/);
    assert.doesNotMatch(wrist, /<circle class="body-joint-outline"/);
    const lowerArmStart = markup.indexOf('data-render-surface="face:left-lower-arm"');
    const lowerArmEnd = markup.indexOf('data-render-surface="', lowerArmStart + 30);
    const lowerArm = markup.slice(lowerArmStart, lowerArmEnd >= 0 ? lowerArmEnd : undefined);
    assert.match(lowerArm, /data-connected-sphere-tube-outline/);
    const headStart = markup.indexOf('data-render-surface="shape:head-base"');
    const headEnd = markup.indexOf('data-render-surface="', headStart + 30);
    const head = markup.slice(headStart, headEnd >= 0 ? headEnd : undefined);
    assert.match(head, /data-connected-tube-sphere-outline/);
    assert.doesNotMatch(head, /<circle class="body-face-outline"/);
  }
});

test("unmasked source geometry stays inspectable from front, side, rear-side, and oblique views", () => {
  const rotations = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 90, z: 0 },
    { x: 0, y: -120, z: 0 },
    { x: 20, y: -45, z: -15 },
  ];
  for (const worldRotation of rotations) {
    const rig = createDefaultRig();
    rig.worldRotation = worldRotation;
    rig.projectionStrength = 35;
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, masksEnabled: false, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
      paintPaletteId: null,
    };

    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    const body = host.innerHTML.match(/<g data-layer="body"[\s\S]*?<g data-layer="editor-guides">/)?.[0] ?? "";

    assert.match(body, /class="show-outlines show-source-outlines"/);
    assert.doesNotMatch(body, /mask="url\(#/);
    assert.match(body, /<(?:circle|polygon) class="body-joint"[^>]*data-body-joint/);
    assert.match(body, /class="body-face"[^>]*data-peer-capsule/);
    assert.doesNotMatch(body, /data-connection-coverage/);
    assert.match(body, /class="body-face"[^>]*data-torso-(?:surface|transition|depth-patches)/);
    assert.doesNotMatch(body, /(?:NaN|Infinity)/);
  }
});

test("surface debug colors expose registered point, line, and face primitives", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: false, surfaceDebugColorsEnabled: true,
    selectedFaceId: null, selectedTarget: "joint", inspectorTab: "selection",
    editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const body = host.innerHTML.match(/<g data-layer="body"[\s\S]*?<g data-layer="editor-guides">/)?.[0] ?? "";

  assert.match(body, /class="show-outlines show-source-outlines show-surface-debug-colors"/);
  assert.match(body, /data-render-surface="joint:[^"]+" data-render-primitive="point"/);
  assert.match(body, /data-render-surface="face:[^"]+" data-render-primitive="line"/);
  assert.match(body, /data-render-surface="(?:shoulder-chest|chest-waist|waist-hip)-surface" data-render-primitive="face"/);
  assert.doesNotMatch(body, /data-connection-coverage/);
});

test("masked surface debug colors retain registered connection coverage faces", () => {
  const state = new RigState(createDefaultRig());
  applyAvatarProportionPreset(state, "female-trapezoid");
  state.rig.viewYRotation = 56;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: true, surfaceDebugColorsEnabled: true,
    selectedFaceId: null, selectedTarget: "joint", inspectorTab: "selection",
    editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const body = host.innerHTML.match(/<g data-layer="body"[\s\S]*?<g data-layer="editor-guides">/)?.[0] ?? "";

  assert.match(body, /class="show-outlines show-surface-debug-colors"/);
  for (const id of ["shoulder-chest-surface", "chest-waist-surface", "waist-hip-surface"]) {
    assert.match(body, new RegExp(`data-render-surface="${id}:coverage"[^>]*data-render-primitive="face"`));
  }
  assert.equal((body.match(/class="body-face body-composite-fill connection-interior-cover"/g) ?? []).length, 3);
});

test("continuous peer sections do not depth-mask their own frame connection", () => {
  const rig = createDefaultRig();
  rig.worldRotation = { x: 18, y: -42, z: -34 };
  rig.projectionStrength = 35;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-peer-group-id="shoulder-band"/);
  const shoulderMask = host.innerHTML.match(
    /<mask[^>]*data-polygon-tube-occlusion-face-id="shoulder-band"[^>]*>([\s\S]*?)<\/mask>/,
  )?.[1] ?? "";
  // The peer capsule and a sheet that references both endpoint joints are one
  // continuous frame section. They must not cut a sampled crack through each
  // other; unrelated overlapping surfaces remain eligible occluders.
  assert.doesNotMatch(shoulderMask, /data-polygon-depth-occluder="(?:torso-surface(?::opposite)?|shoulder-chest-surface)"/);
});

test("upper arms join the shoulder frame while the neck owns an independent chest sphere", () => {
  const rig = createDefaultRig();
  const shoulderGroup = rig.peerGroups.find((group) => group.id === "shoulder-band")!;
  const neckBase = rig.joints.find((joint) => joint.id === "neck-base")!;
  assert.equal(shoulderGroup.centerJointId, undefined);
  assert.equal(neckBase.parentJointId, "chest");
  assert.equal(neckBase.bodyVisible, true);
  assert.deepEqual(rig.faces.find((face) => face.id === "neck")?.cameraFacingLimb, {
    startJointId: "neck-base", endJointId: "head",
  });
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, masksEnabled: true,
    selectedFaceId: null, selectedTarget: "joint", inspectorTab: "selection",
    editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-continuity-outline="torso-frame"/);
  const neckStart = host.innerHTML.indexOf('data-render-surface="face:neck"');
  const neckEnd = host.innerHTML.indexOf('data-render-surface="', neckStart + 30);
  const neckMarkup = host.innerHTML.slice(neckStart, neckEnd >= 0 ? neckEnd : undefined);
  assert.ok(neckStart >= 0);
  assert.match(neckMarkup, /data-connected-sphere-tube-outline[^>]*data-face-outline-id="neck"/);
  assert.match(host.innerHTML, /data-render-surface="joint:neck-base"/);
  assert.match(host.innerHTML, /data-shared-tube-joint-outline/);
});

test("a shared shoulder sphere removes its tube-overlapped arc at every arm depth", () => {
  const renderOutline = (armDepth: number, upperArmVisible: boolean) => {
    const rig = createDefaultRig();
    rig.perspectiveEnabled = false;
    rig.joints.find((joint) => joint.id === "left-elbow")!.z = armDepth;
    rig.faces.find((face) => face.id === "left-upper-arm")!.visible = upperArmVisible;
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, hideSameJointEdges: true, masksEnabled: true,
      selectedFaceId: null, selectedTarget: "joint", inspectorTab: "selection",
      editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    return host.innerHTML.match(/data-continuity-outline="torso-frame" d="([^"]+)"/)?.[1] ?? "";
  };
  const pathLength = (path: string) => [...path.matchAll(
    /M (-?[\d.e+]+) (-?[\d.e+]+) L (-?[\d.e+]+) (-?[\d.e+]+)/gi,
  )].reduce((sum, match) => sum + Math.hypot(
    Number(match[3]) - Number(match[1]), Number(match[4]) - Number(match[2]),
  ), 0);

  for (const depth of [-120, 120]) {
    const connected = renderOutline(depth, true);
    const exposedSphere = renderOutline(depth, false);
    assert.ok(connected && exposedSphere);
    const connectedLength = pathLength(connected);
    const exposedLength = pathLength(exposedSphere);
    assert.ok(connectedLength < exposedLength - 1e-4,
      `a connected upper arm must remove the internal arc of its shared shoulder sphere (${connectedLength} < ${exposedLength})`);
  }
});

test("arm depth does not delete non-sphere torso silhouette segments", () => {
  const renderOutline = (armDepth: number) => {
    const rig = createDefaultRig();
    rig.perspectiveEnabled = false;
    const elbow = rig.joints.find((joint) => joint.id === "left-elbow")!;
    const wrist = rig.joints.find((joint) => joint.id === "left-wrist")!;
    // Fold the upper arm across the body so its projected tube crosses the
    // torso boundary, then move that projected overlap in front of or behind
    // the body without changing the 2D pose.
    elbow.x = 150;
    elbow.y = 110;
    elbow.z = armDepth;
    wrist.x = 80;
    wrist.y = 60;
    wrist.z = armDepth;
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, hideSameJointEdges: true, masksEnabled: true,
      selectedFaceId: null, selectedTarget: "joint", inspectorTab: "selection",
      editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    return host.innerHTML.match(/data-continuity-outline="torso-frame" d="([^"]+)"/)?.[1] ?? "";
  };

  const frontOutline = renderOutline(120);
  const backOutline = renderOutline(-120);
  assert.ok(frontOutline);
  assert.ok(backOutline);
  assert.equal(
    (backOutline.match(/\bM /g) ?? []).length,
    (frontOutline.match(/\bM /g) ?? []).length,
    "changing arm depth must not delete additional torso sheet segments",
  );
});

test("neck-base sphere attachment is driven by endpoint references instead of the face id", () => {
  const rig = createDefaultRig();
  rig.faces.find((face) => face.id === "neck")!.id = "cervical-tube";
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-connected-sphere-tube-outline[^>]*data-face-outline-id="cervical-tube"/);
  assert.match(host.innerHTML, /data-render-surface="joint:neck-base"/);
  assert.doesNotMatch(host.innerHTML, /torso-connection-outline-mask-neck/);
});

test("joint-centred artwork uses the common endpoint contour rule without a head-specific branch", () => {
  const rig = createDefaultRig();
  rig.artShapes!.find((shape) => shape.id === "head-base")!.id = "portrait-sphere";
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  const portraitStart = host.innerHTML.indexOf('data-render-surface="shape:portrait-sphere"');
  const portraitEnd = host.innerHTML.indexOf('data-render-surface="', portraitStart + 30);
  const portraitMarkup = host.innerHTML.slice(portraitStart, portraitEnd >= 0 ? portraitEnd : undefined);
  assert.ok(portraitStart >= 0);
  assert.match(portraitMarkup, /data-connected-tube-sphere-outline/);
  assert.doesNotMatch(portraitMarkup, /<circle class="body-face-outline"/);
});

test("a torso polygon behind the neck does not erase the nearer tube", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  for (const jointId of ["left-shoulder", "right-shoulder", "waist"]) {
    rig.joints.find((joint) => joint.id === jointId)!.z = -200;
  }
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  const neckMask = host.innerHTML.match(
    /<mask[^>]*data-polygon-tube-occlusion-face-id="neck"[^>]*>([\s\S]*?)<\/mask>/,
  )?.[1] ?? "";
  assert.doesNotMatch(neckMask,
    /data-polygon-depth-occluder="(?:peer-capsule:shoulder-band|torso-surface(?::opposite)?)"/);
});

test("head sphere and an unrelated arm use the shared surface-depth rule", () => {
  const render = (armDepth: number) => {
    const rig = createDefaultRig();
    const head = rig.joints.find((joint) => joint.id === "head")!;
    const shoulder = rig.joints.find((joint) => joint.id === "left-shoulder")!;
    const elbow = rig.joints.find((joint) => joint.id === "left-elbow")!;
    shoulder.x = -90;
    shoulder.y = head.y;
    shoulder.z = armDepth;
    elbow.x = 180;
    elbow.y = 0;
    elbow.z = armDepth;
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
      paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    return host.innerHTML;
  };

  const armBehind = render(-45);
  const armMask = armBehind.match(/<mask[^>]*data-tube-occlusion-face-id="left-upper-arm"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  assert.match(armMask, /data-tube-depth-occluder="shape:head-base"/);

  const armInFront = render(45);
  const headMask = armInFront.match(/<mask[^>]*data-sphere-surface-occlusion-id="shape:head-base"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  assert.match(headMask, /data-sphere-tube-occluder="left-upper-arm"/);
});

test("tube sections connected to rendered spheres are omitted while exposed ends retain caps", () => {
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };
  const edgeOnRig = createDefaultRig();
  const edgeOnHost = { innerHTML: "" } as SVGSVGElement;
  renderSvgEditor(edgeOnHost, edgeOnRig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const tubeMarkup = (html: string) => {
    const start = html.indexOf('data-render-surface="face:left-lower-arm"');
    const end = html.indexOf('data-render-surface="', start + 30);
    assert.ok(start >= 0);
    return html.slice(start, end >= 0 ? end : undefined);
  };
  assert.doesNotMatch(tubeMarkup(edgeOnHost.innerHTML), /data-tube-cap=/);

  edgeOnRig.joints.find((joint) => joint.id === "left-wrist")!.bodyVisible = false;
  renderSvgEditor(edgeOnHost, edgeOnRig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.doesNotMatch(tubeMarkup(edgeOnHost.innerHTML), /data-tube-cap="start"/);
  assert.match(tubeMarkup(edgeOnHost.innerHTML), /data-tube-cap="end"/);
  assert.doesNotMatch(edgeOnHost.innerHTML, /data-bridge-joint-id="left-wrist"/);

  const facingRig = createDefaultRig();
  const facingWrist = facingRig.joints.find((joint) => joint.id === "left-wrist")!;
  facingWrist.z = 45;
  facingWrist.bodyVisible = false;
  const facingHost = { innerHTML: "" } as SVGSVGElement;
  renderSvgEditor(facingHost, facingRig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.doesNotMatch(tubeMarkup(facingHost.innerHTML), /data-tube-cap="start"/);
  assert.match(tubeMarkup(facingHost.innerHTML), /data-tube-cap="end"/);

  const awayRig = createDefaultRig();
  const awayWrist = awayRig.joints.find((joint) => joint.id === "left-wrist")!;
  awayWrist.z = -45;
  awayWrist.bodyVisible = false;
  const awayHost = { innerHTML: "" } as SVGSVGElement;
  renderSvgEditor(awayHost, awayRig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.doesNotMatch(tubeMarkup(awayHost.innerHTML), /data-tube-cap="start"/);
  assert.match(tubeMarkup(awayHost.innerHTML), /data-tube-cap="end"/);
});

test("terminal tube caps receive local depth masks outside the side surface", () => {
  const rig = createDefaultRig();
  const wrist = rig.joints.find((joint) => joint.id === "left-wrist")!;
  wrist.z = 45;
  wrist.bodyVisible = false;
  const wristWorld = getJointWorldTransform(rig, wrist.id);
  const chestWorld = getJointWorldTransform(rig, "chest");
  const head = rig.joints.find((joint) => joint.id === "head")!;
  head.x = wristWorld.x - chestWorld.x;
  head.y = wristWorld.y - chestWorld.y;
  head.z = 120;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const mask = host.innerHTML.match(/<mask[^>]*data-tube-occlusion-face-id="left-lower-arm"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  assert.match(mask, /data-tube-depth-occluder="shape:head-base" data-tube-cap-occluder="end"/);
});

test("overlapping legs resolve visibility from local tube surface depth", () => {
  const rig = createDefaultRig();
  const leftHip = rig.joints.find((joint) => joint.id === "left-hip")!;
  const rightHip = rig.joints.find((joint) => joint.id === "right-hip")!;
  rightHip.x = leftHip.x;
  for (const jointId of ["right-hip", "right-knee", "right-ankle"]) {
    rig.joints.find((joint) => joint.id === jointId)!.z = 40;
  }
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  const leftMask = host.innerHTML.match(/<mask[^>]*data-tube-occlusion-face-id="left-upper-leg"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  assert.match(leftMask, /data-tube-depth-occluder="right-upper-leg"/);
  assert.match(host.innerHTML, /data-face-id="left-upper-leg"[\s\S]*?mask="url\(#tube-surface-occlusion-mask-left-upper-leg\)"|mask="url\(#tube-surface-occlusion-mask-left-upper-leg\)"[\s\S]*?data-face-id="left-upper-leg"/);
});

test("crossing leg tubes switch the visible surface inside the overlap", () => {
  const rig = createDefaultRig();
  const set = (jointId: string, x: number, z: number) => {
    const joint = rig.joints.find((candidate) => candidate.id === jointId)!;
    joint.x = x;
    joint.z = z;
  };
  set("left-hip", -20, -35);
  set("left-knee", 40, 35);
  set("right-hip", 20, 35);
  set("right-knee", -40, -35);
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  const leftMask = host.innerHTML.match(/<mask[^>]*data-tube-occlusion-face-id="left-upper-leg"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  const rightMask = host.innerHTML.match(/<mask[^>]*data-tube-occlusion-face-id="right-upper-leg"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  assert.match(leftMask, /data-tube-depth-occluder="right-upper-leg"/);
  assert.match(rightMask, /data-tube-depth-occluder="left-upper-leg"/);
});

test("leg tubes and unrelated leg joints occlude each other by surface depth", () => {
  const render = (jointDepth: number) => {
    const rig = createDefaultRig();
    const leftHip = getJointWorldTransform(rig, "left-hip");
    const leftKnee = getJointWorldTransform(rig, "left-knee");
    const rightKnee = rig.joints.find((joint) => joint.id === "right-knee")!;
    const rightHip = rig.joints.find((joint) => joint.id === "right-hip")!;
    rightKnee.x = (leftHip.x + leftKnee.x) / 2 - getJointWorldTransform(rig, "right-hip").x;
    rightKnee.y = (leftHip.y + leftKnee.y) / 2 - getJointWorldTransform(rig, "right-hip").y;
    rightHip.z = jointDepth;
    rightKnee.z = jointDepth;
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
      paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    return host.innerHTML;
  };

  const jointInFront = render(50);
  const tubeMask = jointInFront.match(/<mask[^>]*data-tube-occlusion-face-id="left-upper-leg"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  assert.match(tubeMask, /data-tube-depth-occluder="joint:right-knee"/);

  const jointBehind = render(-50);
  const jointMask = jointBehind.match(/<mask[^>]*data-sphere-surface-occlusion-id="joint:right-knee"[^>]*>([\s\S]*?)<\/mask>/)?.[1] ?? "";
  assert.match(jointMask, /data-sphere-tube-occluder="left-upper-leg"/);
});

test("virtual peer capsule replaces the authored shoulder band with a camera-facing bridge", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: "shoulder-band", selectedTarget: "face",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  // Shoulder/hip peer bands plus eight parent-child limb capsules expose one
  // common capsule hit target each. Limb surfaces still use their stable tube
  // renderer while participating in the same selection system.
  assert.equal(host.innerHTML.match(/<polygon[^>]*data-peer-capsule(?:\s|>)/g)?.length, 10);
  assert.match(host.innerHTML, /data-peer-group-id="shoulder-band" data-face-id="shoulder-band"/);
  assert.match(host.innerHTML, /data-peer-group-id="hip-band"/);
  assert.equal(host.innerHTML.match(/data-face-id="shoulder-band"/g)?.length, 1);
});

test("structural shoulder and hip bands keep their output tubes when guides show joints", () => {
  const rig = createDefaultRig();
  rig.peerGroups.find((group) => group.id === "shoulder-band")!.virtualCapsuleDisplay = "joints";
  rig.peerGroups.find((group) => group.id === "hip-band")!.virtualCapsuleDisplay = "joints";
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  for (const groupId of ["shoulder-band", "hip-band"]) {
    assert.match(host.innerHTML, new RegExp(`data-peer-capsule data-peer-group-id="${groupId}"`));
  }
  assert.doesNotMatch(host.innerHTML, /data-virtual-capsule-guide/);
});

test("torso peer capsules contribute endpoint spheres to one frame outline", () => {
  const render = (spread: number) => {
    const rig = createDefaultRig();
    rig.joints.find((joint) => joint.id === "left-hip")!.x -= spread;
    rig.joints.find((joint) => joint.id === "right-hip")!.x += spread;
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
      paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    return host.innerHTML;
  };

  for (const markup of [render(-18), render(0)]) {
    assert.doesNotMatch(markup, /data-capsule-chain-outline="shoulder-chest"/);
    const hipStart = markup.indexOf('data-render-surface="peer-capsule:hip-band"');
    const hipEnd = markup.indexOf('data-render-surface="', hipStart + 30);
    const hipMarkup = markup.slice(hipStart, hipEnd >= 0 ? hipEnd : undefined);
    assert.ok(hipStart >= 0);
    assert.doesNotMatch(hipMarkup, /<path class="body-face-outline"/);
    assert.match(markup, /data-continuity-outline="torso-frame"/);
    assert.doesNotMatch(markup, /(?:NaN|Infinity)/);
  }
});

test("capsule guides show actual joints and faint virtual peer capsules together", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  for (const jointId of ["waist", "left-shoulder", "right-shoulder"]) {
    assert.match(host.innerHTML, new RegExp(`data-joint-capsule-guide\\s+data-joint-id="${jointId}"`));
  }
  for (const groupId of ["shoulder-band", "hip-band"]) {
    assert.match(host.innerHTML,
      new RegExp(`data-virtual-capsule-guide[^>]*data-peer-group-id="${groupId}"`));
  }
  assert.match(host.innerHTML, /data-guide-joint-id="left-hip"/);
  assert.match(host.innerHTML, /data-guide-joint-id="right-hip"/);
});

test("capsule internals appear only for the selected actual or virtual capsule", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.doesNotMatch(host.innerHTML, /data-capsule-internal-joint/);
  assert.doesNotMatch(host.innerHTML, /class="peer-center"/);
  assert.doesNotMatch(host.innerHTML, /virtual-joint-(?:hit|outline)/);
  assert.doesNotMatch(host.innerHTML, /data-guide-joint-id="pelvis-pivot"/);

  renderSvgEditor(host, rig, { jointId: "waist", axisId: null, jointIds: ["waist"] }, viewState);
  assert.equal(host.innerHTML.match(/data-capsule-id="waist"/g)?.length, 2);

  renderSvgEditor(host, rig, {
    jointId: "left-shoulder", axisId: null, jointIds: ["left-shoulder", "right-shoulder"],
  }, viewState);
  assert.equal(host.innerHTML.match(/data-capsule-id="shoulder-band"/g)?.length, 2);
  assert.doesNotMatch(host.innerHTML, /data-capsule-id="left-shoulder"/);

  renderSvgEditor(host, rig, {
    jointId: "left-elbow", axisId: null, jointIds: ["left-shoulder", "left-elbow"],
  }, viewState);
  assert.equal(host.innerHTML.match(/data-capsule-id="left-upper-arm-capsule"/g)?.length, 2);
  assert.match(host.innerHTML, /data-capsule-resize data-capsule-kind="peer" data-peer-group-id="left-upper-arm-capsule"/);

  renderSvgEditor(host, rig, {
    jointId: "left-hip", axisId: null, jointIds: ["left-hip", "right-hip"],
  }, viewState);
  assert.equal(host.innerHTML.match(/data-capsule-id="hip-band"/g)?.length, 2);
});

test("upper-body trapezoids connect the actual shoulder band to the rotated waist section", () => {
  const rig = createDefaultRig();
  const left = rig.joints.find((joint) => joint.id === "left-shoulder")!;
  const right = rig.joints.find((joint) => joint.id === "right-shoulder")!;
  const waist = rig.joints.find((joint) => joint.id === "waist")!;
  left.y -= 12;
  left.z = -18;
  right.y += 12;
  right.z = 18;
  waist.localRotation = 20;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: "torso", selectedTarget: "face",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:torso"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-surface"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-surface"/);
  assert.doesNotMatch(host.innerHTML, /data-face-id="torso-strip"/);
});

test("waist-to-hip surface follows its referenced sections instead of anatomical group ids", () => {
  const rig = createDefaultRig();
  const hipGroup = rig.peerGroups.find((group) => group.id === "hip-band")!;
  hipGroup.id = "pelvis-section";
  const waistHipFace = rig.faces.find((face) => face.id === "waist-hip")!;
  waistHipFace.proceduralConnection = {
    start: { type: "joint", jointId: "waist" },
    end: { type: "peer-group", peerGroupId: hipGroup.id },
  };
  waistHipFace.rotationTarget = {
    type: "peer", peerGroupId: hipGroup.id, referenceJointId: hipGroup.jointIds[0],
  };
  const waist = rig.joints.find((joint) => joint.id === "waist")!;
  const leftHip = rig.joints.find((joint) => joint.id === "left-hip")!;
  const rightHip = rig.joints.find((joint) => joint.id === "right-hip")!;
  waist.localRotation = 12;
  waist.localRotationY = 28;
  leftHip.z = -18;
  rightHip.z = 18;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: "waist-hip", selectedTarget: "face",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.equal(host.innerHTML.match(/data-face-id="waist-hip" data-waist-hip-surface/g)?.length, 4);
  assert.equal(host.innerHTML.match(/class="body-face is-selected" data-face-id="waist-hip"/g)?.length, 6);
  assert.match(host.innerHTML, /data-render-patch="waist-hip-center:front:0"/);
  assert.match(host.innerHTML, /data-render-patch="waist-hip-center:front:1"/);
  assert.match(host.innerHTML, /data-render-patch="waist-hip-center:back:0"/);
  assert.match(host.innerHTML, /data-render-patch="waist-hip-center:back:1"/);
  assert.equal(host.innerHTML.match(/data-waist-hip-tube=/g)?.length, 2);
  assert.doesNotMatch(host.innerHTML, /data-waist-hip-outline/);
  assert.doesNotMatch(host.innerHTML, /data-capsule-chain-outline="shoulder-chest"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="waist-hip-surface"[\s\S]*?<polygon class="body-face-outline"/);
  assert.match(host.innerHTML, /data-continuity-outline="torso-frame"/);
  assert.doesNotMatch(host.innerHTML, /(?:NaN|Infinity)/);
});

test("profile capsules shared by tubes merge into the continuous torso contour", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.doesNotMatch(host.innerHTML, /data-joint-outline data-joint-id="waist"/);
  assert.doesNotMatch(host.innerHTML, /data-joint-outline data-joint-id="left-shoulder"/);
  assert.doesNotMatch(host.innerHTML, /data-(?:shared-tube-)?joint-outline[^>]*data-joint-id="(?:left|right)-(?:shoulder|hip)"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:torso"[\s\S]*?<polygon class="body-face-outline"/);
  const shoulderStart = host.innerHTML.indexOf('data-render-surface="peer-capsule:shoulder-band"');
  const shoulderEnd = host.innerHTML.indexOf('data-render-surface="', shoulderStart + 30);
  const shoulderMarkup = host.innerHTML.slice(shoulderStart, shoulderEnd >= 0 ? shoulderEnd : undefined);
  assert.doesNotMatch(shoulderMarkup, /<path class="body-face-outline"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="waist-hip-surface"[\s\S]*?<polygon class="body-face-outline"/);
  assert.match(host.innerHTML, /data-continuity-outline="torso-frame"/);
  assert.doesNotMatch(host.innerHTML, /data-capsule-chain-outline="shoulder-chest"/);
});

test("hiding the face layer leaves the torso's actual sphere and tube frame", () => {
  const rig = createDefaultRig();
  rig.elementLayers = { ...rig.elementLayers, faces: false };
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  // The global layer toggle removes face geometry before the mask/depth pass;
  // it must not merely hide a finished torso skin with CSS.
  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:torso"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="(?:shoulder-chest|chest-waist|waist-hip)-surface"/);
  assert.doesNotMatch(host.innerHTML, /data-surface-depth-occluder="face:torso"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="waist-hip-tube:0"/);
});

test("torso frame surfaces use one exposed contour without a torso-only mask", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:torso"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-surface"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-surface"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:torso"[\s\S]*?<polygon class="body-face-outline"/);
  assert.match(host.innerHTML, /data-continuity-outline="torso-frame"/);
  assert.match(host.innerHTML, /data-continuity-outline="torso-frame"[^>]*data-continuity-surface-ids="[^"]*shoulder-chest-surface[^"]*"/);
  assert.equal((host.innerHTML.match(/data-continuity-outline="torso-frame"/g) ?? []).length, 1);
  assert.doesNotMatch(host.innerHTML, /data-capsule-chain-outline="shoulder-chest"/);
  assert.doesNotMatch(host.innerHTML, /torso-connection-outline-mask-/);
});

test("authored per-item order resolves equal camera distance", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.viewYRotation = 0;
  rig.worldRotation = { x: 0, y: 0, z: 0 };
  rig.faces.find((face) => face.id === "torso")!.layerOrder = -100;
  rig.faces.find((face) => face.id === "left-upper-arm")!.layerOrder = 100;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const torsoIndex = host.innerHTML.indexOf('data-render-surface="face:torso"');
  const armIndex = host.innerHTML.indexOf('data-render-surface="face:left-upper-arm"');
  assert.ok(torsoIndex >= 0 && armIndex >= 0);
  assert.ok(torsoIndex < armIndex);
});

test("camera distance orders overlapping items inside one group before layer order", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.joints.find((joint) => joint.id === "left-shoulder")!.z = -90;
  rig.joints.find((joint) => joint.id === "left-elbow")!.z = -60;
  rig.joints.find((joint) => joint.id === "left-wrist")!.z = 120;
  rig.faces.find((face) => face.id === "left-upper-arm")!.layerOrder = 100;
  rig.faces.find((face) => face.id === "left-lower-arm")!.layerOrder = 0;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.ok(host.innerHTML.indexOf('data-face-id="left-upper-arm"') < host.innerHTML.indexOf('data-face-id="left-lower-arm"'));
});

test("camera distance takes precedence over group order", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.groups.find((group) => group.id === "left-arm")!.order = -100;
  rig.groups.find((group) => group.id === "right-arm")!.order = 100;
  rig.joints.find((joint) => joint.id === "left-shoulder")!.z = 120;
  rig.joints.find((joint) => joint.id === "left-elbow")!.z = 120;
  rig.joints.find((joint) => joint.id === "right-shoulder")!.z = -120;
  rig.joints.find((joint) => joint.id === "right-elbow")!.z = -120;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.ok(host.innerHTML.indexOf('data-face-id="right-upper-arm"') < host.innerHTML.indexOf('data-face-id="left-upper-arm"'));
});

test("straight body connects equal waist and hip capsules without tapering", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  const firstTriangle = host.innerHTML.match(/data-waist-hip-center data-render-patch="waist-hip-center:front:0" points="([^"]+)"/)?.[1]
    .split(" ").map((point) => point.split(",").map(Number));
  const secondTriangle = host.innerHTML.match(/data-waist-hip-center data-render-patch="waist-hip-center:front:1" points="([^"]+)"/)?.[1]
    .split(" ").map((point) => point.split(",").map(Number));
  assert.ok(firstTriangle);
  assert.ok(secondTriangle);
  // With a front-facing straight body the two tube-section planes intersect
  // along the view axis. The fixed 0→2 diagonal therefore produces two
  // stable triangles over the four projected sphere centres.
  assert.deepEqual(firstTriangle.map((point) => Math.round(point[1])), [320, 320, 380]);
  assert.deepEqual(secondTriangle.map((point) => Math.round(point[1])), [320, 380, 380]);
  assert.match(host.innerHTML, /data-waist-hip-tube="0" points="[^"]+"/);
  assert.match(host.innerHTML, /data-waist-hip-tube="1" points="[^"]+"/);
});

test("connection front and back vertices keep their model identity through a side view", () => {
  const patchPoint = (markup: string, side: "front" | "back") => {
    const value = markup.match(new RegExp(`data-render-patch="waist-hip-center:${side}:0" points="([^"]+)"`))?.[1];
    assert.ok(value);
    const [x, y] = value.split(" ")[0].split(",").map(Number);
    return { x, y };
  };
  const renderAt = (angle: number) => {
    const rig = createDefaultRig();
    rig.perspectiveEnabled = false;
    rig.viewYRotation = angle;
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
      paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    return {
      front: patchPoint(host.innerHTML, "front"),
      back: patchPoint(host.innerHTML, "back"),
    };
  };

  const before = renderAt(89);
  const after = renderAt(91);
  assert.ok(before.front.x > before.back.x);
  assert.ok(after.front.x > after.back.x);
  assert.ok(Math.abs(before.front.x - after.front.x) < 5);
});

test("torso connection sheets keep fixed triangle topology through a full render sweep", () => {
  const angles = [0, 45, 89, 90, 91, 180, 240, 270];
  const maskedCheckAngles = new Set([0, 90, 240, 270]);
  const surfaceIds = ["shoulder-chest-center", "chest-waist-center", "waist-hip-center"];
  const rigs = [createDefaultRig(), (() => {
    const state = new RigState(createDefaultRig());
    applyArmsDownPose(state);
    return state.rig;
  })()];
  for (const rig of rigs) {
    rig.perspectiveEnabled = false;
    for (const angle of angles) {
      rig.viewYRotation = angle;
      for (const masksEnabled of maskedCheckAngles.has(angle) ? [false, true] : [false]) {
        const host = { innerHTML: "" } as SVGSVGElement;
        const viewState: EditorViewState = {
          outlinesVisible: true, hideSameJointEdges: true, masksEnabled,
          selectedFaceId: null, selectedTarget: "joint", inspectorTab: "selection",
          editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
        };
        renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
        assert.doesNotMatch(host.innerHTML, /(?:NaN|Infinity)/, `invalid coordinate at ${angle}°`);
        for (const surfaceId of surfaceIds) {
          for (const side of ["front", "back"] as const) {
            for (const triangle of [0, 1] as const) {
              const pattern = new RegExp(`data-render-patch="${surfaceId}:${side}:${triangle}" points="([^"]+)"`, "g");
              const matches = [...host.innerHTML.matchAll(pattern)];
              assert.equal(matches.length, 1, `${surfaceId}:${side}:${triangle} at ${angle}°`);
              const points = matches[0][1].split(" ").map((value) => value.split(",").map(Number));
              assert.equal(points.length, 3);
              assert.ok(points.flat().every(Number.isFinite));
            }
          }
        }
      }
    }
  }
});

test("torso frame registration stays fixed when masks toggle across reference views", () => {
  const torsoSurfaceIds = [
    "joint:left-shoulder", "joint:right-shoulder", "peer-capsule:shoulder-band",
    "shoulder-chest-tube:0", "shoulder-chest-tube:1", "shoulder-chest-surface",
    "derived-capsule:chest-band:sphere:start", "derived-capsule:chest-band:tube",
    "derived-capsule:chest-band:sphere:end",
    "chest-waist-tube:0", "chest-waist-tube:1", "chest-waist-surface", "joint:waist",
    "waist-hip-tube:0", "waist-hip-tube:1", "waist-hip-surface",
    "joint:left-hip", "joint:right-hip", "peer-capsule:hip-band",
  ];
  const surfaceSourceGeometry = (markup: string, surfaceId: string) => {
    const start = markup.indexOf(`data-render-surface="${surfaceId}"`);
    assert.ok(start >= 0, `missing torso surface ${surfaceId}`);
    const end = markup.indexOf("</g>", start);
    assert.ok(end > start, `unterminated torso surface ${surfaceId}`);
    return [...markup.slice(start, end).matchAll(/\s(?:points|cx|cy|r|d)="([^"]*)"/g)]
      .map((match) => match[0]);
  };
  const render = (viewYRotation: number, masksEnabled: boolean) => {
    const rig = createDefaultRig();
    rig.perspectiveEnabled = false;
    rig.viewYRotation = viewYRotation;
    const host = { innerHTML: "" } as SVGSVGElement;
    const viewState: EditorViewState = {
      outlinesVisible: true, hideSameJointEdges: true, masksEnabled,
      selectedFaceId: null, selectedTarget: "joint", inspectorTab: "selection",
      editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
    };
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
    const outputIds = [...host.innerHTML.matchAll(/data-render-surface="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(outputIds).size, outputIds.length);
    return {
      markup: host.innerHTML,
      geometry: new Map(torsoSurfaceIds.map((surfaceId) => (
        [surfaceId, surfaceSourceGeometry(host.innerHTML, surfaceId)]
      ))),
    };
  };

  for (const angle of [0, 90, -120]) {
    const source = render(angle, false);
    const composited = render(angle, true);
    assert.deepEqual(composited.geometry, source.geometry, `torso registration changed at ${angle}°`);
    assert.doesNotMatch(source.markup, /data-render-surface="(?:shoulder-chest|chest-waist|waist-hip)-surface:coverage"/);
    for (const surfaceId of ["shoulder-chest-surface", "chest-waist-surface", "waist-hip-surface"]) {
      assert.match(composited.markup, new RegExp(`data-render-surface="${surfaceId}:coverage"`));
    }
  }
});

test("straight torso keeps its narrowed shoulder connection centered through a Y-axis turn", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.worldRotation = { x: 0, y: 45, z: 0 };
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const torsoPoints = torsoSurfacePoints(host.innerHTML);
  assert.ok(torsoPoints);
  assert.equal(torsoPoints.length, 6);
  assert.ok(Math.abs((torsoPoints[0].x - torsoPoints[1].x) - (torsoPoints[5].x - torsoPoints[2].x)) < 1e-8);
});

test("angled torso splits its visible surface into two interpolated depth patches", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.viewYRotation = 45;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-torso-depth-patches="2"/);
  const waistMask = host.innerHTML.match(
    /<mask[^>]*data-outline-mask-joint-id="waist"[^>]*>([\s\S]*?)<\/mask>/,
  )?.[1] ?? "";
  assert.match(waistMask, /data-mask-surface-id="torso-surface"/);
  assert.match(waistMask, /data-mask-surface-id="torso-surface:opposite"/);
});

test("shoulder capsules use inner spheres for a straight torso and outer spheres for arm pivots", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-joint-capsule data-joint-id="left-shoulder"/);
  assert.match(host.innerHTML, /data-joint-capsule data-joint-id="right-shoulder"/);
  assert.match(host.innerHTML, /data-body-joint data-joint-capsule data-joint-id="waist"/);
  const torsoPoints = torsoSurfacePoints(host.innerHTML)!;
  assert.equal(torsoPoints.length, 6);
  assert.deepEqual(torsoPoints.slice(0, 2), [{ x: 332, y: 224 }, { x: 268, y: 224 }]);
  assert.ok(torsoPoints[3].y >= 320 && torsoPoints[4].y >= 320);
  assert.ok(torsoPoints[2].y > 224 && torsoPoints[2].y < 320);
  assert.ok(torsoPoints[5].y > 224 && torsoPoints[5].y < 320);
  assert.match(host.innerHTML, /data-torso-expansion="48,4"/);
});

test("torso rectangle renders asymmetric edges only on directional axes", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  const expansion = rig.faces.find((face) => face.id === "torso")!.torsoExpansion!;
  expansion.widthAxis = { mode: "directional", negativeDistance: 80, positiveDistance: 40 };
  expansion.lengthAxis = { mode: "directional", negativeDistance: 8, positiveDistance: 56 };
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: "torso", selectedTarget: "face",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const points = torsoSurfacePoints(host.innerHTML)!;
  assert.equal(points[0].x, 340);
  assert.equal(points[1].x, 220);
  assert.ok(points[0].y < 224 && points[2].y > 224);
  assert.match(host.innerHTML, /data-torso-width-axis="directional,80,40"/);
  assert.match(host.innerHTML, /data-torso-length-axis="directional,8,56"/);
});

test("torso rectangle guide shows two virtual joints and one connected outline", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: "torso", selectedTarget: "face",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };
  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.match(host.innerHTML,
    /data-torso-rectangle-guide data-face-id="torso"/);
  assert.equal((host.innerHTML.match(/data-torso-virtual-joint=/g) ?? []).length, 2);
  assert.match(host.innerHTML, /class="torso-rectangle-outline"/);
});

test("the derived chest capsule registers its tube and both endpoint surfaces", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-render-surface="derived-capsule:chest-band:tube"/);
  assert.match(host.innerHTML, /data-render-surface="derived-capsule:chest-band:tube" data-render-primitive="line" data-vector-path="open"/);
  assert.match(host.innerHTML, /data-render-surface="derived-capsule:chest-band:sphere:start"/);
  assert.match(host.innerHTML, /data-render-surface="derived-capsule:chest-band:sphere:start" data-render-primitive="point"/);
  assert.match(host.innerHTML, /data-render-surface="derived-capsule:chest-band:sphere:end"/);
  assert.doesNotMatch(host.innerHTML, /data-derived-capsule-outline="chest-band"/);
  assert.doesNotMatch(host.innerHTML, /data-shoulder-chest-tube="[01]"\/>\s*<path class="body-face-outline"/);
  assert.match(host.innerHTML, /data-continuity-outline="torso-frame"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-tube:1"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-surface"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-surface" data-render-primitive="face" data-vector-path="closed"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-tube:1"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-surface"/);
  assert.match(host.innerHTML, /data-render-surface="waist-hip-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="waist-hip-tube:1"/);
  assert.match(host.innerHTML, /data-render-surface="waist-hip-surface"/);
  assert.match(host.innerHTML, /data-shoulder-chest-tube="0"/);
  assert.match(host.innerHTML, /data-shoulder-chest-tube="1"/);
  assert.match(host.innerHTML, /data-shoulder-chest-surface/);
  assert.match(host.innerHTML, /data-chest-waist-tube="0"/);
  assert.match(host.innerHTML, /data-chest-waist-tube="1"/);
  assert.match(host.innerHTML, /data-chest-waist-surface/);
  for (const [tubeId, surfaceId] of [
    ["shoulder-chest-tube:0", "shoulder-chest-surface"],
    ["chest-waist-tube:0", "chest-waist-surface"],
    ["waist-hip-tube:0", "waist-hip-surface"],
  ]) {
    const mask = host.innerHTML.match(
      new RegExp(`<mask[^>]*data-polygon-tube-occlusion-face-id="${tubeId}"[^>]*>([\\s\\S]*?)<\\/mask>`),
    )?.[1] ?? "";
    assert.match(mask, new RegExp(`data-polygon-depth-occluder="${surfaceId}"`));
  }
  assert.doesNotMatch(host.innerHTML, /data-connection-interior-mask/);
  assert.match(host.innerHTML, /data-connection-coverage="shoulder-chest-surface" points="[^"]+"/);
  assert.match(host.innerHTML, /data-connection-coverage="chest-waist-surface" points="[^"]+"/);
  assert.match(host.innerHTML, /data-connection-coverage="waist-hip-surface" points="[^"]+"/);
  assert.match(host.innerHTML, /data-waist-hip-tube="0"/);
  assert.match(host.innerHTML, /data-waist-hip-tube="1"/);
  // Connection parts are emitted as independent globally sorted items. Their
  // DOM order is allowed to change with camera depth instead of being fixed by
  // primitive type.
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-surface:coverage"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-surface:coverage"/);
  assert.match(host.innerHTML, /data-render-surface="waist-hip-surface:coverage"/);
  assert.doesNotMatch(host.innerHTML, /data-render-status/);
});

test("every output element has its own surface id and capsules are registered as primitive parts", () => {
  const state = new RigState(createDefaultRig());
  applyAvatarProportionPreset(state, "female-trapezoid");
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  const ids = [...host.innerHTML.matchAll(/data-render-surface="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "each rendered element must expose one unique surface id");
  const visibilityMaskOwnerIds = [...host.innerHTML.matchAll(/data-surface-visibility-id="([^"]+)"/g)]
    .map((match) => match[1]);
  assert.ok(visibilityMaskOwnerIds.length > 0, "masked output should expose surface-owned visibility masks");
  for (const surfaceId of visibilityMaskOwnerIds) {
    assert.ok(ids.includes(surfaceId), `visibility mask must belong to a rendered surface: ${surfaceId}`);
  }
  assert.match(host.innerHTML,
    /data-tube-occlusion-face-id="[^"]+"[^>]*data-surface-visibility-id="[^"]+"/);
  for (const id of [
    "joint:left-shoulder", "joint:right-shoulder", "peer-capsule:shoulder-band",
    "derived-capsule:chest-band:sphere:start", "derived-capsule:chest-band:tube",
    "derived-capsule:chest-band:sphere:end", "derived-capsule:breast-band:sphere:start",
    "derived-capsule:breast-band:sphere:end", "shoulder-chest-surface",
    "shoulder-chest-surface:coverage", "chest-waist-surface", "chest-waist-surface:coverage",
    "waist-hip-surface", "waist-hip-surface:coverage",
  ]) assert.ok(ids.includes(id), `missing independently registered output surface ${id}`);
  assert.doesNotMatch(host.innerHTML, /derived-capsule:breast-band:tube/);
  assert.match(host.innerHTML,
    /data-render-surface="shoulder-chest-surface:coverage"[^>]*data-render-primitive="face"[^>]*data-render-role="composite-helper"/);
});

test("a tube-disabled derived capsule keeps both registered spheres while hiding only its bridge", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.peerGroups.find((group) => group.id === "shoulder-band")!.derivedCapsules!.push({
    id: "breast-band", parentSectionId: "chest-band", offset: { x: 0, y: -18, z: 16 },
    negativeDistance: 34, positiveDistance: 34, radius: 24, tubeVisible: false,
  });
  rig.faces.find((face) => face.id === "torso")!.visible = false;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-render-surface="derived-capsule:breast-band:sphere:start"/);
  assert.match(host.innerHTML, /data-render-surface="derived-capsule:breast-band:sphere:end"/);
  assert.match(host.innerHTML, /data-render-surface="derived-capsule:chest-band:tube"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-tube:1"/);
  assert.doesNotMatch(host.innerHTML, /derived-capsule:breast-band:tube/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:torso"/);

  const state = new RigState(rig);
  state.setDerivedCapsuleSection("shoulder-band", "breast-band", { visible: false });
  const hiddenHost = { innerHTML: "" } as SVGSVGElement;
  renderSvgEditor(hiddenHost, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.doesNotMatch(hiddenHost.innerHTML, /derived-capsule:breast-band:sphere:/);
});

test("each breast capsule sphere receives its own sampled depth mask", () => {
  const state = new RigState(createDefaultRig());
  applyAvatarProportionPreset(state, "female-trapezoid");
  state.rig.viewYRotation = 51;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  const maskFor = (surfaceId: string) => host.innerHTML.match(new RegExp(
    `data-render-surface="${surfaceId}"[^>]* mask="url\\(#([^)]*)\\)"`,
  ))?.[1];
  const startMask = maskFor("derived-capsule:breast-band:sphere:start");
  const endMask = maskFor("derived-capsule:breast-band:sphere:end");
  assert.ok(startMask);
  assert.ok(endMask);
  assert.notEqual(startMask, endMask);
  assert.match(host.innerHTML, new RegExp(`<mask id="${startMask}"[^>]*data-sphere-surface-occlusion-id="derived-capsule:breast-band:sphere:start"`));
  assert.match(host.innerHTML, new RegExp(`<mask id="${endMask}"[^>]*data-sphere-surface-occlusion-id="derived-capsule:breast-band:sphere:end"`));
});

test("torso construction surfaces depth-mask chest and breast spheres without name exemptions", () => {
  const state = new RigState(createDefaultRig());
  applyAvatarProportionPreset(state, "female-trapezoid");
  state.rig.viewYRotation = 26;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
    masksEnabled: true,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  for (const source of ["chest-band", "breast-band"]) {
    for (const endpoint of ["start", "end"]) {
      const id = `derived-capsule:${source}:sphere:${endpoint}`;
      const maskId = host.innerHTML.match(new RegExp(`data-render-surface="${id}"[^>]* mask="url\\(#([^)]*)\\)"`))?.[1];
      const definition = maskId
        ? host.innerHTML.match(new RegExp(`<mask id="${maskId}"[\\s\\S]*?</mask>`))?.[0] ?? ""
        : "";
      assert.match(definition, /data-sphere-tube-occluder="(?:peer-capsule:shoulder-band|shoulder-chest-surface|chest-waist-surface|face:torso)"/);
    }
  }
});

test("generated torso connection tubes have independent visibility overrides", () => {
  const state = new RigState(createDefaultRig());
  state.setFaceVisible("torso", false);
  state.setFaceVisible("waist-hip", false);
  state.setGeneratedSurfaceVisible("shoulder-chest-tube:0", false);
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "layers", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.doesNotMatch(host.innerHTML, /data-render-surface="shoulder-chest-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="shoulder-chest-tube:1"/);
  assert.match(host.innerHTML, /data-render-surface="chest-waist-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="waist-hip-tube:0"/);
  assert.match(host.innerHTML, /data-render-surface="waist-hip-tube:1"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="waist-hip-surface"/);
  assert.doesNotMatch(host.innerHTML, /data-waist-hip-surface/);
  assert.doesNotMatch(host.innerHTML, /data-torso-transition/);
});

test("side-view torso exposes shoulder depth instead of collapsing its top edge", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  rig.viewYRotation = 90;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  const torsoPoints = torsoSurfacePoints(host.innerHTML)!;
  assert.equal(torsoPoints.length, 6);
  const shoulderCenterX = (torsoPoints[0].x + torsoPoints[1].x) / 2;
  const chestCenterX = (torsoPoints[2].x + torsoPoints[5].x) / 2;
  assert.ok(chestCenterX > shoulderCenterX);
  assert.ok(torsoPoints[2].y > torsoPoints[1].y && torsoPoints[2].y < torsoPoints[3].y);
});

test("shoulder hierarchy guides start at the rendered outer arm pivot", () => {
  const rig = createDefaultRig();
  rig.perspectiveEnabled = false;
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select", paintColor: "#dca27b",
    paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML,
    /class="hierarchy-line" x1="396" y1="224" x2="492" y2="224"\s+data-child-rotation data-joint-id="right-elbow"/);
});
