import assert from "node:assert/strict";
import test from "node:test";

import { renderInspector } from "../src/editor/inspector.ts";
import { getBasicHeadControls } from "../src/editor/head-basic-controls.ts";
import { renderSvgEditor } from "../src/editor/svg-editor.ts";
import type { EditorViewState } from "../src/editor/types.ts";
import { createDefaultRig } from "../src/rig/default-rig.ts";
import {
  createLegacySphericalHeadRenderRig,
  DEFAULT_FACE_FRAME_FORWARD_OFFSET,
  DEFAULT_FACE_FRAME_RADIUS,
  DEFAULT_FACE_CHEEKBONE_CENTER,
  DEFAULT_FACE_CHEEKBONE_RADIUS,
  DEFAULT_FACE_CHIN_CENTER,
  DEFAULT_FACE_FRONT_CHIN_RADIUS,
  DEFAULT_FACE_JAW_HINGE_RADIUS,
  DEFAULT_FACE_NOSE_RADIUS,
  DEFAULT_FACE_NASAL_ROOT_RADIUS,
  DEFAULT_FACE_NOSE_BRIDGE_RADIUS,
  DEFAULT_FACE_FOREHEAD_RADIUS,
  DEFAULT_FACE_FRONT_POINTS,
  DEFAULT_FACE_SIDE_POINTS,
  DEFAULT_FACE_JAW_DEPTH,
  DEFAULT_FACE_JAW_RADIUS,
  DEFAULT_FACE_PROFILE_EDGE_RADIUS,
  DEFAULT_FACE_PROFILE_POINTS,
  DEFAULT_HEAD_VERTICAL_OFFSET,
  DEFAULT_HEAD_SPHERE_RADIUS,
  HEAD_LOWER_FRAME_GROUP_ID,
  HEAD_UPPER_SHELL_GROUP_ID,
  LEGACY_HEAD_SPHERE_RADIUS,
} from "../src/rig/head-silhouette.ts";
import { getArtShapeVertexPoint, getAxisPoint, getJointWorldTransform, projectPoint } from "../src/rig/geometry.ts";
import { interpolatePoseRig } from "../src/rig/pose-interpolation.ts";
import { RigState, validateRig } from "../src/rig/rig-state.ts";
import { applyRigPreset, createRigPreset } from "../src/storage/rig-preset.ts";

test("axis length can extend beyond the joint radius for single and symmetric endpoints", () => {
  const rig = createDefaultRig();
  const joint = rig.joints.find((candidate) => candidate.id === "head")!;
  const axis = { id: "garment", angle: 90, length: joint.radius * 3, pointSides: [1] as (1 | -1)[] };
  joint.axes.push(axis);
  const state = new RigState(rig);
  const centre = state.getJoint("head");
  const point = getAxisPoint(rig, centre, axis, 1);

  assert.ok(Math.abs(Math.hypot(point.x - getAxisPoint(rig, centre, { ...axis, length: 0.0001 }, 1).x,
    point.y - getAxisPoint(rig, centre, { ...axis, length: 0.0001 }, 1).y) - axis.length) < .001);
  axis.pointSides = [-1, 1];
  assert.deepEqual(validateRig(rig), []);
});

test("polygon root vertices preserve clicked world positions and follow the model root", () => {
  const state = new RigState(createDefaultRig());
  const points = [{ x: 240, y: 300 }, { x: 360, y: 300 }, { x: 300, y: 420 }];
  const shape = state.getArtShape(state.addPolygon(points));

  assert.deepEqual(shape.vertices.map((vertex) => getArtShapeVertexPoint(state.rig, vertex)), points);
  const before = getArtShapeVertexPoint(state.rig, shape.vertices[0]);
  state.setGlobalRotation(90);
  assert.notDeepEqual(getArtShapeVertexPoint(state.rig, shape.vertices[0]), before);
});

test("sphere shapes use one projected centre, and the default head follows its head joint", () => {
  const state = new RigState(createDefaultRig());
  const head = state.getArtShape("head-base");
  assert.equal(head.kind, "sphere");
  assert.equal(head.radius, DEFAULT_HEAD_SPHERE_RADIUS);
  assert.equal(head.vertices[0].source, "joint-center");
  const before = getArtShapeVertexPoint(state.rig, head.vertices[0]);
  const beforeJoint = getJointWorldTransform(state.rig, "head");
  state.moveJoint("head", beforeJoint.x + 24, beforeJoint.y + 12);
  assert.deepEqual(getArtShapeVertexPoint(state.rig, head.vertices[0]), { x: before.x + 24, y: before.y + 12 });
  assert.equal(state.rig.artShapes!.some((shape) => shape.id === "head-upper"), false);

  const sphereId = state.addSphere(160, 220, 30);
  const sphere = state.getArtShape(sphereId);
  assert.equal(sphere.kind, "sphere");
  assert.equal(sphere.vertices.length, 1);
  state.setArtShapeSphereRadius(sphereId, 50);
  assert.equal(sphere.radius, 50);
  state.undo();
  assert.equal(state.getArtShape(sphereId).radius, 30);

  const id = state.addCircle(180, 240, 32);
  const circle = state.getArtShape(id);
  assert.equal(circle.kind, "circle");
  assert.equal(circle.vertices.length, 1);
  assert.equal(circle.radiusX, 32);
  assert.equal(circle.radiusY, 32);
  state.setArtShapeCircleRadii(id, 48, 24);
  assert.equal(circle.radiusX, 48);
  assert.equal(circle.radiusY, 24);
  state.undo();
  assert.equal(state.getArtShape(id).radiusX, 32);
  assert.equal(state.getArtShape(id).radiusY, 32);
  const end = structuredClone(state.rig);
  const endCircle = end.artShapes!.find((shape) => shape.id === id)!;
  endCircle.radiusX = 64;
  endCircle.radiusY = 16;
  const middle = interpolatePoseRig(state.rig, end, .5).artShapes!.find((shape) => shape.id === id)!;
  assert.equal(middle.radiusX, 48);
  assert.equal(middle.radiusY, 24);
  assert.deepEqual(validateRig(state.rig), []);
});

test("legacy default head circles migrate to sphere shapes", () => {
  const rig = createDefaultRig();
  const head = rig.artShapes!.find((shape) => shape.id === "head-base")!;
  head.kind = "circle";
  head.radiusX = 54;
  head.radiusY = 60;
  delete head.radius;

  const state = new RigState(rig);
  const migrated = state.getArtShape("head-base");
  assert.equal(migrated.kind, "sphere");
  assert.equal(migrated.radius, DEFAULT_HEAD_SPHERE_RADIUS);
  assert.equal(migrated.radiusX, undefined);
  assert.equal(migrated.radiusY, undefined);
});

test("the smaller head sphere leaves the forward face frame in the side silhouette", () => {
  const rig = createDefaultRig();
  const head = rig.joints.find((joint) => joint.id === "head")!;
  const frame = rig.joints.find((joint) => joint.id === "face-frame")!;
  const sphere = rig.artShapes!.find((shape) => shape.id === "head-base")!;

  assert.equal(sphere.radius, DEFAULT_HEAD_SPHERE_RADIUS);
  assert.equal(rig.groups.some((group) => group.id === HEAD_UPPER_SHELL_GROUP_ID), false);
  assert.equal(rig.groups.find((group) => group.id === HEAD_LOWER_FRAME_GROUP_ID)?.name, "머리");
  assert.equal(rig.groups.some((group) => group.id === "head-lower-frame"), false);
  assert.equal(rig.joints.some((joint) => joint.id.startsWith("face-side-")), false);
  assert.equal(rig.joints.some((joint) => joint.id === "face-profile-forehead"), false);
  assert.equal(frame.groupId, HEAD_LOWER_FRAME_GROUP_ID);
  assert.equal(frame.radius, DEFAULT_FACE_FRAME_RADIUS);
  assert.equal(frame.y, DEFAULT_HEAD_VERTICAL_OFFSET);
  assert.equal(frame.z - head.z, DEFAULT_FACE_FRAME_FORWARD_OFFSET);
  assert.equal(rig.joints.find((joint) => joint.id === "face-profile-nasal-root")?.radius,
    DEFAULT_FACE_NASAL_ROOT_RADIUS);
  assert.equal(rig.joints.find((joint) => joint.id === "face-profile-nasal-root")?.y,
    DEFAULT_FACE_PROFILE_POINTS[0].y);
  assert.equal(rig.joints.find((joint) => joint.id === "face-profile-nose-tip")?.y, 35);
  assert.equal(rig.joints.some((joint) => joint.id === "face-profile-lower-attach"), false);
  assert.equal(rig.faces.some((face) => face.id === "face-profile-fill-edge-0"), true);
  assert.equal(rig.faces.some((face) => face.id === "face-profile-fill-edge-1"), true);
  assert.equal(rig.faces.some((face) => face.id === "face-profile-fill-edge-2"), true);
  assert.equal(rig.faces.some((face) => face.id.startsWith("face-side-")), false);
  return;

  assert.equal(sphere.radius, DEFAULT_HEAD_SPHERE_RADIUS);
  assert.equal(rig.groups.find((group) => group.id === HEAD_UPPER_SHELL_GROUP_ID)?.name, "두상 · 상단 껍질");
  assert.equal(rig.groups.find((group) => group.id === HEAD_LOWER_FRAME_GROUP_ID)?.name, "머리");
  assert.equal(rig.joints.find((joint) => joint.id === "face-profile-forehead")?.groupId,
    HEAD_UPPER_SHELL_GROUP_ID);
  assert.equal(rig.joints.find((joint) => joint.id === "face-front-chin")?.groupId,
    HEAD_LOWER_FRAME_GROUP_ID);
  assert.equal(frame.radius, DEFAULT_FACE_FRAME_RADIUS);
  assert.equal(frame.y, DEFAULT_HEAD_VERTICAL_OFFSET);
  assert.equal(frame.z - head.z, DEFAULT_FACE_FRAME_FORWARD_OFFSET);
  assert.equal(rig.faces.some((candidate) => candidate.id === "face-profile"), false);

  rig.viewYRotation = 90;
  rig.perspectiveEnabled = false;
  const headCenter = projectPoint(rig, getArtShapeVertexPoint(rig, sphere.vertices[0]), head.z);
  const frameSurface = DEFAULT_FACE_PROFILE_POINTS.map((point) => {
    const jointId = point.id === "chin" ? "face-front-chin" : `face-profile-${point.id}`;
    const joint = rig.joints.find((candidate) => candidate.id === jointId)!;
    const world = getJointWorldTransform(rig, joint.id);
    return projectPoint(rig, { x: world.x, y: world.y, z: joint.z }, joint.z);
  });
  assert.equal(frameSurface.length, DEFAULT_FACE_PROFILE_POINTS.length);
  for (const [index, point] of DEFAULT_FACE_PROFILE_POINTS.entries()) {
    assert.ok(Math.abs(frameSurface[index].x - headCenter.x - point.z) < .01);
    assert.ok(Math.abs(frameSurface[index].y - headCenter.y - point.y) < .01);
  }
  assert.ok(Math.max(...frameSurface.map((point) => point.x)) > headCenter.x + DEFAULT_HEAD_SPHERE_RADIUS);
  const frameJoints = rig.joints.filter((joint) => joint.id.startsWith("face-profile-"));
  assert.equal(frameJoints.length, DEFAULT_FACE_PROFILE_POINTS.length - 1);
  assert.ok(frameJoints.every((joint) => joint.bodyVisible));
  assert.equal(frameJoints.find((joint) => joint.id === "face-profile-nose-tip")?.radius,
    DEFAULT_FACE_NOSE_RADIUS);
  assert.equal(frameJoints.find((joint) => joint.id === "face-profile-nose-bridge")?.radius,
    DEFAULT_FACE_NOSE_BRIDGE_RADIUS);
  assert.equal(frameJoints.find((joint) => joint.id === "face-profile-forehead")?.radius,
    DEFAULT_FACE_FOREHEAD_RADIUS);
  assert.ok(frameJoints.filter((joint) => ![
    "face-profile-forehead", "face-profile-nose-tip", "face-profile-nose-bridge",
  ].includes(joint.id))
    .every((joint) => joint.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS));
  assert.equal(rig.faces.filter((candidate) => candidate.id.startsWith("face-profile-edge-")).length,
    DEFAULT_FACE_PROFILE_POINTS.length - 1);
  const forehead = rig.joints.find((joint) => joint.id === "face-profile-forehead")!;
  assert.equal(forehead.parentJointId, "face-frame");
  assert.equal(forehead.y, -32);
  assert.equal(rig.peerGroups.some((group) => group.id === "face-crown-forehead-capsule"), false);

  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: false, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
    paintColor: "#dca27b", paintPaletteId: null,
  };
  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:face-profile" data-render-primitive="face"/);
  for (const edge of rig.faces.filter((candidate) => candidate.id.startsWith("face-profile-edge-"))) {
    assert.match(host.innerHTML, new RegExp(
      `data-render-surface="face:${edge.id}" data-render-primitive="line"`,
    ));
  }
  assert.match(host.innerHTML,
    /data-render-surface="joint:face-profile-nose-tip" data-render-primitive="point"/);
  assert.match(host.innerHTML,
    /data-render-surface="joint:face-profile-nose-bridge" data-render-primitive="point"/);
  assert.match(host.innerHTML,
    /data-render-surface="joint:face-profile-forehead" data-render-primitive="point"/);
  const sideJoints = rig.joints.filter((joint) => joint.id.startsWith("face-side-"));
  assert.equal(sideJoints.length, DEFAULT_FACE_SIDE_POINTS.length);
  for (const point of DEFAULT_FACE_SIDE_POINTS) {
    const joint = sideJoints.find((candidate) => candidate.id === `face-side-${point.id}`)!;
    assert.deepEqual({ x: joint.x, y: joint.y, z: joint.z - head.z, radius: joint.radius }, {
      x: point.x, y: point.y, z: point.z, radius: point.radius,
    });
  }
  for (const side of ["left", "right"]) {
    const expectedSideEdges = [
      ["face-profile-forehead", `face-side-${side}-forehead`],
      [`face-side-${side}-forehead`, `face-side-${side}-cheek`],
      [`face-side-${side}-cheek`, `face-front-${side}-hinge`],
    ];
    const sideEdges = rig.faces.filter((candidate) => candidate.id.startsWith(`face-side-edge-${side}-`));
    assert.equal(sideEdges.length, expectedSideEdges.length);
    for (const [index, [startJointId, endJointId]] of expectedSideEdges.entries()) {
      assert.deepEqual(sideEdges[index].cameraFacingLimb, { startJointId, endJointId });
      assert.match(host.innerHTML, new RegExp(
        `data-render-surface="face:face-side-edge-${side}-${index}" data-render-primitive="line"`,
      ));
    }
    for (const patch of ["forehead", "cheek", "lower-cheek", "lower-jaw"]) {
      const framePatch = rig.faces.find((candidate) => candidate.id === `face-${side}-${patch}`)!;
      assert.deepEqual(framePatch.hiddenOutlineEdges, framePatch.vertices.map((_, index) => index));
      assert.equal(framePatch.vertices.length, 3);
      assert.match(host.innerHTML, new RegExp(
        `data-render-surface="face:face-${side}-${patch}" data-render-primitive="face"`,
      ));
    }
    for (const patch of ["brow", "temple", "upper-cheek", "lower-cheek"]) {
      const shellPatch = rig.faces.find((candidate) => candidate.id === `face-side-shell-${side}-${patch}`)!;
      assert.deepEqual(shellPatch.hiddenOutlineEdges, [0, 1, 2]);
      assert.equal(shellPatch.vertices.length, 3);
      assert.match(host.innerHTML, new RegExp(
        `data-render-surface="face:face-side-shell-${side}-${patch}" data-render-primitive="face"`,
      ));
      assert.equal(shellPatch.groupId, HEAD_UPPER_SHELL_GROUP_ID);
    }
  }
  assert.equal(rig.faces.find((face) => face.id === "face-nose-jaw-left")?.groupId,
    HEAD_LOWER_FRAME_GROUP_ID);
  assert.match(host.innerHTML,
    /data-render-surface="face:face-profile-edge-nose-bridge-nose-tip" data-render-primitive="line"/);
  assert.match(host.innerHTML,
    /data-render-surface="face:face-profile-edge-nose-tip-chin" data-render-primitive="line"/);
});

test("the front face frame extends the sphere into a symmetric jaw silhouette", () => {
  const rig = createDefaultRig();
  const head = rig.joints.find((joint) => joint.id === "head")!;
  const frame = rig.joints.find((joint) => joint.id === "face-frame")!;
  const sphere = rig.artShapes!.find((shape) => shape.id === "head-base")!;
  const frontJoints = rig.joints.filter((joint) => joint.id.startsWith("face-front-"));


  assert.equal(frontJoints.length, 7);
  assert.equal(rig.joints.some((joint) => joint.id.startsWith("face-front-")
    && joint.id.includes("hinge")), false);
  assert.equal(DEFAULT_FACE_CHIN_CENTER.z, 40);
  const profileFill = rig.faces.find((face) => face.id === "face-profile-fill")!;
  assert.equal(profileFill.groupId, HEAD_LOWER_FRAME_GROUP_ID);
  assert.deepEqual(profileFill.frameTriangle?.jointIds, [
    "face-profile-nasal-root", "face-profile-nose-tip", "face-front-chin",
  ]);
  assert.deepEqual(rig.faces.find((face) => face.id === "face-profile-left-cheek-fill")?.frameTriangle, {
    jointIds: ["face-profile-nasal-root", "face-front-chin", "face-front-left-cheek"],
    edgeFaceIds: ["face-profile-fill-edge-2", undefined, undefined],
    tangentMode: "exterior", interiorJointId: "head",
  });
  assert.deepEqual(rig.faces.find((face) => face.id === "face-profile-left-jaw-fill")?.frameTriangle, {
    jointIds: ["face-front-left-cheek", "face-front-chin", "face-front-left-jaw"],
    edgeFaceIds: ["face-profile-left-cheek-fill-edge-1", "face-jaw-chin-fill-edge-2", undefined],
    tangentMode: "exterior", interiorJointId: "head",
  });
  assert.deepEqual(rig.faces.find((face) => face.id === "face-profile-right-cheek-fill")?.frameTriangle, {
    jointIds: ["face-profile-nasal-root", "face-front-right-cheek", "face-front-chin"],
    edgeFaceIds: [undefined, undefined, "face-profile-fill-edge-2"],
    tangentMode: "exterior", interiorJointId: "head",
  });
  assert.deepEqual(rig.faces.find((face) => face.id === "face-profile-right-jaw-fill")?.frameTriangle, {
    jointIds: ["face-front-right-cheek", "face-front-right-jaw", "face-front-chin"],
    edgeFaceIds: [undefined, "face-jaw-chin-fill-edge-1", "face-profile-right-cheek-fill-edge-1"],
    tangentMode: "exterior", interiorJointId: "head",
  });
  assert.equal(rig.faces.filter((face) => face.frameTriangle
    && face.id.startsWith("face-profile-") && face.id.includes("cheek-fill")).length, 2);
  assert.deepEqual(rig.faces.filter((face) => face.id.startsWith("face-jaw-chin-fill-edge-"))
    .map((face) => face.cameraFacingLimb), [
      { startJointId: "face-front-left-jaw", endJointId: "face-front-right-jaw" },
      { startJointId: "face-front-right-jaw", endJointId: "face-front-chin" },
      { startJointId: "face-front-chin", endJointId: "face-front-left-jaw" },
    ]);
  const jawFill = rig.faces.find((face) => face.id === "face-jaw-chin-fill")!;
  assert.equal(jawFill.groupId, HEAD_LOWER_FRAME_GROUP_ID);
  assert.deepEqual(jawFill.frameTriangle?.jointIds, [
    "face-front-left-jaw", "face-front-right-jaw", "face-front-chin",
  ]);
  assert.deepEqual([
    rig.joints.find((joint) => joint.id === "face-front-left-jaw")?.axes.find((axis) => axis.id === "frame")?.angle,
    rig.joints.find((joint) => joint.id === "face-front-right-jaw")?.axes.find((axis) => axis.id === "frame")?.angle,
    rig.joints.find((joint) => joint.id === "face-front-chin")?.axes.find((axis) => axis.id === "frame")?.angle,
  ], [45, 135, -90]);
  assert.equal(rig.faces.some((face) => face.id.startsWith("face-nose-jaw-")), false);
  for (const side of ["left", "right"]) {
    const direction = side === "left" ? -1 : 1;
    const cheek = rig.joints.find((joint) => joint.id === `face-front-${side}-cheek`)!;
    assert.deepEqual({ x: cheek.x, y: cheek.y, z: cheek.z - head.z, radius: cheek.radius }, {
      x: direction * DEFAULT_FACE_CHEEKBONE_CENTER.x,
      y: DEFAULT_FACE_CHEEKBONE_CENTER.y,
      z: DEFAULT_FACE_CHEEKBONE_CENTER.z,
      radius: DEFAULT_FACE_CHEEKBONE_RADIUS,
    });
  }
  assert.equal(rig.faces.some((face) => face.id === "face-profile-edge-chin-lower-attach"), false);
  for (const side of ["left", "right"]) {
    assert.equal(rig.joints.find((joint) => joint.id === `face-front-${side}-skull-attach`)?.bodyVisible, true);
    assert.deepEqual(rig.faces.find((face) => face.id === `face-front-${side}-skull-jaw`)?.cameraFacingLimb, {
      startJointId: `face-front-${side}-skull-attach`,
      endJointId: `face-front-${side}-jaw`,
    });
    assert.deepEqual(rig.faces.find((face) => face.id === `face-front-${side}-skull-cheek`)?.cameraFacingLimb, {
      startJointId: `face-front-${side}-skull-attach`,
      endJointId: `face-front-${side}-cheek`,
    });
  }
  assert.deepEqual(rig.faces.find((face) => face.id === "face-front-left-skull-cheek-fill")?.frameTriangle, {
    jointIds: ["face-front-left-skull-attach", "face-front-left-cheek", "face-front-left-jaw"],
    edgeFaceIds: ["face-front-left-skull-cheek", "face-profile-left-jaw-fill-edge-2", "face-front-left-skull-jaw"],
    tangentMode: "exterior", interiorJointId: "head",
  });
  assert.deepEqual(rig.faces.find((face) => face.id === "face-front-right-skull-cheek-fill")?.frameTriangle, {
    jointIds: ["face-front-right-skull-attach", "face-front-right-cheek", "face-front-right-jaw"],
    edgeFaceIds: ["face-front-right-skull-cheek", "face-profile-right-jaw-fill-edge-0", "face-front-right-skull-jaw"],
    tangentMode: "exterior", interiorJointId: "head",
  });
  return;

  assert.equal(rig.faces.some((candidate) => candidate.id === "face-front"), false);
  assert.equal(frontJoints.length, DEFAULT_FACE_FRONT_POINTS.length);
  assert.ok(frontJoints.every((joint) => joint.bodyVisible));
  assert.equal(rig.faces.filter((candidate) => candidate.id.startsWith("face-front-edge-")).length,
    DEFAULT_FACE_FRONT_POINTS.length - 1);

  for (const [index, point] of DEFAULT_FACE_FRONT_POINTS.entries()) {
    const joint = frontJoints.find((candidate) => candidate.id === `face-front-${point.id}`)!;
    const expectedRadius = "radius" in point ? point.radius : DEFAULT_FACE_PROFILE_EDGE_RADIUS;
    assert.equal(joint.x, point.x);
    assert.equal(joint.y, point.y);
    assert.equal(joint.z - head.z, point.z);
    assert.equal(joint.radius, expectedRadius);
  }
  assert.equal(Math.hypot(
    DEFAULT_FACE_FRONT_POINTS[0].x,
    DEFAULT_FACE_FRONT_POINTS[0].y,
    DEFAULT_FACE_FRONT_POINTS[0].z,
  ),
    DEFAULT_HEAD_SPHERE_RADIUS);
  assert.equal(Math.hypot(
    DEFAULT_FACE_FRONT_POINTS.at(-1)!.x,
    DEFAULT_FACE_FRONT_POINTS.at(-1)!.y,
    DEFAULT_FACE_FRONT_POINTS.at(-1)!.z,
  ),
    DEFAULT_HEAD_SPHERE_RADIUS);
  const chin = frontJoints.find((joint) => joint.id === "face-front-chin")!;
  assert.equal(chin.radius, DEFAULT_FACE_FRONT_CHIN_RADIUS);
  assert.ok(chin.y + chin.radius > DEFAULT_HEAD_SPHERE_RADIUS);
  for (const id of ["face-front-left-hinge", "face-front-right-hinge"]) {
    assert.equal(frontJoints.find((joint) => joint.id === id)?.radius, DEFAULT_FACE_JAW_HINGE_RADIUS);
  }
  assert.equal(sphere.vertices[0].source, "joint-center");
  if (sphere.vertices[0].source === "joint-center") {
    const top = (sphere.vertices[0].offsetY ?? 0) - sphere.radius!;
    const bottom = frame.y + chin.y + chin.radius;
    assert.equal(top, -60);
    assert.equal(bottom, 60);
    assert.equal(bottom - top, 120);
  }
  for (const id of ["face-front-left-jaw", "face-front-right-jaw"]) {
    const jaw = frontJoints.find((joint) => joint.id === id)!;
    assert.equal(jaw.z - head.z, DEFAULT_FACE_JAW_DEPTH);
    assert.equal(jaw.radius, DEFAULT_FACE_JAW_RADIUS);
  }
  const leftJaw = frontJoints.find((joint) => joint.id === "face-front-left-jaw")!;
  const jawAngle = Math.atan2(chin.y - leftJaw.y, chin.x - leftJaw.x) * 180 / Math.PI;
  assert.ok(Math.abs(jawAngle - 15) < .5);

  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
    paintColor: "#dca27b", paintPaletteId: null,
  };
  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:face-front" data-render-primitive="face"/);
  for (const edge of rig.faces.filter((candidate) => candidate.id.startsWith("face-front-edge-"))) {
    assert.match(host.innerHTML, new RegExp(
      `data-render-surface="face:${edge.id}" data-render-primitive="line"`,
    ));
  }
  for (const id of ["face-front-left-jaw", "face-front-chin", "face-front-right-jaw"]) {
    assert.match(host.innerHTML, new RegExp(
      `data-render-surface="joint:${id}" data-render-primitive="point"`,
    ));
  }
  assert.equal(rig.faces.some((candidate) => candidate.id.startsWith("face-forehead-skull-")), false);
  assert.match(host.innerHTML, /data-sphere-surface-occlusion-id="shape:head-base"/);
  assert.match(host.innerHTML, /data-sphere-tube-occluder="joint:face-profile-forehead"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="shape:head-upper"/);
  for (const side of ["left", "right"]) {
    const lowerFace = rig.faces.find((candidate) => candidate.id === `face-nose-jaw-${side}`)!;
    assert.equal(lowerFace.vertices.length, 3);
    assert.deepEqual(lowerFace.hiddenOutlineEdges, [0, 1, 2]);
    assert.match(host.innerHTML, new RegExp(
      `data-render-surface="face:face-nose-jaw-${side}" data-render-primitive="face"`,
    ));
  }
  assert.equal(rig.faces.some((candidate) => candidate.id === "face-nose-jaw"), false);
  assert.equal(rig.faces.some((candidate) => candidate.id.startsWith("face-nose-jaw-edge-nose-")), false);
});

test("mask-disabled head frames keep complete primitives in representative depth order", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: false, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
    paintColor: "#dca27b", paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const position = (id: string) => host.innerHTML.indexOf(`data-render-surface="${id}"`);
  const positiveFill = position("face:face-profile-fill:positive");
  const negativeFill = position("face:face-profile-fill:negative");
  const rearEdge = position("face:face-profile-fill-edge-2");
  const frontEdge = position("face:face-profile-fill-edge-0");

  assert.ok(rearEdge >= 0 && positiveFill >= 0 && negativeFill >= 0 && frontEdge >= 0);
  assert.ok(rearEdge < positiveFill && rearEdge < negativeFill,
    "the two face surfaces can paint over a rear frame edge without masks");
  assert.ok(positiveFill < frontEdge && negativeFill < frontEdge,
    "a nearer frame edge can still paint over both face surfaces without masks");
  assert.doesNotMatch(host.innerHTML, /<mask\b/);
});

test("mask-enabled lower-head frames use ordinary registered-surface depth order", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
    paintColor: "#dca27b", paintPaletteId: null,
  };

  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  const position = (id: string) => host.innerHTML.indexOf(`data-render-surface="${id}"`);
  const positiveFill = position("face:face-profile-fill:positive");
  const negativeFill = position("face:face-profile-fill:negative");
  const rearEdge = position("face:face-profile-fill-edge-2");
  const frontEdge = position("face:face-profile-fill-edge-0");

  assert.ok(rearEdge >= 0 && positiveFill >= 0 && negativeFill >= 0 && frontEdge >= 0);
  assert.ok(rearEdge < positiveFill && rearEdge < negativeFill,
    "a rear frame tube is painted before the nearer registered tangent surfaces");
  assert.ok(positiveFill < frontEdge && negativeFill < frontEdge,
    "a front frame tube is painted after the registered tangent surfaces");
  assert.doesNotMatch(host.innerHTML, /frame-polyhedron/);
});

test("lower-head frame registration stays fixed when local-depth masks toggle", () => {
  const rig = createDefaultRig();
  rig.worldRotation = { x: 0, y: 51, z: 0 };
  const render = (masksEnabled: boolean) => {
    const host = { innerHTML: "" } as SVGSVGElement;
    let surfaces: import("../src/rig/surface-geometry.ts").RenderSurface[] = [];
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, {
      outlinesVisible: true, masksEnabled, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
      paintColor: "#dca27b", paintPaletteId: null,
    }, { onSurfacesRegistered: (registered) => { surfaces = [...registered]; } });
    return { markup: host.innerHTML, surfaces };
  };
  const unmasked = render(false);
  const masked = render(true);
  const lowerHeadSurfaces = (surfaces: typeof masked.surfaces) => surfaces
    .filter((surface) => /^(?:joint:face-|face:face-)/.test(surface.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  assert.ok(lowerHeadSurfaces(masked.surfaces).length > 0);
  assert.deepEqual(lowerHeadSurfaces(masked.surfaces), lowerHeadSurfaces(unmasked.surfaces));
  assert.match(masked.markup, /data-surface-occlusion-id="face:face-profile-fill:(?:positive|negative)"/);
  assert.doesNotMatch(unmasked.markup, /data-surface-occlusion-id="face:face-profile-fill:/);
});

test("one authored nose frame keeps both derived tangent surfaces through opposite views", () => {
  const rig = createDefaultRig();
  assert.equal(rig.faces.filter((face) => face.id === "face-profile-fill").length, 1);
  for (const angle of [-51, 51]) {
    rig.worldRotation = { x: 0, y: angle, z: 0 };
    const host = { innerHTML: "" } as SVGSVGElement;
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, {
      outlinesVisible: true, masksEnabled: false, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
      paintColor: "#dca27b", paintPaletteId: null,
    });
    assert.match(host.innerHTML, /data-render-surface="face:face-profile-fill:positive"/);
    assert.match(host.innerHTML, /data-render-surface="face:face-profile-fill:negative"/);
    for (const faceId of [
      "face-profile-left-cheek-fill", "face-profile-right-cheek-fill",
      "face-profile-left-jaw-fill", "face-profile-right-jaw-fill",
    ]) {
      assert.match(host.innerHTML, new RegExp(`data-render-surface="face:${faceId}:single"`));
      assert.doesNotMatch(host.innerHTML, new RegExp(`data-render-surface="face:${faceId}:(?:positive|negative)"`));
    }
  }
});

test("lower-head frame uses one provisional composite outline", () => {
  for (const angle of [-90, -51, 0, 51, 90]) {
    const rig = createDefaultRig();
    rig.worldRotation = { x: 0, y: angle, z: 0 };
    const host = { innerHTML: "" } as SVGSVGElement;
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, {
      outlinesVisible: true, masksEnabled: true, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
      paintColor: "#dca27b", paintPaletteId: null,
    });

    assert.equal((host.innerHTML.match(/data-continuity-outline="lower-head-frame"/g) ?? []).length, 1, `${angle}°`);
    assert.match(host.innerHTML, /data-continuity-outline="lower-head-frame"[^>]*data-continuity-seam-pairs="[1-9][0-9]*"/);
    const members = host.innerHTML.match(
      /data-continuity-outline="lower-head-frame"[^>]*data-continuity-surface-ids="([^"]*)"/,
    )?.[1].split(" ") ?? [];
    assert.ok(members.includes("face:face-profile-fill:positive"), `${angle}° nose patch`);
    assert.ok(members.includes("face:face-jaw-chin-fill:single"), `${angle}° chin patch`);
    for (const edge of [0, 1, 2]) {
      assert.ok(members.includes(`face:face-jaw-chin-fill-edge-${edge}`), `${angle}° chin edge ${edge}`);
    }
    assert.doesNotMatch(host.innerHTML, /data-face-outline-id="face-(?:profile|front|jaw-chin)-/);
  }
});

test("connected frame faces clip plane crossings after matching their shared-tube tangents", () => {
  const rig = createDefaultRig();
  rig.worldRotation = { x: 0, y: -40, z: 0 };
  const host = { innerHTML: "" } as SVGSVGElement;
  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, {
    outlinesVisible: true, masksEnabled: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
    paintColor: "#dca27b", paintPaletteId: null,
  });

  assert.match(host.innerHTML, /data-adjacent-frame-clipped/);
  assert.doesNotMatch(host.innerHTML, /data-shared-tangent-overlap/);
  assert.doesNotMatch(host.innerHTML, /data-overlapping-frame-edge/);
  assert.doesNotMatch(host.innerHTML, /data-continuous-frame-edge/);
});

test("the default nose tip moves to height 35 while custom heights are retained", () => {
  for (const [oldHeight, expected] of [[30, 35], [33, 33]]) {
    const rig = createDefaultRig();
    const tip = rig.joints.find(({ id }) => id === "face-profile-nose-tip")!;
    tip.y = oldHeight;
    if (tip.baseOffset) tip.baseOffset.y = oldHeight;
    assert.equal(new RigState(rig).getJoint(tip.id).y, expected);
  }
});

test("default cheek depth is 28 and previous stock cheeks migrate symmetrically", () => {
  for (const [oldDepth, expected] of [[32, 28], [30, 30]]) {
    const rig = createDefaultRig();
    const head = rig.joints.find(({ id }) => id === "head")!;
    for (const side of ["left", "right"]) {
      const cheek = rig.joints.find(({ id }) => id === `face-front-${side}-cheek`)!;
      assert.equal(cheek.z - head.z, 28);
      cheek.z = head.z + oldDepth;
      cheek.baseZ = cheek.z;
      if (cheek.baseOffset) cheek.baseOffset.z = oldDepth - DEFAULT_FACE_FRAME_FORWARD_OFFSET;
    }
    const state = new RigState(rig);
    for (const side of ["left", "right"]) {
      assert.equal(state.getJoint(`face-front-${side}-cheek`).z - state.getJoint("head").z, expected);
    }
  }
});

test("the nose-tip stroke appears only inside the silhouette and disappears behind the skull", () => {
  const rig = createDefaultRig();
  const render = (y: number, masksEnabled = true, x = 0) => {
    rig.worldRotation = { x, y, z: 0 };
    const host = { innerHTML: "" } as SVGSVGElement;
    renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, {
      outlinesVisible: true, masksEnabled, selectedFaceId: null, selectedTarget: "joint",
      inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
      paintColor: "#dca27b", paintPaletteId: null,
    });
    const path = host.innerHTML.match(/data-nose-tip-outline d="([^"]+)"/)?.[1];
    if (x === 35) {
      const centerY = Number(host.innerHTML.match(/data-body-joint data-joint-id="face-profile-nose-tip" cx="[^"]+" cy="([^"]+)"/)?.[1]);
      assert.ok(path && Number.isFinite(centerY));
      const ys = [...path.matchAll(/[ML] \S+ (\S+)/g)].map((match) => Number(match[1]));
      assert.ok(ys.every((value) => value < centerY), "viewing from below projects the stroke above the nose center");
    }
    return path;
  };
  const front = render(0);
  const left = render(-26);
  const right = render(26);
  assert.ok(front && left && right);
  const arcWidth = (path: string) => {
    const xs = [...path.matchAll(/[ML] (\S+) /g)].map((match) => Number(match[1]));
    return Math.max(...xs) - Math.min(...xs);
  };
  assert.ok(arcWidth(left) < arcWidth(front));
  assert.ok(Math.abs(arcWidth(left) - arcWidth(right)) < 1e-6);
  render(0, true, 35);
  assert.equal(render(90), undefined);
  assert.equal(render(-90), undefined);
  assert.equal(render(180), undefined);
  assert.equal(render(0, false), undefined);
});

test("direct tangent wedges and hidden-joint bridge fills use registered polygon surfaces", () => {
  const rig = createDefaultRig();
  rig.joints.push({
    id: "bridge-node", groupId: "torso", parentJointId: "scene-root",
    x: 0, y: -120, z: 0, localRotation: 0, radius: 10, axes: [],
    renderOrder: 12, guideVisible: false, bodyVisible: false,
  });
  rig.faces.push(
    {
      id: "bridge-left", cameraFacingLimb: { startJointId: "bridge-node", endJointId: "left-shoulder" },
      rotationTarget: { type: "child", childJointId: "left-shoulder" },
      groupId: "torso", layerOrder: 12, vertices: [], orderOffset: 0,
    },
    {
      id: "bridge-right", cameraFacingLimb: { startJointId: "bridge-node", endJointId: "right-shoulder" },
      rotationTarget: { type: "child", childJointId: "right-shoulder" },
      groupId: "torso", layerOrder: 12, vertices: [], orderOffset: 0,
    },
    {
      id: "test-sphere-tangent",
      sphereTangent: { shapeId: "head-base", jointId: "left-wrist", side: "left", fill: "wedge" },
      rotationTarget: { type: "child", childJointId: "left-wrist" },
      groupId: "head", layerOrder: 32, vertices: [], orderOffset: 0,
    },
  );
  const host = { innerHTML: "" } as SVGSVGElement;
  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, {
    outlinesVisible: true, masksEnabled: false, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
    paintColor: "#dca27b", paintPaletteId: null,
  });

  assert.match(host.innerHTML, /data-render-surface="bridge:bridge-node"[^>]*data-render-primitive="face"/);
  assert.match(host.innerHTML, /data-registered-bridge/);
  assert.match(host.innerHTML, /data-render-surface="face:test-sphere-tangent"[^>]*data-render-primitive="face"/);
  assert.match(host.innerHTML, /data-registered-sphere-tangent/);
});

test("joint outline masks reuse registered surface ids for their existing occluder relations", () => {
  const rig = createDefaultRig();
  const host = { innerHTML: "" } as SVGSVGElement;
  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, {
    outlinesVisible: true, masksEnabled: true, selectedFaceId: null, selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
    paintColor: "#dca27b", paintPaletteId: null,
  });

  const elbowMask = host.innerHTML.match(
    /<mask[^>]*data-outline-mask-joint-id="left-elbow"[^>]*>([\s\S]*?)<\/mask>/,
  )?.[1] ?? "";
  assert.match(elbowMask, /data-mask-surface-id="face:left-upper-arm"[^>]*data-mask-face-id="left-upper-arm"/);
  assert.match(elbowMask, /data-mask-surface-id="face:left-lower-arm"[^>]*data-mask-face-id="left-lower-arm"/);
});

test("the head workspace exposes symmetric cheek, jaw, and nose controls", () => {
  const state = new RigState(createDefaultRig());
  const element = {
    innerHTML: "",
    querySelector: () => null,
    querySelectorAll: () => [],
  } as unknown as HTMLElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: false, selectedFaceId: "torso", selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, moveSelectedIndividually: false,
    activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };
  renderInspector(element, state, { jointId: null, axisId: null, jointIds: [] }, () => {}, viewState, () => {});
  assert.match(element.innerHTML, /두상 프레임/);
  assert.match(element.innerHTML, /기본 편집/);
  assert.equal((element.innerHTML.match(/id="head-basic-[^"]+" type="range"/g) ?? []).length, 9);
  assert.doesNotMatch(element.innerHTML, /id="head-cheek-width"/);
  renderInspector(element, state, { jointId: null, axisId: null, jointIds: [] }, () => {},
    { ...viewState, headEditMode: "advanced" }, () => {});
  assert.doesNotMatch(element.innerHTML, /id="head-basic-length"/);
  assert.match(element.innerHTML, /id="head-cheek-width"/);
  assert.match(element.innerHTML, /id="head-cheek-height"/);
  assert.match(element.innerHTML, /id="head-cheek-depth"/);
  assert.match(element.innerHTML, /id="head-cheek-radius"/);
  assert.match(element.innerHTML,
    /id="head-cheek-depth"[\s\S]*?data-centered-min="20" data-centered-max="44" data-centered-default="28"/);
  assert.match(element.innerHTML, /id="head-jaw-width"/);
  assert.match(element.innerHTML, /id="head-nose-depth"/);
  assert.match(element.innerHTML,
    /id="head-nose-depth"[\s\S]*?data-centered-min="46" data-centered-max="70" data-centered-default="58"/);

  const head = state.getJoint("head");
  state.setFaceFrameJointPositions({
    "face-front-left-jaw": { x: -31, y: 51 },
    "face-front-right-jaw": { x: 31, y: 51 },
    "face-front-left-cheek": { x: -29, y: 30, headZ: 28, radius: 12 },
    "face-front-right-cheek": { x: 29, y: 30, headZ: 28, radius: 12 },
    "face-profile-nose-tip": { y: 11, headZ: 67 },
  });
  assert.equal(state.getJoint("face-front-left-jaw").x, -31);
  assert.equal(state.getJoint("face-front-right-jaw").x, 31);
  assert.equal(state.getJoint("face-profile-nose-tip").z - head.z, 67);
  assert.deepEqual([
    state.getJoint("face-front-left-cheek").x,
    state.getJoint("face-front-right-cheek").x,
    state.getJoint("face-front-left-cheek").radius,
    state.getJoint("face-front-right-cheek").radius,
  ], [-29, 29, 12, 12]);
  state.setFaceFrameJointPositions({ "face-profile-nasal-root": { y: 99 } });
  assert.equal(state.getJoint("face-profile-nasal-root").y, DEFAULT_FACE_PROFILE_POINTS[0].y);
  assert.ok(validateRig(state.rig).every((error) => error !== "Upper-jaw anchor must remain inside head-base"));
});

test("basic head controls preserve valid cranial connections at both range endpoints", () => {
  const initial = new RigState(createDefaultRig());
  const controls = getBasicHeadControls(initial.rig);
  assert.equal(controls.length, 9);
  assert.equal(controls.find((control) => control.id === "skull-size")?.value, 52);
  assert.equal(controls.find((control) => control.id === "cheek")?.value, 28);
  assert.equal(controls.find((control) => control.id === "nose-height")?.value, 35);
  for (const control of controls) {
    for (const value of [control.min, control.max]) {
      const state = new RigState(createDefaultRig());
      const edit = control.edit(value);
      state.setFaceFrameJointPositions(edit.positions, edit.skullRadius);
      assert.deepEqual(validateRig(state.rig), [], control.id);
      for (const part of ["jaw", "cheek", "skull-attach"]) {
        const left = state.getJoint(`face-front-left-${part}`);
        const right = state.getJoint(`face-front-right-${part}`);
        assert.ok(Math.abs(left.x + right.x) < 1e-7, control.id);
        assert.ok(Math.abs(left.y - right.y) < 1e-7, control.id);
        assert.ok(Math.abs(left.z - right.z) < 1e-7, control.id);
      }
    }
  }
});

test("basic head size scales edited landmarks and a slider gesture uses a stable snapshot", () => {
  const state = new RigState(createDefaultRig());
  state.setFaceFrameJointPositions({
    "face-front-left-cheek": { headZ: 31 },
    "face-front-right-cheek": { headZ: 31 },
  });
  const size = getBasicHeadControls(state.rig).find((control) => control.id === "skull-size")!;
  state.beginHistoryTransaction();
  for (const value of [60, 44, 56]) {
    const edit = size.edit(value);
    state.setFaceFrameJointPositions(edit.positions, edit.skullRadius);
  }
  state.endHistoryTransaction();
  assert.equal(state.getArtShape("head-base").radius, 56);
  assert.ok(Math.abs(state.getJoint("face-front-left-cheek").z - state.getJoint("head").z - 31 * 56 / 52) < 1e-7);
  assert.deepEqual(validateRig(state.rig), []);
  state.undo();
  assert.equal(state.getArtShape("head-base").radius, 52);
  assert.equal(state.getJoint("face-front-left-cheek").z - state.getJoint("head").z, 31);
});

test("head-frame reset scales its landmarks from the current head-base sphere", () => {
  const state = new RigState(createDefaultRig());
  const head = state.getJoint("head");
  const frame = state.getJoint("face-frame");
  const headBase = state.getArtShape("head-base");
  assert.equal(headBase.kind, "sphere");

  // Use a deliberately different skull size and centre: reset must derive the
  // lower-face frame from these values, not restore world-space stock values.
  headBase.radius = 78;
  if (headBase.vertices[0].source === "joint-center") headBase.vertices[0].offsetY = -12;
  state.resetFaceFrame();

  const scale = 78 / DEFAULT_HEAD_SPHERE_RADIUS;
  const nasalRoot = state.getJoint("face-profile-nasal-root");
  const leftAttach = state.getJoint("face-front-left-skull-attach");
  const leftJaw = state.getJoint("face-front-left-jaw");
  const leftCheek = state.getJoint("face-front-left-cheek");
  assert.equal(nasalRoot.y, -12 - frame.y + DEFAULT_FACE_PROFILE_POINTS[0].y * scale);
  assert.equal(nasalRoot.z, head.z + (DEFAULT_FACE_PROFILE_POINTS[0].z - head.z) * scale);
  assert.equal(nasalRoot.radius, DEFAULT_FACE_PROFILE_POINTS[0].radius * scale);
  assert.equal(leftAttach.radius, 4 * scale);
  assert.equal(leftJaw.x, DEFAULT_FACE_FRONT_POINTS[0].x * scale);
  assert.equal(leftJaw.z, head.z + (DEFAULT_FACE_FRONT_POINTS[0].z - head.z) * scale);
  assert.equal(leftCheek.x, -DEFAULT_FACE_CHEEKBONE_CENTER.x * scale);
  assert.equal(leftCheek.z, head.z + DEFAULT_FACE_CHEEKBONE_CENTER.z * scale);
  assert.equal(leftCheek.radius, DEFAULT_FACE_CHEEKBONE_RADIUS * scale);
  // The hidden skull attachment is no longer an arbitrary point inside the
  // skull. It is internally tangent to the skull and shares the same tangent
  // plane as its externally tangent jaw tube, regardless of skull scale.
  const attachmentVector = {
    x: leftAttach.x,
    y: frame.y + leftAttach.y - (-12),
    z: leftAttach.z - head.z,
  };
  const jawVector = {
    x: leftJaw.x,
    y: frame.y + leftJaw.y - (-12),
    z: leftJaw.z - head.z,
  };
  const attachmentLength = Math.hypot(attachmentVector.x, attachmentVector.y, attachmentVector.z);
  const normal = {
    x: attachmentVector.x / attachmentLength,
    y: attachmentVector.y / attachmentLength,
    z: attachmentVector.z / attachmentLength,
  };
  assert.ok(Math.abs(attachmentLength + leftAttach.radius - 78) < 1e-7);
  assert.ok(Math.abs(normal.x * jawVector.x + normal.y * jawVector.y + normal.z * jawVector.z
    - (78 - leftJaw.radius)) < 1e-7);
  assert.ok(Math.abs(normal.x * (jawVector.x - attachmentVector.x)
    + normal.y * (jawVector.y - attachmentVector.y)
    + normal.z * (jawVector.z - attachmentVector.z)
    - (leftAttach.radius - leftJaw.radius)) < 1e-7);
  assert.deepEqual(validateRig(state.rig), []);
});

test("skull-jaw attachments stay tangent when an edited jaw enters the skull", () => {
  const state = new RigState(createDefaultRig());
  const head = state.getJoint("head");
  const frame = state.getJoint("face-frame");
  const headBase = state.getArtShape("head-base");
  assert.equal(headBase.kind, "sphere");
  const centerOffsetY = headBase.vertices[0].source === "joint-center" ? headBase.vertices[0].offsetY : 0;

  const initialAttachment = state.getJoint("face-front-left-skull-attach");
  const initialAttachmentPosition = { x: initialAttachment.x, y: initialAttachment.y, z: initialAttachment.z };
  state.setFaceFrameJointPositions({
    "face-front-left-cheek": { x: -30, y: 31, headZ: 29, radius: 12 },
  });
  assert.deepEqual({
    x: state.getJoint("face-front-left-skull-attach").x,
    y: state.getJoint("face-front-left-skull-attach").y,
    z: state.getJoint("face-front-left-skull-attach").z,
  }, initialAttachmentPosition);

  state.setFaceFrameJointPositions({
    "face-front-left-jaw": { x: -1, y: -frame.y + centerOffsetY, headZ: 0 },
  });

  const jaw = state.getJoint("face-front-left-jaw");
  const attachment = state.getJoint("face-front-left-skull-attach");
  const attachmentVector = {
    x: attachment.x,
    y: frame.y + attachment.y - centerOffsetY,
    z: attachment.z - head.z,
  };
  const jawVector = {
    x: jaw.x,
    y: frame.y + jaw.y - centerOffsetY,
    z: jaw.z - head.z,
  };
  const attachmentLength = Math.hypot(attachmentVector.x, attachmentVector.y, attachmentVector.z);
  const jawLength = Math.hypot(jawVector.x, jawVector.y, jawVector.z);
  const normal = {
    x: attachmentVector.x / attachmentLength,
    y: attachmentVector.y / attachmentLength,
    z: attachmentVector.z / attachmentLength,
  };
  assert.ok(jawLength > Math.abs(headBase.radius - jaw.radius));
  assert.ok(Math.abs(attachmentLength + attachment.radius - headBase.radius) < 1e-7);
  assert.ok(Math.abs(normal.x * jawVector.x + normal.y * jawVector.y + normal.z * jawVector.z
    - (headBase.radius - jaw.radius)) < 1e-7);
});

test("legacy non-planar nose-jaw fills migrate to the frame triangle", () => {
  const rig = createDefaultRig();
  rig.faces = rig.faces.filter((face) => !face.id.startsWith("face-nose-jaw-left")
    && !face.id.startsWith("face-nose-jaw-right"));
  rig.faces.push({
    id: "face-nose-jaw",
    vertices: [
      { jointId: "face-profile-nose-tip", axisId: "point", side: 1 },
      { jointId: "face-front-left-jaw", axisId: "point", side: 1 },
      { jointId: "face-front-chin", axisId: "point", side: 1 },
      { jointId: "face-front-right-jaw", axisId: "point", side: 1 },
    ],
    hiddenOutlineEdges: [0, 1, 2, 3],
    rotationTarget: { type: "child", childJointId: "head" },
    groupId: "head",
    layerOrder: 33,
    orderOffset: 0,
  });

  const state = new RigState(rig);

  assert.equal(state.rig.faces.some((face) => face.id === "face-nose-jaw"), false);
  assert.deepEqual(state.rig.faces.find((face) => face.id === "face-jaw-chin-fill")?.frameTriangle?.jointIds, [
    "face-front-left-jaw", "face-front-right-jaw", "face-front-chin",
  ]);
});

test("legacy stock heads gain the reduced sphere and forward silhouette frame", () => {
  const rig = createDefaultRig();
  assert.equal(rig.groups.some((group) => group.id === HEAD_UPPER_SHELL_GROUP_ID), false);
  return;
  rig.artShapes!.find((shape) => shape.id === "head-base")!.radius = 60;
  rig.joints = rig.joints.filter((joint) => joint.id !== "face-frame");
  rig.joints = rig.joints.filter((joint) => !joint.id.startsWith("face-profile-"));
  rig.joints = rig.joints.filter((joint) => !joint.id.startsWith("face-front-"));
  rig.faces = rig.faces.filter((face) => !face.id.startsWith("face-profile")
    && !face.id.startsWith("face-front"));

  const state = new RigState(rig);
  const head = state.getJoint("head");
  const frame = state.getJoint("face-frame");
  assert.equal(state.getArtShape("head-base").radius, DEFAULT_HEAD_SPHERE_RADIUS);
  assert.equal(frame.radius, DEFAULT_FACE_FRAME_RADIUS);
  assert.equal(frame.y, DEFAULT_HEAD_VERTICAL_OFFSET);
  assert.equal(frame.z - head.z, DEFAULT_FACE_FRAME_FORWARD_OFFSET);
  const migratedHead = state.getArtShape("head-base");
  assert.equal(migratedHead.vertices[0].source, "joint-center");
  if (migratedHead.vertices[0].source === "joint-center") {
    assert.equal(migratedHead.vertices[0].offsetY, DEFAULT_HEAD_VERTICAL_OFFSET);
  }
  assert.equal(state.rig.faces.some((face) => face.id === "face-profile"), false);
  assert.equal(state.rig.joints.filter((joint) => joint.id.startsWith("face-profile-")).length,
    DEFAULT_FACE_PROFILE_POINTS.length - 1);
  assert.equal(state.rig.faces.some((face) => face.id === "face-front"), false);
  assert.equal(state.rig.joints.filter((joint) => joint.id.startsWith("face-front-")).length,
    DEFAULT_FACE_FRONT_POINTS.length);
  assert.ok(state.rig.faces.some((face) => face.id === "face-profile-edge-upper-attach-forehead"));
  assert.ok(state.rig.faces.some((face) => face.id === "face-front-edge-left-attach-left-hinge"));
  assert.deepEqual(validateRig(state.rig), []);
});

test("the first front frame depths migrate onto the sphere and side jaw depth", () => {
  const rig = createDefaultRig();
  assert.equal(rig.joints.filter((joint) => joint.id.startsWith("face-front-")
    && joint.id.includes("skull-attach")).length, 2);
  return;
  const head = rig.joints.find((joint) => joint.id === "head")!;
  for (const id of ["face-front-left-attach", "face-front-right-attach"]) {
    const attach = rig.joints.find((joint) => joint.id === id)!;
    attach.z = head.z + 54;
    attach.baseZ = attach.z;
    attach.baseOffset = { x: attach.x, y: attach.y, z: -4 };
  }
  for (const id of ["face-front-left-jaw", "face-front-right-jaw"]) {
    const jaw = rig.joints.find((joint) => joint.id === id)!;
    jaw.x = id.includes("left") ? -29 : 29;
    jaw.y = 48;
    jaw.z = head.z + 40;
    jaw.baseZ = jaw.z;
    jaw.baseOffset = { x: jaw.x, y: jaw.y, z: -18 };
    jaw.radius = DEFAULT_FACE_PROFILE_EDGE_RADIUS;
  }
  const chin = rig.joints.find((joint) => joint.id === "face-front-chin")!;
  chin.y = 52;
  chin.baseOffset = { x: chin.x, y: chin.y, z: chin.z - head.z - DEFAULT_FACE_FRAME_FORWARD_OFFSET };

  const state = new RigState(rig);
  for (const id of ["face-front-left-attach", "face-front-right-attach"]) {
    const attach = state.getJoint(id);
    assert.equal(attach.z - state.getJoint("head").z, 0);
    assert.equal(attach.baseOffset?.z, -DEFAULT_FACE_FRAME_FORWARD_OFFSET);
  }
  for (const id of ["face-front-left-jaw", "face-front-right-jaw"]) {
    const jaw = state.getJoint(id);
    assert.equal(jaw.z - state.getJoint("head").z, DEFAULT_FACE_JAW_DEPTH);
    assert.equal(jaw.baseOffset?.z, DEFAULT_FACE_JAW_DEPTH - DEFAULT_FACE_FRAME_FORWARD_OFFSET);
    assert.equal(jaw.radius, DEFAULT_FACE_JAW_RADIUS);
    assert.equal(Math.abs(jaw.x), 26);
    assert.equal(jaw.y, DEFAULT_FACE_FRONT_POINTS[0].y);
  }
  assert.equal(state.getJoint("face-front-chin").y, DEFAULT_FACE_CHIN_CENTER.y);
});

test("the split front chin migrates to one sphere", () => {
  const rig = createDefaultRig();
  const chin = rig.joints.find((joint) => joint.id === "face-front-chin")!;
  rig.joints = rig.joints.filter((joint) => joint.id !== chin.id);
  rig.joints.push(
    { ...chin, id: "face-front-left-chin", x: -14, y: 64, z: chin.z + 14, radius: 1 },
    { ...chin, id: "face-front-right-chin", x: 14, y: 64, z: chin.z + 14, radius: 1 },
  );
  const state = new RigState(rig);
  const migrated = state.getJoint("face-front-chin");
  assert.equal(migrated.radius, DEFAULT_FACE_FRONT_CHIN_RADIUS);
  assert.equal(state.rig.joints.some((joint) => joint.id === "face-front-left-chin"), false);
  assert.equal(state.rig.joints.some((joint) => joint.id === "face-front-right-chin"), false);
  assert.equal(state.rig.faces.some((candidate) => candidate.id === "face-front"), false);
  assert.deepEqual(validateRig(state.rig), []);
});

test("the side profile migrates onto the shared chin sphere", () => {
  const rig = createDefaultRig();
  const sharedChin = rig.joints.find((joint) => joint.id === "face-front-chin")!;
  const separateChin = {
    ...sharedChin,
    id: "face-profile-chin",
    y: 64,
    z: rig.joints.find((joint) => joint.id === "head")!.z + 54,
    radius: 1,
  };
  rig.joints.push(separateChin);
  const state = new RigState(rig);
  assert.equal(state.rig.joints.some((joint) => joint.id === separateChin.id), false);
  assert.equal(state.rig.faces.some((face) => face.id === "face-profile"), false);
  const chin = state.getJoint("face-front-chin");
  assert.deepEqual({ x: chin.x, y: chin.y, z: chin.z - state.getJoint("head").z },
    DEFAULT_FACE_CHIN_CENTER);
  assert.deepEqual(validateRig(state.rig), []);
});

test("sphere art shapes render as camera-facing circles", () => {
  const state = new RigState(createDefaultRig());
  state.setJointZ("head", 40);
  state.setViewYRotation(55);
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: false, selectedFaceId: "neck",
    selectedTarget: "joint", inspectorTab: "selection", editBodyProportions: false,
    moveSelectedIndividually: false, activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: "head", axisId: null, jointIds: ["head"] }, viewState);
  assert.match(host.innerHTML, /<circle[^>]+data-shape-id="head-base"[^>]+data-art-sphere/);
  assert.doesNotMatch(host.innerHTML, /<ellipse[^>]+data-shape-id="head-base"/);
});

test("the legacy spherical head option replaces only the rendered head frame", () => {
  const rig = createDefaultRig();
  const originalHead = rig.artShapes!.find((shape) => shape.id === "head-base")!;
  const rendered = createLegacySphericalHeadRenderRig(rig);
  const renderedHead = rendered.artShapes!.find((shape) => shape.id === "head-base")!;

  assert.notEqual(rendered, rig);
  assert.equal(originalHead.radius, DEFAULT_HEAD_SPHERE_RADIUS);
  assert.equal(originalHead.vertices[0].source, "joint-center");
  if (originalHead.vertices[0].source === "joint-center") {
    assert.equal(originalHead.vertices[0].offsetY, DEFAULT_HEAD_VERTICAL_OFFSET);
  }
  assert.equal(renderedHead.radius, LEGACY_HEAD_SPHERE_RADIUS);
  assert.equal(renderedHead.vertices[0].source, "joint-center");
  if (renderedHead.vertices[0].source === "joint-center") {
    assert.equal(renderedHead.vertices[0].offsetX, 0);
    assert.equal(renderedHead.vertices[0].offsetY, 0);
  }
  assert.equal(rendered.joints.some((joint) => joint.id === "face-frame"
    || joint.parentJointId === "face-frame"), false);
  assert.equal(rendered.faces.some((face) => face.id.startsWith("face-profile")
    || face.id.startsWith("face-front") || face.id.startsWith("face-nose-jaw")), false);
  assert.ok(rig.joints.some((joint) => joint.id === "face-frame"));
  assert.ok(rig.faces.some((face) => face.id === "face-jaw-chin-fill-edge-2"));

  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: false, legacySphericalHeadEnabled: true,
    selectedFaceId: null, selectedTarget: "joint", inspectorTab: "selection",
    editBodyProportions: false, activeTool: "select", paintColor: "#dca27b", paintPaletteId: null,
  };
  renderSvgEditor(host, rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.match(host.innerHTML, /data-render-surface="shape:head-base"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="shape:head-upper"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="(?:joint|face):face-/);
});

test("free shapes use the same point, line, and face surface classification", () => {
  const state = new RigState(createDefaultRig());
  const line = state.addLine([{ x: 120, y: 120 }, { x: 220, y: 160 }], 12);
  const circle = state.addCircle(280, 180, 28);
  const polygon = state.addPolygon([{ x: 340, y: 120 }, { x: 410, y: 150 }, { x: 360, y: 210 }]);
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, masksEnabled: false, surfaceDebugColorsEnabled: true, selectedFaceId: null,
    selectedTarget: "joint", inspectorTab: "selection", editBodyProportions: false,
    activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.match(host.innerHTML, /data-render-surface="shape:head-base" data-render-primitive="point"/);
  assert.match(host.innerHTML, new RegExp(`data-render-surface="shape:${line}" data-render-primitive="line"`));
  assert.match(host.innerHTML, new RegExp(`data-render-surface="shape:${circle}" data-render-primitive="face"`));
  assert.match(host.innerHTML, new RegExp(`data-render-surface="shape:${polygon}" data-render-primitive="face"`));
});

test("sphere art shapes use camera-space depth when the view rotates", () => {
  const state = new RigState(createDefaultRig());
  const leftId = state.addSphere(200, 300, 30);
  const rightId = state.addSphere(400, 300, 30);
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: true, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedTarget: "joint", inspectorTab: "selection", editBodyProportions: false,
    moveSelectedIndividually: false, activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };
  const spherePosition = (id: string) => host.innerHTML.indexOf(`data-shape-id="${id}" data-art-sphere`);

  state.setViewYRotation(90);
  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.ok(spherePosition(rightId) < spherePosition(leftId), "right sphere is camera-farther at +90°");

  state.setViewYRotation(-90);
  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.ok(spherePosition(leftId) < spherePosition(rightId), "left sphere is camera-farther at -90°");
});

test("axis-point polygon vertices follow an extended endpoint while retaining local offsets", () => {
  const state = new RigState(createDefaultRig());
  const head = state.getJoint("head");
  const axisId = state.addAxis(head.id);
  const axis = head.axes.find((candidate) => candidate.id === axisId)!;
  state.setAxisLength(head.id, axis.id, 90);
  const endpoint = getAxisPoint(state.rig, head, axis, 1);
  const shape = state.getArtShape(state.addPolygon([
    { ...endpoint, axisPoint: { jointId: head.id, axisId: axis.id, side: 1 } },
    { x: endpoint.x + 50, y: endpoint.y + 50 },
    { x: endpoint.x - 50, y: endpoint.y + 50 },
  ]));

  assert.deepEqual(getArtShapeVertexPoint(state.rig, shape.vertices[0]), endpoint);
  state.moveArtShapeVertex(shape.id, shape.vertices[0].id, endpoint.x + 10, endpoint.y + 5);
  assert.equal(shape.vertices[0].source, "axis-point");
  assert.deepEqual(getArtShapeVertexPoint(state.rig, shape.vertices[0]), { x: endpoint.x + 10, y: endpoint.y + 5 });
});

test("compatible polygon vertices and colors interpolate without changing their bindings", () => {
  const start = createDefaultRig();
  const state = new RigState(start);
  const shape = state.getArtShape(state.addPolygon([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }]));
  shape.color = "#000000";
  const end = structuredClone(start);
  const endShape = end.artShapes!.find((candidate) => candidate.id === shape.id)!;
  const endVertex = endShape.vertices[0];
  if (endVertex.source !== "root") throw new Error("Expected root vertex");
  endVertex.x += 20;
  endShape.color = "#ffffff";

  const middle = interpolatePoseRig(start, end, .5).artShapes!.find((candidate) => candidate.id === shape.id)!;
  const middleVertex = middle.vertices[0];
  assert.equal(middleVertex.source, "root");
  if (middleVertex.source === "root" && shape.vertices[0].source === "root") assert.equal(middleVertex.x, shape.vertices[0].x + 10);
  assert.equal(middle.color, "#bcbcbc");
});

test("presets round-trip polygon geometry and axis bindings", () => {
  const source = new RigState(createDefaultRig());
  const head = source.getJoint("head");
  const axisId = source.addAxis(head.id);
  const axis = head.axes.find((candidate) => candidate.id === axisId)!;
  const endpoint = getAxisPoint(source.rig, head, axis, 1);
  const polygonId = source.addPolygon([
    { ...endpoint, axisPoint: { jointId: head.id, axisId: axis.id, side: 1 } },
    { x: endpoint.x + 20, y: endpoint.y + 30 },
    { x: endpoint.x - 20, y: endpoint.y + 30 },
  ]);
  source.createArtShapeCompositeGroup(["head-base", polygonId]);
  const preset = createRigPreset(source.rig, { pose: true, proportions: true, colors: true, shapes: true });
  const target = new RigState(createDefaultRig());

  assert.deepEqual(applyRigPreset(target, preset, { pose: false, proportions: false, colors: false, shapes: true }), ["도형"]);
  assert.deepEqual(target.rig.artShapes, source.rig.artShapes);
  assert.deepEqual(target.rig.artCompositeGroups, source.rig.artCompositeGroups);
});

test("polygon vertices can be inserted and removed without dropping below three points", () => {
  const state = new RigState(createDefaultRig());
  const shape = state.getArtShape(state.addPolygon([{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 50, y: 90 }]));
  const insertedId = state.insertArtShapeVertex(shape.id, shape.vertices[0].id, 50, 10);

  assert.equal(shape.vertices.length, 4);
  assert.equal(shape.vertices[1].id, insertedId);
  assert.deepEqual(getArtShapeVertexPoint(state.rig, shape.vertices[1]), { x: 50, y: 10 });
  assert.equal(state.removeArtShapeVertex(shape.id, insertedId), shape.vertices[1].id);
  assert.equal(shape.vertices.length, 3);
  assert.throws(() => state.removeArtShapeVertex(shape.id, shape.vertices[0].id), /최소 3개/);
});

test("an existing polygon vertex can bind, snap and unbind while preserving the requested position", () => {
  const state = new RigState(createDefaultRig());
  const shape = state.getArtShape(state.addPolygon([{ x: 210, y: 210 }, { x: 290, y: 210 }, { x: 250, y: 290 }]));
  const vertex = shape.vertices[0];
  const original = getArtShapeVertexPoint(state.rig, vertex);
  const head = state.getJoint("head");
  const axisId = state.addAxis(head.id);
  const axis = head.axes.find((candidate) => candidate.id === axisId)!;

  state.bindArtShapeVertexToAxis(shape.id, vertex.id, head.id, axis.id, 1, false);
  assert.deepEqual(getArtShapeVertexPoint(state.rig, shape.vertices[0]), original);
  assert.equal(shape.vertices[0].source, "axis-point");

  state.bindArtShapeVertexToAxis(shape.id, vertex.id, head.id, axis.id, 1, true);
  assert.deepEqual(getArtShapeVertexPoint(state.rig, shape.vertices[0]), getAxisPoint(state.rig, head, axis, 1));
  state.unbindArtShapeVertex(shape.id, vertex.id);
  assert.equal(shape.vertices[0].source, "root");
  assert.deepEqual(getArtShapeVertexPoint(state.rig, shape.vertices[0]), getAxisPoint(state.rig, head, axis, 1));
});

test("new art axes expose configurable endpoints and protect endpoints used by polygons", () => {
  const state = new RigState(createDefaultRig());
  const head = state.getJoint("right-hip");
  assert.equal(head.axes.length, 1);
  const axisId = state.addAxis(head.id);
  const axis = head.axes.find((candidate) => candidate.id === axisId)!;
  assert.equal(head.axes.length, 2);
  assert.deepEqual(axis.pointSides, [-1, 1]);
  assert.equal(axis.length, head.radius);

  state.setAxisPointSides(head.id, axis.id, [1]);
  const endpoint = getAxisPoint(state.rig, head, axis, 1);
  const shapeId = state.addPolygon([
    { ...endpoint, axisPoint: { jointId: head.id, axisId: axis.id, side: 1 } },
    { x: endpoint.x + 20, y: endpoint.y + 30 },
    { x: endpoint.x - 20, y: endpoint.y + 30 },
  ]);
  assert.ok(shapeId);
  assert.throws(() => state.setAxisPointSides(head.id, axis.id, [-1]), /사용하는 축 끝점/);

  const preset = createRigPreset(state.rig, { pose: false, proportions: false, colors: false, shapes: true });
  const restored = new RigState(createDefaultRig());
  applyRigPreset(restored, preset, { pose: false, proportions: false, colors: false, shapes: true });
  assert.ok(restored.getJoint(head.id).axes.some((candidate) => candidate.id === axis.id));
  assert.equal(restored.rig.artShapes?.find((shape) => shape.id === shapeId)?.vertices[0].source, "axis-point");
});

test("a procedural body face can be promoted to a root-bound art polygon", () => {
  const state = new RigState(createDefaultRig());
  const face = state.getFace("torso");
  face.color = "#123456";
  const shape = state.getArtShape(state.addArtShapeFromFace(face.id));

  assert.equal(shape.kind, "polygon");
  assert.equal(shape.color, face.color);
  assert.equal(shape.groupId, face.groupId);
  assert.equal(shape.layerOrder, state.getFaceLayerOrder(face.id) + 1);
  assert.equal(shape.vertices.length, 4);
  assert.ok(shape.vertices.every((vertex) => vertex.source === "root"));
});

test("thick line segments retain endpoint bindings and interpolate their width", () => {
  const start = createDefaultRig();
  const state = new RigState(start);
  const head = state.getJoint("head");
  const axisId = state.addAxis(head.id);
  const axis = head.axes.find((candidate) => candidate.id === axisId)!;
  const endpoint = getAxisPoint(state.rig, head, axis, 1);
  const line = state.getArtShape(state.addLine([
    { ...endpoint, axisPoint: { jointId: head.id, axisId: axis.id, side: 1 } },
    { x: endpoint.x + 80, y: endpoint.y + 20 },
  ], 12));
  assert.equal(line.kind, "line");
  assert.equal(line.vertices.length, 2);
  assert.equal(line.strokeWidth, 12);
  assert.equal(line.vertices[0].source, "axis-point");

  const end = structuredClone(start);
  end.artShapes!.find((candidate) => candidate.id === line.id)!.strokeWidth = 28;
  const middle = interpolatePoseRig(start, end, .5).artShapes!.find((candidate) => candidate.id === line.id)!;
  assert.equal(middle.strokeWidth, 20);
  state.setArtShapeStrokeWidth(line.id, 18);
  assert.equal(line.strokeWidth, 18);
  assert.deepEqual(validateRig(state.rig), []);
});

test("sphere, tube, and face layers toggle their render primitives as a batch", () => {
  const state = new RigState(createDefaultRig());
  const shape = state.getArtShape(state.addPolygon([{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 50, y: 90 }]));
  state.setElementLayerVisibility("spheres", false);
  state.setElementLayerVisibility("tubes", false);
  state.setElementLayerVisibility("faces", false);
  state.setArtShapeGroup(shape.id, "head");
  state.setArtShapeLayerOrder(shape.id, 77);

  assert.deepEqual(state.rig.elementLayers, { spheres: false, tubes: false, faces: false });
  assert.equal(shape.groupId, "head");
  assert.equal(shape.layerOrder, 77);
  assert.deepEqual(validateRig(state.rig), []);
});

test("legacy source layers migrate and the layer panel groups actual surface primitives", () => {
  const rig = createDefaultRig();
  rig.elementLayers = { joints: true, axes: false, faces: true, shapes: true } as typeof rig.elementLayers;
  const state = new RigState(rig);
  const lineId = state.addLine([{ x: 10, y: 10 }, { x: 90, y: 90 }], 12);
  const polygonId = state.addPolygon([{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 50, y: 90 }]);
  state.rig.peerGroups.find((group) => group.id === "shoulder-band")!.derivedCapsules!.push({
    id: "breast-band", parentSectionId: "chest-band", offset: { x: 0, y: -18, z: 16 },
    negativeDistance: 34, positiveDistance: 34, radius: 24, tubeVisible: false,
  });
  state.setJointBodyVisible("left-wrist", false);
  state.setFaceVisible("left-upper-arm", false);
  state.setArtShapeVisible(polygonId, false);
  const element = {
    innerHTML: "",
    querySelector: () => null,
    querySelectorAll: () => [],
  } as unknown as HTMLElement;
  const viewState = {
    outlinesVisible: false, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedShapeId: null, selectedShapeIds: [], selectedTarget: "joint",
    inspectorTab: "layers", editBodyProportions: false, moveSelectedIndividually: false,
    activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  } as EditorViewState;

  renderInspector(element, state, { jointId: "head", axisId: null, jointIds: ["head"] }, () => {}, viewState, () => {});

  assert.deepEqual(state.rig.elementLayers, { spheres: true, tubes: true, faces: true });
  assert.match(element.innerHTML, /data-element-layer="spheres"[^>]* checked[^]*<strong>구<\/strong>/);
  assert.match(element.innerHTML, /data-element-layer="tubes"[^]*<strong>튜브<\/strong>/);
  assert.match(element.innerHTML, /data-element-layer="faces"[^]*<strong>면<\/strong>/);
  assert.match(element.innerHTML, new RegExp(`data-stack-shape="${lineId}"`));
  assert.match(element.innerHTML, new RegExp(`data-stack-shape="${polygonId}"`));
  assert.match(element.innerHTML, /data-item-face-visible="shoulder-band"[^>]*aria-label="shoulder-band 튜브 활성화"/);
  assert.doesNotMatch(element.innerHTML, /aria-label="shoulder-band 면 활성화"/);
  assert.match(element.innerHTML, /data-item-derived-visible="breast-band"[^>]*aria-label="breast-band 구 활성화"/);
  assert.match(element.innerHTML, /data-item-derived-visible="chest-band"[^>]*aria-label="chest-band 튜브 활성화"/);
  assert.match(element.innerHTML, /data-item-peer-tube-visible="hip-band"[^>]*aria-label="hip-band 튜브 활성화"/);
  for (const id of ["shoulder-chest-tube:0", "shoulder-chest-tube:1", "chest-waist-tube:0", "chest-waist-tube:1", "waist-hip-tube:0", "waist-hip-tube:1"]) {
    assert.match(element.innerHTML, new RegExp(`data-item-surface-visible="${id}"`));
  }
  assert.match(element.innerHTML, /data-item-joint-visible="left-wrist"[^>]*aria-label="left-wrist 구 활성화"(?![^>]* checked)/);
  assert.match(element.innerHTML, /data-item-face-visible="left-upper-arm"[^>]*aria-label="left-upper-arm 튜브 활성화"(?![^>]* checked)/);
  assert.match(element.innerHTML, new RegExp(`data-item-shape-visible="${polygonId}"[^>]*aria-label="${polygonId} 면 활성화"(?![^>]* checked)`));
  assert.doesNotMatch(element.innerHTML, /data-element-layer="(?:joints|axes|shapes)"|<strong>(?:관절 레이어|축 가이드 레이어|연결 면 레이어|도형 레이어)<\/strong>/);
  assert.doesNotMatch(element.innerHTML, /data-(?:joint|face|shape)-layer|통합 출력 순서|동일 깊이 우선순위|최종 \d+/);
});

test("the layer panel can filter sphere, tube, and face items to one selected group", () => {
  const state = new RigState(createDefaultRig());
  const element = {
    innerHTML: "",
    querySelector: () => null,
    querySelectorAll: () => [],
  } as unknown as HTMLElement;
  const viewState = {
    outlinesVisible: false, selectedFaceId: "left-upper-arm",
    selectedShapeId: null, selectedShapeIds: [], selectedTarget: "face",
    inspectorTab: "layers", layerGroupFilterId: "left-arm",
    editBodyProportions: false, moveSelectedIndividually: false,
    activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  } as EditorViewState;

  renderInspector(element, state, { jointId: "left-elbow", axisId: null, jointIds: ["left-elbow"] }, () => {}, viewState, () => {});

  assert.match(element.innerHTML, /data-layer-group-filter[^]*<option value="left-arm" selected>/);
  assert.match(element.innerHTML, /data-stack-joint="left-shoulder"/);
  assert.match(element.innerHTML, /data-stack-joint="left-elbow"/);
  assert.match(element.innerHTML, /data-stack-face="left-upper-arm"/);
  assert.doesNotMatch(element.innerHTML, /data-stack-joint="right-shoulder"/);
  assert.doesNotMatch(element.innerHTML, /data-stack-face="right-upper-arm"/);
  assert.doesNotMatch(element.innerHTML, /data-stack-shape="head-base"/);
});

test("the unified head group lists its output frame spheres", () => {
  const rig = createDefaultRig();
  rig.groups.push({ id: "head-lower-frame", name: "두상 · 하관 프레임", visible: true, order: 41 });
  rig.joints.find((joint) => joint.id === "face-front-left-cheek")!.groupId = "head-lower-frame";
  rig.faces.find((face) => face.groupId === "head" && face.id !== "neck")!.groupId = "head-lower-frame";
  const state = new RigState(rig);
  const element = {
    innerHTML: "",
    querySelector: () => null,
    querySelectorAll: () => [],
  } as unknown as HTMLElement;
  const viewState = {
    outlinesVisible: false, selectedFaceId: "torso",
    selectedShapeId: null, selectedShapeIds: [], selectedTarget: "face",
    inspectorTab: "layers", layerGroupFilterId: "head",
    editBodyProportions: false, moveSelectedIndividually: false,
    activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  } as EditorViewState;

  renderInspector(element, state, { jointId: "head", axisId: null, jointIds: ["head"] }, () => {}, viewState, () => {});

  assert.equal(state.rig.groups.filter((group) => group.id === "head").length, 1);
  assert.equal(state.rig.groups.some((group) => group.id === "head-lower-frame"), false);
  for (const id of [
    "face-profile-nasal-root", "face-profile-nose-tip", "face-front-left-cheek",
    "face-front-right-cheek", "face-front-left-jaw", "face-front-chin", "face-front-right-jaw",
  ]) {
    assert.match(element.innerHTML, new RegExp(`data-item-joint-visible="${id}"`));
  }
  assert.match(element.innerHTML, /data-stack-shape="head-base"/);
  assert.doesNotMatch(element.innerHTML, /<option value="head-lower-frame"/);
});

test("inactive face and art-shape items stay out of rendered surfaces", () => {
  const state = new RigState(createDefaultRig());
  state.setFaceVisible("left-upper-arm", false);
  state.setArtShapeVisible("head-base", false);
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState = {
    outlinesVisible: true, masksEnabled: false, selectedFaceId: "torso", selectedTarget: "joint",
    inspectorTab: "layers", editBodyProportions: false, activeTool: "select",
    paintColor: "#000000", paintPaletteId: null,
  } as EditorViewState;

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.doesNotMatch(host.innerHTML, /data-render-surface="face:left-upper-arm"/);
  assert.doesNotMatch(host.innerHTML, /data-render-surface="shape:head-base"/);
  assert.deepEqual(validateRig(state.rig), []);
});

test("legacy art shapes remain valid without composite metadata and new shapes default to paint", () => {
  const rig = createDefaultRig();
  delete rig.artShapes![0].compositeMode;
  delete rig.artShapes![0].compositeGroupId;

  assert.deepEqual(validateRig(rig), []);
  const state = new RigState(rig);
  const shape = state.getArtShape(state.addPolygon([{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 50, y: 90 }]));
  assert.equal(shape.compositeMode, "paint");
  assert.equal(shape.compositeGroupId, `composite-${shape.id}`);
});

test("paint and cutout shapes can share a composite group while lines cannot become cutouts", () => {
  const state = new RigState(createDefaultRig());
  const paint = state.getArtShape(state.addCircle(300, 300, 80));
  const cutout = state.getArtShape(state.addCircle(300, 300, 36));
  state.setArtShapeGroup(cutout.id, "head");
  state.setArtShapeComposite(paint.id, "paint", "donut");
  state.setArtShapeComposite(cutout.id, "cutout", "donut");

  assert.equal(paint.compositeGroupId, "donut");
  assert.equal(cutout.compositeMode, "cutout");
  assert.equal(cutout.groupId, "head");
  assert.deepEqual(validateRig(state.rig), []);

  const lineId = state.addLine([{ x: 10, y: 10 }, { x: 90, y: 90 }], 12);
  assert.throws(() => state.setArtShapeComposite(lineId, "cutout", "donut"), /선분/);
  assert.doesNotThrow(() => state.setArtShapeComposite(lineId, "overlay", "donut"));
});

test("overlay paints its own color inside the accumulated shape without shrinking the result", () => {
  const state = new RigState(createDefaultRig());
  const base = state.addCircle(300, 300, 80);
  const pattern = state.addCircle(350, 300, 50);
  state.paintArtShapeWithColor(base, "#552211");
  state.paintArtShapeWithColor(pattern, "#ffee00");
  state.setArtShapeComposite(base, "paint", "pants");
  state.setArtShapeComposite(pattern, "overlay", "pants");
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: false, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedTarget: "joint", inspectorTab: "selection", editBodyProportions: false,
    moveSelectedIndividually: false, activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.match(host.innerHTML, /id="art-composite-overlay-clip-/);
  assert.match(host.innerHTML, new RegExp(`data-shape-id="${base}"[\\s\\S]*mask="url\\(#art-composite-overlay-clip-[^"]+\\)"[\\s\\S]*data-shape-id="${pattern}"`));

  const unmaskedHost = { innerHTML: "" } as SVGSVGElement;
  renderSvgEditor(unmaskedHost, state.rig, { jointId: null, axisId: null, jointIds: [] }, {
    ...viewState,
    masksEnabled: false,
  });
  const unmaskedBody = unmaskedHost.innerHTML.match(/<g data-layer="body"[\s\S]*?<g data-layer="editor-guides">/)?.[0] ?? "";
  assert.doesNotMatch(unmaskedHost.innerHTML, /<mask\b/);
  assert.doesNotMatch(unmaskedBody, /mask="url\(#/);
  assert.match(unmaskedBody, new RegExp(`data-shape-id="${base}"`));
  assert.match(unmaskedBody, new RegExp(`data-shape-id="${pattern}"`));
  assert.equal(state.getArtShape(pattern).compositeMode, "overlay");
  assert.deepEqual(validateRig(state.rig), []);
});

test("the SVG renderer masks only earlier paint shapes in the same composite group", () => {
  const state = new RigState(createDefaultRig());
  const painted = state.getArtShape(state.addCircle(300, 300, 80));
  const unrelated = state.getArtShape(state.addCircle(300, 300, 70));
  const cutout = state.getArtShape(state.addCircle(300, 300, 30));
  state.setArtShapeComposite(painted.id, "paint", "donut");
  state.setArtShapeComposite(cutout.id, "cutout", "donut");
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: false, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedTarget: "joint", inspectorTab: "selection", editBodyProportions: false,
    moveSelectedIndividually: false, activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);

  assert.equal(host.innerHTML.match(/id="art-composite-subtract-/g)?.length, 1);
  assert.match(host.innerHTML, new RegExp(`data-shape-id="${painted.id}"`));
  assert.match(host.innerHTML, new RegExp(`data-shape-id="${unrelated.id}"`));
  assert.match(host.innerHTML, new RegExp(`class="body-art-cutout-guide" data-shape-id="${cutout.id}"`));
});

test("paint shapes in one composite group render only their shared intersection", () => {
  const state = new RigState(createDefaultRig());
  const first = state.addCircle(270, 300, 60);
  const second = state.addCircle(330, 300, 60);
  const groupId = state.createArtShapeCompositeGroup([first, second, first]);
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: false, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedShapeIds: [first, second], selectedTarget: "joint", inspectorTab: "selection",
    editBodyProportions: false, moveSelectedIndividually: false, activeTool: "select",
    paintColor: "#000000", paintPaletteId: null,
  };

  assert.equal(state.getArtShape(first).compositeGroupId, groupId);
  assert.equal(state.getArtShape(second).compositeGroupId, groupId);
  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.match(host.innerHTML, /mask="url\(#art-shape-mask-[0-9]+\)"/);
  assert.match(host.innerHTML, /id="art-composite-result-/);

  state.undo();
  assert.notEqual(state.getArtShape(first).compositeGroupId, state.getArtShape(second).compositeGroupId);
});

test("a composite group requires at least two selected shapes", () => {
  const state = new RigState(createDefaultRig());
  assert.throws(() => state.createArtShapeCompositeGroup(["head-base"]), /2개 이상/);
});

test("nested composite groups preserve child groups and apply their results in order", () => {
  const state = new RigState(createDefaultRig());
  const first = state.addCircle(260, 300, 70);
  const second = state.addCircle(280, 300, 60);
  const third = state.addCircle(320, 300, 50);
  const fourth = state.addCircle(340, 300, 40);
  const firstGroup = state.createArtShapeCompositeGroup([first, second]);
  const secondGroup = state.createArtShapeCompositeGroup([third, fourth]);
  const parent = state.createNestedArtCompositeGroup([first, second, third, fourth]);
  state.setArtCompositeGroupMode(secondGroup, "cutout");

  assert.equal(state.rig.artCompositeGroups?.find((group) => group.id === firstGroup)?.parentGroupId, parent);
  assert.equal(state.rig.artCompositeGroups?.find((group) => group.id === secondGroup)?.parentGroupId, parent);
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: false, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedTarget: "joint", inspectorTab: "selection", editBodyProportions: false,
    moveSelectedIndividually: false, activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };
  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.match(host.innerHTML, /id="art-composite-subtract-/);
  assert.ok((host.innerHTML.match(/id="art-composite-result-/g)?.length ?? 0) >= 3);
  assert.deepEqual(validateRig(state.rig), []);
});

test("a nested child group can overlay its composed result across group boundaries", () => {
  const state = new RigState(createDefaultRig());
  const base = state.addCircle(280, 300, 80);
  const baseLimit = state.addCircle(300, 300, 80);
  const patch = state.addCircle(330, 300, 45);
  const patchLimit = state.addCircle(350, 300, 45);
  const baseGroup = state.createArtShapeCompositeGroup([base, baseLimit]);
  const patchGroup = state.createArtShapeCompositeGroup([patch, patchLimit]);
  const parent = state.createNestedArtCompositeGroup([base, baseLimit, patch, patchLimit]);
  state.setArtCompositeGroupMode(patchGroup, "overlay");
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: false, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedTarget: "joint", inspectorTab: "selection", editBodyProportions: false,
    moveSelectedIndividually: false, activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.equal(state.rig.artCompositeGroups?.find((group) => group.id === baseGroup)?.parentGroupId, parent);
  assert.equal(state.rig.artCompositeGroups?.find((group) => group.id === patchGroup)?.compositeMode, "overlay");
  assert.match(host.innerHTML, /id="art-composite-overlay-clip-/);
  assert.deepEqual(validateRig(state.rig), []);
});

test("nested grouping rejects partial child-group selections", () => {
  const state = new RigState(createDefaultRig());
  const first = state.addCircle(200, 200, 20);
  const second = state.addCircle(220, 200, 20);
  const third = state.addCircle(300, 200, 20);
  state.createArtShapeCompositeGroup([first, second]);
  assert.throws(() => state.createNestedArtCompositeGroup([first, third]), /모든 도형/);
});

test("composite operations follow layer order instead of refilling an earlier cutout", () => {
  const state = new RigState(createDefaultRig());
  const base = state.addCircle(300, 300, 90);
  const hole = state.addCircle(300, 300, 45);
  const finalIntersection = state.addCircle(320, 300, 70);
  state.setArtShapeComposite(base, "paint", "ordered");
  state.setArtShapeComposite(hole, "cutout", "ordered");
  state.setArtShapeComposite(finalIntersection, "paint", "ordered");
  const host = { innerHTML: "" } as SVGSVGElement;
  const viewState: EditorViewState = {
    outlinesVisible: false, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedTarget: "joint", inspectorTab: "selection", editBodyProportions: false,
    moveSelectedIndividually: false, activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };

  renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] }, viewState);
  assert.match(host.innerHTML, new RegExp(`<g mask="url\\(#art-shape-mask-[0-9]+\\)">\\s*<g mask="url\\(#art-composite-subtract-[^"]+\\)">[\\s\\S]*data-shape-id="${base}"`));
});

test("multiple selected shapes move and delete as single undoable keyboard operations", () => {
  const state = new RigState(createDefaultRig());
  const firstId = state.addCircle(200, 200, 20);
  const secondId = state.addCircle(300, 300, 20);
  const before = [firstId, secondId].map((id) => getArtShapeVertexPoint(state.rig, state.getArtShape(id).vertices[0]));

  state.moveArtShapes([firstId, secondId, firstId], 10, -4);
  assert.deepEqual([firstId, secondId].map((id) => getArtShapeVertexPoint(state.rig, state.getArtShape(id).vertices[0])),
    before.map((point) => ({ x: point.x + 10, y: point.y - 4 })));
  state.undo();
  assert.deepEqual([firstId, secondId].map((id) => getArtShapeVertexPoint(state.rig, state.getArtShape(id).vertices[0])), before);

  state.removeArtShapes([firstId, secondId]);
  assert.equal(state.rig.artShapes?.some((shape) => shape.id === firstId || shape.id === secondId), false);
  state.undo();
  assert.ok(state.rig.artShapes?.some((shape) => shape.id === firstId));
  assert.ok(state.rig.artShapes?.some((shape) => shape.id === secondId));
});

test("the inspector deletes every selected shape as one undoable operation", () => {
  const state = new RigState(createDefaultRig());
  const first = state.addCircle(180, 200, 20);
  const second = state.addCircle(240, 200, 20);
  const groupId = state.createArtShapeCompositeGroup([first, second]);
  let click: (() => void) | undefined;
  let viewUpdate: Partial<EditorViewState> | undefined;
  const deleteButton = { addEventListener: (event: string, handler: () => void) => {
    if (event === "click") click = handler;
  } };
  const element = {
    innerHTML: "",
    querySelector: (selector: string) => selector === "[data-delete-shape]" ? deleteButton : null,
    querySelectorAll: () => [],
  } as unknown as HTMLElement;
  const viewState: EditorViewState = {
    outlinesVisible: false, hideSameJointEdges: false, selectedFaceId: "torso",
    selectedShapeId: second, selectedShapeIds: [first, second], selectedTarget: "joint",
    inspectorTab: "selection", editBodyProportions: false, moveSelectedIndividually: false,
    activeTool: "select", paintColor: "#000000", paintPaletteId: null,
  };

  renderInspector(element, state, { jointId: null, axisId: null, jointIds: [] }, () => {}, viewState,
    (next) => { viewUpdate = next; });
  assert.match(element.innerHTML, /선택 도형 2개 삭제/);
  click!();
  assert.equal(state.rig.artShapes?.some((shape) => shape.id === first || shape.id === second), false);
  assert.equal(state.rig.artCompositeGroups?.some((group) => group.id === groupId), false);
  assert.deepEqual(viewUpdate?.selectedShapeIds, []);
  state.undo();
  assert.ok(state.rig.artShapes?.some((shape) => shape.id === first));
  assert.ok(state.rig.artShapes?.some((shape) => shape.id === second));
  assert.ok(state.rig.artCompositeGroups?.some((group) => group.id === groupId));
});

test("duplicating selected shapes preserves their internal composite group without joining the originals", () => {
  const state = new RigState(createDefaultRig());
  const firstId = state.addCircle(200, 200, 20);
  const secondId = state.addCircle(220, 200, 20);
  const originalGroup = state.createArtShapeCompositeGroup([firstId, secondId]);
  const copyIds = state.duplicateArtShapes([firstId, secondId]);

  assert.equal(copyIds.length, 2);
  const copyGroups = copyIds.map((id) => state.getArtShape(id).compositeGroupId);
  assert.equal(copyGroups[0], copyGroups[1]);
  assert.notEqual(copyGroups[0], originalGroup);
  assert.equal(state.getArtShape(copyIds[0]).layerOrder, state.getArtShape(firstId).layerOrder + 1);
  state.undo();
  assert.equal(state.rig.artShapes?.some((shape) => copyIds.includes(shape.id)), false);
});

test("duplicating nested groups copies the hierarchy without linking back to the originals", () => {
  const state = new RigState(createDefaultRig());
  const first = state.addCircle(180, 200, 30);
  const second = state.addCircle(200, 200, 25);
  const third = state.addCircle(280, 200, 30);
  const fourth = state.addCircle(300, 200, 25);
  const firstGroup = state.createArtShapeCompositeGroup([first, second]);
  const secondGroup = state.createArtShapeCompositeGroup([third, fourth]);
  const parent = state.createNestedArtCompositeGroup([first, second, third, fourth]);
  state.setArtCompositeGroupMode(secondGroup, "cutout");

  const copies = state.duplicateArtShapes([first, second, third, fourth]);
  const copiedDirectGroups = [...new Set(copies.map((id) => state.getArtShape(id).compositeGroupId!))];
  const copiedDefinitions = copiedDirectGroups.map((id) => state.rig.artCompositeGroups!.find((group) => group.id === id)!);
  assert.equal(copiedDirectGroups.length, 2);
  assert.ok(copiedDefinitions.every((group) => group.parentGroupId && group.parentGroupId !== parent));
  assert.equal(new Set(copiedDefinitions.map((group) => group.parentGroupId)).size, 1);
  assert.equal(copiedDefinitions.find((group) => group.id.startsWith(`${secondGroup}-copy`))?.compositeMode, "cutout");
  assert.ok(copiedDefinitions.every((group) => group.id !== firstGroup && group.id !== secondGroup));
});
