import type { ArtShape, Face, Joint, Rig } from "./types.ts";

export const DEFAULT_HEAD_SPHERE_RADIUS = 52;
export const DEFAULT_UPPER_HEAD_SPHERE_DEPTH = 14;
export const LEGACY_HEAD_SPHERE_RADIUS = 60;
export const DEFAULT_HEAD_VERTICAL_OFFSET = -8;
export const DEFAULT_FACE_FRAME_RADIUS = 52;
export const DEFAULT_FACE_FRAME_FORWARD_OFFSET = 58;
export const DEFAULT_FACE_PROFILE_EDGE_RADIUS = 1;
export const DEFAULT_FACE_NOSE_RADIUS = 6;
export const DEFAULT_FACE_NOSE_BRIDGE_RADIUS = 4;
export const DEFAULT_FACE_FOREHEAD_RADIUS = 14;
export const DEFAULT_FACE_JAW_HINGE_RADIUS = 6;
export const DEFAULT_FACE_FRONT_CHIN_RADIUS = 14;
export const DEFAULT_FACE_JAW_RADIUS = 11;
export const DEFAULT_FACE_CHIN_CENTER = { x: 0, y: 54, z: 40 } as const;
export const DEFAULT_FACE_JAW_DEPTH = 7.5;

export function createDefaultUpperHeadSphere(): ArtShape {
  return {
    id: "head-upper",
    kind: "sphere",
    vertices: [{
      id: "center",
      source: "joint-center",
      jointId: "head",
      offsetX: 0,
      offsetY: DEFAULT_HEAD_VERTICAL_OFFSET,
    }],
    radius: DEFAULT_HEAD_SPHERE_RADIUS,
    depthOffset: DEFAULT_UPPER_HEAD_SPHERE_DEPTH,
    groupId: "head",
    layerOrder: 35,
    compositeMode: "paint",
    compositeGroupId: "composite-head-upper",
  };
}

export const DEFAULT_FACE_PROFILE_POINTS = [
  // Start at the crown of the skull. Its tube to the forehead sphere uses
  // the shared external-tangent capsule boundary, never a centre-to-centre cut.
  { id: "upper-attach", y: -52, z: 0 },
  { id: "forehead", y: -32, z: 45.5, radius: DEFAULT_FACE_FOREHEAD_RADIUS },
  { id: "nose-bridge", y: 5.5, z: 54, radius: DEFAULT_FACE_NOSE_BRIDGE_RADIUS },
  // A real sphere keeps the nose-to-chin profile connection on the shared
  // sphere/tube rendering path instead of reducing it to a thin line.
  { id: "nose-tip", y: 15.5, z: 61, radius: DEFAULT_FACE_NOSE_RADIUS },
  { id: "chin", y: DEFAULT_FACE_CHIN_CENTER.y, z: DEFAULT_FACE_CHIN_CENTER.z },
  { id: "lower-attach", y: 49.5, z: DEFAULT_FACE_JAW_DEPTH },
] as const;

export const DEFAULT_FACE_FRONT_POINTS = [
  { id: "left-attach", x: -48, y: 20, z: 0 },
  { id: "left-hinge", x: -34, y: 34, z: 4, radius: DEFAULT_FACE_JAW_HINGE_RADIUS },
  { id: "left-jaw", x: -26, y: 47, z: DEFAULT_FACE_JAW_DEPTH, radius: DEFAULT_FACE_JAW_RADIUS },
  { id: "chin", ...DEFAULT_FACE_CHIN_CENTER, radius: DEFAULT_FACE_FRONT_CHIN_RADIUS },
  { id: "right-jaw", x: 26, y: 47, z: DEFAULT_FACE_JAW_DEPTH, radius: DEFAULT_FACE_JAW_RADIUS },
  { id: "right-hinge", x: 34, y: 34, z: 4, radius: DEFAULT_FACE_JAW_HINGE_RADIUS },
  { id: "right-attach", x: 48, y: 20, z: 0 },
] as const;

const LEGACY_FACE_FRAME_FORWARD_OFFSET = 61;
const LEGACY_FACE_FRONT_ATTACH_Z = 54;
const LEGACY_FACE_FRONT_JAW_Z = 40;
const LEGACY_FACE_FRONT_JAW_X = 30;
const LEGACY_FACE_FRONT_JAW_Y = 50;
const LEGACY_FACE_FRONT_CHIN_Y = 50;
const INTERIM_FACE_FRONT_JAW_X = 29;
const INTERIM_FACE_FRONT_JAW_Y = 48;
const INTERIM_FACE_FRONT_CHIN_Y = 52;
const PRE_PROPORTION_FACE_FRONT_JAW_Y = 46;
const PROPORTION_FACE_FRONT_JAW_Y = 50;
const PREVIOUS_FACE_NOSE_RADIUS = 10;
const PREVIOUS_FACE_NOSE_DEPTH = 70;

export function createDefaultFaceFrameJoint(headZ: number): Joint {
  const z = headZ + DEFAULT_FACE_FRAME_FORWARD_OFFSET;
  return {
    id: "face-frame",
    groupId: "head",
    parentJointId: "head",
    x: 0,
    y: DEFAULT_HEAD_VERTICAL_OFFSET,
    z,
    baseZ: z,
    baseOffset: { x: 0, y: DEFAULT_HEAD_VERTICAL_OFFSET, z: DEFAULT_FACE_FRAME_FORWARD_OFFSET },
    localRotation: 0,
    isVirtual: true,
    radius: DEFAULT_FACE_FRAME_RADIUS,
    axes: [
      { id: "top-center", angle: -90, pointSides: [1] },
      { id: "bottom-center", angle: 90, pointSides: [1] },
      { id: "top-left", angle: -135, pointSides: [1] },
      { id: "bottom-left", angle: 135, pointSides: [1] },
      { id: "top-right", angle: -45, pointSides: [1] },
      { id: "bottom-right", angle: 45, pointSides: [1] },
    ],
    renderOrder: 31,
    guideVisible: false,
    bodyVisible: false,
  };
}

export function createDefaultFaceProfileJoints(headZ: number): Joint[] {
  return DEFAULT_FACE_PROFILE_POINTS.filter((point) => point.id !== "chin").map((point) => {
    const z = headZ + point.z;
    return {
      id: `face-profile-${point.id}`,
      groupId: "head",
      parentJointId: "face-frame",
      x: 0,
      y: point.y,
      z,
      baseZ: z,
      baseOffset: { x: 0, y: point.y, z: point.z - DEFAULT_FACE_FRAME_FORWARD_OFFSET },
      localRotation: 0,
      isVirtual: true,
      radius: "radius" in point ? point.radius : DEFAULT_FACE_PROFILE_EDGE_RADIUS,
      axes: [{ id: "point", angle: 0, length: DEFAULT_FACE_PROFILE_EDGE_RADIUS, pointSides: [1] }],
      renderOrder: 31,
      guideVisible: false,
      bodyVisible: true,
    } satisfies Joint;
  });
}

export function createDefaultFaceFrontJoints(headZ: number): Joint[] {
  return DEFAULT_FACE_FRONT_POINTS.map((point) => {
    const z = headZ + point.z;
    const radius = "radius" in point ? point.radius : DEFAULT_FACE_PROFILE_EDGE_RADIUS;
    return {
      id: `face-front-${point.id}`,
      groupId: "head",
      parentJointId: "face-frame",
      x: point.x,
      y: point.y,
      z,
      baseZ: z,
      baseOffset: { x: point.x, y: point.y, z: point.z - DEFAULT_FACE_FRAME_FORWARD_OFFSET },
      localRotation: 0,
      isVirtual: true,
      radius,
      // Keep the fill anchor near the node centre even when the chin sphere is larger.
      axes: [{ id: "point", angle: 0, length: DEFAULT_FACE_PROFILE_EDGE_RADIUS, pointSides: [1] }],
      renderOrder: 31,
      guideVisible: false,
      bodyVisible: true,
    } satisfies Joint;
  });
}

function getFramePointJointId(pointPrefix: string, pointId: string): string {
  return pointPrefix === "face-profile" && pointId === "chin"
    ? "face-front-chin"
    : `${pointPrefix}-${pointId}`;
}

function createFrameFace(
  id: string,
  pointPrefix: string,
  points: readonly { id: string }[],
): Face[] {
  const fill: Face = {
    id,
    vertices: points.map((point) => ({
      jointId: getFramePointJointId(pointPrefix, point.id),
      axisId: "point",
      side: 1 as const,
    })),
    hiddenOutlineEdges: points.map((_, index) => index),
    rotationTarget: { type: "child", childJointId: "head" },
    groupId: "head",
    layerOrder: 32,
    orderOffset: 0,
  };
  const edges = points.slice(0, -1).map((point, index): Face => {
    const next = points[index + 1];
    return {
      id: `${id}-edge-${point.id}-${next.id}`,
      cameraFacingLimb: {
        startJointId: getFramePointJointId(pointPrefix, point.id),
        endJointId: getFramePointJointId(pointPrefix, next.id),
      },
      rotationTarget: { type: "child", childJointId: getFramePointJointId(pointPrefix, next.id) },
      groupId: "head",
      layerOrder: 32,
      vertices: [],
      orderOffset: 0,
    };
  });
  return [fill, ...edges];
}

export function createDefaultFaceFrameFaces(): Face[] {
  // Keep the nose-to-chin diagonal fixed in model space. The former four-point
  // polygon was non-planar, so its effective diagonal could change as the
  // camera rotated and make the lower-face silhouette appear to twist.
  const noseJawFaces: Face[] = [
    {
      id: "face-nose-jaw-left",
      vertices: [
        { jointId: "face-profile-nose-tip", axisId: "point", side: 1 },
        { jointId: "face-front-left-jaw", axisId: "point", side: 1 },
        { jointId: "face-front-chin", axisId: "point", side: 1 },
      ],
      hiddenOutlineEdges: [0, 1, 2],
      rotationTarget: { type: "child", childJointId: "head" },
      groupId: "head",
      layerOrder: 33,
      orderOffset: 0,
    },
    {
      id: "face-nose-jaw-right",
      vertices: [
        { jointId: "face-profile-nose-tip", axisId: "point", side: 1 },
        { jointId: "face-front-chin", axisId: "point", side: 1 },
        { jointId: "face-front-right-jaw", axisId: "point", side: 1 },
      ],
      hiddenOutlineEdges: [0, 1, 2],
      rotationTarget: { type: "child", childJointId: "head" },
      groupId: "head",
      layerOrder: 33,
      orderOffset: 0,
    },
  ];
  const noseHingeEdges: Face[] = ["left", "right"].map((side) => ({
    id: `face-nose-jaw-edge-nose-${side}-hinge`,
    cameraFacingLimb: {
      startJointId: "face-profile-nose-tip",
      endJointId: `face-front-${side}-hinge`,
    },
    rotationTarget: { type: "child", childJointId: `face-front-${side}-hinge` },
    groupId: "head",
    layerOrder: 34,
    vertices: [],
    orderOffset: 0,
  }));
  return [
    ...createFrameFace("face-profile", "face-profile", DEFAULT_FACE_PROFILE_POINTS),
    ...createFrameFace("face-front", "face-front", DEFAULT_FACE_FRONT_POINTS),
    ...noseJawFaces,
    ...noseHingeEdges,
  ];
}

/**
 * Build a render-only view of the original spherical head. The authored rig is
 * never changed: face-frame descendants and surfaces are removed from a clone,
 * while the skull sphere returns to the former radius and joint-centred offset.
 */
export function createLegacySphericalHeadRenderRig(rig: Rig): Rig {
  const frame = rig.joints.find((joint) => joint.id === "face-frame");
  const headShape = (rig.artShapes ?? []).find((shape) => shape.id === "head-base");
  if (!frame || headShape?.kind !== "sphere") return rig;

  const rendered = structuredClone(rig);
  const removedJointIds = new Set<string>([frame.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const joint of rendered.joints) {
      if (joint.parentJointId && removedJointIds.has(joint.parentJointId)
        && !removedJointIds.has(joint.id)) {
        removedJointIds.add(joint.id);
        changed = true;
      }
    }
  }

  rendered.joints = rendered.joints.filter((joint) => !removedJointIds.has(joint.id));
  rendered.faces = rendered.faces.filter((face) => {
    if (face.vertices.some((vertex) => removedJointIds.has(vertex.jointId))) return false;
    if (face.cameraFacingLimb && (removedJointIds.has(face.cameraFacingLimb.startJointId)
      || removedJointIds.has(face.cameraFacingLimb.endJointId))) return false;
    return face.rotationTarget.type !== "child"
      || !removedJointIds.has(face.rotationTarget.childJointId);
  });
  rendered.artShapes = (rendered.artShapes ?? []).filter((shape) => shape.id !== "head-upper"
    && (shape.id === "head-base" || !shape.vertices.some((vertex) => {
      const jointId = vertex.source === "axis-point" ? vertex.jointId
        : vertex.source === "joint-center" ? vertex.jointId
          : vertex.source === "root" ? vertex.rootJointId : null;
      return jointId !== null && removedJointIds.has(jointId);
    })));

  const renderedHead = rendered.artShapes.find((shape) => shape.id === "head-base")!;
  renderedHead.radius = LEGACY_HEAD_SPHERE_RADIUS;
  delete renderedHead.radiusX;
  delete renderedHead.radiusY;
  const center = renderedHead.vertices[0];
  if (center?.source === "joint-center") {
    center.offsetX = 0;
    center.offsetY = 0;
  }
  return rendered;
}

/** Upgrade only the untouched stock human head; authored head proportions remain unchanged. */
export function normalizeDefaultHeadSilhouette(rig: Rig): void {
  const head = rig.joints.find((joint) => joint.id === "head");
  const headShape = (rig.artShapes ?? []).find((shape) => shape.id === "head-base");
  const center = headShape?.vertices[0];
  const stockHead = head && headShape?.kind === "sphere" && headShape.vertices.length === 1
    && center?.source === "joint-center" && center.jointId === head.id
    && rig.faces.some((face) => face.id === "neck");
  if (!stockHead) return;

  const usesLegacySphere = headShape.radius === LEGACY_HEAD_SPHERE_RADIUS;
  const usesStockSphere = usesLegacySphere || headShape.radius === DEFAULT_HEAD_SPHERE_RADIUS;
  let frame = rig.joints.find((joint) => joint.id === "face-frame");
  const usesLegacyFrame = frame?.parentJointId === head.id
    && frame.radius === LEGACY_HEAD_SPHERE_RADIUS
    && Math.abs(frame.z - head.z - LEGACY_FACE_FRAME_FORWARD_OFFSET) < 1e-9;
  if (!frame && usesStockSphere) {
    frame = createDefaultFaceFrameJoint(head.z);
    rig.joints.push(frame);
  }
  if (!frame) return;

  if (usesLegacySphere) headShape.radius = DEFAULT_HEAD_SPHERE_RADIUS;
  if (usesLegacyFrame) {
    frame.radius = DEFAULT_FACE_FRAME_RADIUS;
    frame.z = head.z + DEFAULT_FACE_FRAME_FORWARD_OFFSET;
    frame.baseZ = frame.z;
    frame.baseOffset = { x: 0, y: DEFAULT_HEAD_VERTICAL_OFFSET, z: DEFAULT_FACE_FRAME_FORWARD_OFFSET };
  }
  if (frame.parentJointId === head.id && frame.y === 0
    && frame.radius === DEFAULT_FACE_FRAME_RADIUS) {
    frame.y = DEFAULT_HEAD_VERTICAL_OFFSET;
    frame.baseOffset = { x: 0, y: DEFAULT_HEAD_VERTICAL_OFFSET, z: DEFAULT_FACE_FRAME_FORWARD_OFFSET };
  }
  if (center?.source === "joint-center" && center.jointId === head.id
    && (center.offsetY ?? 0) === 0 && usesStockSphere) {
    center.offsetY = DEFAULT_HEAD_VERTICAL_OFFSET;
  }
  rig.artShapes ??= [];
  if (!rig.artShapes.some((shape) => shape.id === "head-upper")) {
    rig.artShapes.push(createDefaultUpperHeadSphere());
  }

  const splitFrontChinIds = new Set(["face-front-left-chin", "face-front-right-chin"]);
  const usesSplitFrontChin = rig.faces.some((face) => face.id === "face-front"
    && face.vertices.some((vertex) => splitFrontChinIds.has(vertex.jointId)));
  if (usesSplitFrontChin) {
    rig.joints = rig.joints.filter((joint) => !splitFrontChinIds.has(joint.id));
    rig.faces = rig.faces.filter((face) => face.id !== "face-front"
      && !face.id.startsWith("face-front-edge-"));
  }
  const usesSeparateProfileChin = rig.joints.some((joint) => joint.id === "face-profile-chin")
    || rig.faces.some((face) => face.id === "face-profile"
      && face.vertices.some((vertex) => vertex.jointId === "face-profile-chin"));
  if (usesSeparateProfileChin) {
    rig.joints = rig.joints.filter((joint) => joint.id !== "face-profile-chin");
    rig.faces = rig.faces.filter((face) => face.id !== "face-profile"
      && !face.id.startsWith("face-profile-edge-"));
  }

  const existingJointIds = new Set(rig.joints.map((joint) => joint.id));
  for (const joint of [...createDefaultFaceProfileJoints(head.z), ...createDefaultFaceFrontJoints(head.z)]) {
    const existing = rig.joints.find((candidate) => candidate.id === joint.id);
    if (!existingJointIds.has(joint.id)) {
      rig.joints.push(joint);
    } else if (existing?.parentJointId === "face-frame") {
      const legacyFrontAttach = (existing.id === "face-front-left-attach"
        || existing.id === "face-front-right-attach")
        && existing.x === joint.x
        && existing.y === joint.y
        && Math.abs(existing.z - head.z - LEGACY_FACE_FRONT_ATTACH_Z) < 1e-9;
      const legacyFrontJaw = (existing.id === "face-front-left-jaw"
        || existing.id === "face-front-right-jaw")
        && ((Math.abs(Math.abs(existing.x) - LEGACY_FACE_FRONT_JAW_X) < 1e-9
          && existing.y === LEGACY_FACE_FRONT_JAW_Y)
          || (Math.abs(Math.abs(existing.x) - INTERIM_FACE_FRONT_JAW_X) < 1e-9
            && (existing.y === INTERIM_FACE_FRONT_JAW_Y
              || existing.y === PRE_PROPORTION_FACE_FRONT_JAW_Y
              || existing.y === PROPORTION_FACE_FRONT_JAW_Y)))
        && (Math.abs(existing.z - head.z - LEGACY_FACE_FRONT_JAW_Z) < 1e-9
          || Math.abs(existing.z - head.z - DEFAULT_FACE_JAW_DEPTH) < 1e-9);
      const previousFrontAttach = (existing.id === "face-front-left-attach"
        || existing.id === "face-front-right-attach")
        && Math.abs(Math.abs(existing.x) - 48) < 1e-9 && existing.y === 20
        && Math.abs(existing.z - head.z) < 1e-9;
      const previousFrontHinge = (existing.id === "face-front-left-hinge"
        || existing.id === "face-front-right-hinge")
        && ((Math.abs(Math.abs(existing.x) - 43) < 1e-9 && existing.radius === 9)
          || (Math.abs(Math.abs(existing.x) - 42) < 1e-9 && existing.radius === 9)
          || (Math.abs(Math.abs(existing.x) - 37) < 1e-9 && existing.radius === 7))
        && existing.y === 34 && Math.abs(existing.z - head.z - 4) < 1e-9;
      const previousFrontJaw = (existing.id === "face-front-left-jaw"
        || existing.id === "face-front-right-jaw")
        && ((Math.abs(Math.abs(existing.x) - 29) < 1e-9 && existing.y === 46
          && existing.radius === DEFAULT_FACE_FRONT_CHIN_RADIUS)
          || (Math.abs(Math.abs(existing.x) - 25) < 1e-9 && existing.y === 47
            && existing.radius === DEFAULT_FACE_JAW_RADIUS))
        && Math.abs(existing.z - head.z - DEFAULT_FACE_JAW_DEPTH) < 1e-9;
      const legacyFrontChin = existing.id === "face-front-chin"
        && existing.x === 0
        && (existing.y === LEGACY_FACE_FRONT_CHIN_Y || existing.y === INTERIM_FACE_FRONT_CHIN_Y)
        && Math.abs(existing.z - head.z - DEFAULT_FACE_CHIN_CENTER.z) < 1e-9
        && existing.radius === DEFAULT_FACE_FRONT_CHIN_RADIUS;
      if (legacyFrontAttach || legacyFrontJaw || legacyFrontChin
        || previousFrontAttach || previousFrontHinge || previousFrontJaw) {
        existing.x = joint.x;
        existing.y = joint.y;
        existing.z = joint.z;
        existing.baseZ = joint.baseZ;
        existing.baseOffset = joint.baseOffset;
        existing.radius = joint.radius;
      }
      const stockFrontJaw = (existing.id === "face-front-left-jaw"
        || existing.id === "face-front-right-jaw")
        && existing.x === joint.x
        && existing.y === joint.y
        && Math.abs(existing.z - joint.z) < 1e-9;
      if (stockFrontJaw && existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS) {
        existing.radius = joint.radius;
        existing.bodyVisible = true;
      }
      const stockNose = existing.id === "face-profile-nose-tip"
        && existing.x === joint.x && existing.y === joint.y && Math.abs(existing.z - joint.z) < 1e-9;
      if (stockNose && existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS) {
        existing.radius = DEFAULT_FACE_NOSE_RADIUS;
        existing.bodyVisible = true;
      }
      const stockNoseBridge = existing.id === "face-profile-nose-bridge"
        && existing.x === joint.x && existing.y === joint.y && Math.abs(existing.z - joint.z) < 1e-9;
      if (stockNoseBridge && existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS) {
        existing.radius = DEFAULT_FACE_NOSE_BRIDGE_RADIUS;
        existing.bodyVisible = true;
      }
      const stockForehead = existing.id === "face-profile-forehead"
        && existing.x === joint.x && existing.y === joint.y && Math.abs(existing.z - joint.z) < 1e-9;
      if (stockForehead && existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS) {
        existing.radius = DEFAULT_FACE_FOREHEAD_RADIUS;
        existing.bodyVisible = true;
      }
      const previousStockForehead = existing.id === "face-profile-forehead"
        && existing.x === joint.x && existing.y === -43 && Math.abs(existing.z - joint.z) < 1e-9
        && existing.radius === 8;
      if (previousStockForehead) {
        existing.y = joint.y;
        existing.baseOffset = joint.baseOffset;
        existing.radius = DEFAULT_FACE_FOREHEAD_RADIUS;
      }
      const loweredStockForehead = existing.id === "face-profile-forehead"
        && existing.x === joint.x && existing.y === joint.y && Math.abs(existing.z - joint.z) < 1e-9
        && (existing.radius === 8 || existing.radius === 11);
      if (loweredStockForehead) existing.radius = DEFAULT_FACE_FOREHEAD_RADIUS;
      const previousRoundedForehead = existing.id === "face-profile-forehead"
        && existing.x === joint.x && existing.y === -38 && Math.abs(existing.z - joint.z) < 1e-9
        && existing.radius === 11;
      if (previousRoundedForehead) {
        existing.y = joint.y;
        existing.baseOffset = joint.baseOffset;
        existing.radius = DEFAULT_FACE_FOREHEAD_RADIUS;
      }
      const previousUpperAttach = existing.id === "face-profile-upper-attach"
        && existing.x === joint.x && existing.y === -51
        && Math.abs(existing.z - head.z - 7.5) < 1e-9
        && existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS;
      if (previousUpperAttach) {
        existing.y = joint.y;
        existing.z = joint.z;
        existing.baseZ = joint.baseZ;
        existing.baseOffset = joint.baseOffset;
      }
      const previousStockNose = existing.id === "face-profile-nose-tip"
        && existing.x === joint.x && existing.y === joint.y
        && Math.abs(existing.z - head.z - PREVIOUS_FACE_NOSE_DEPTH) < 1e-9
        && existing.radius === PREVIOUS_FACE_NOSE_RADIUS;
      if (previousStockNose) {
        existing.z = joint.z;
        existing.baseZ = joint.baseZ;
        existing.baseOffset = joint.baseOffset;
        existing.radius = DEFAULT_FACE_NOSE_RADIUS;
      }
      if (existing.radius <= .01) {
        existing.radius = DEFAULT_FACE_PROFILE_EDGE_RADIUS;
        existing.bodyVisible = true;
        const pointAxis = existing.axes.find((axis) => axis.id === "point");
        if (pointAxis && (pointAxis.length ?? existing.radius) <= .01) {
          pointAxis.length = DEFAULT_FACE_PROFILE_EDGE_RADIUS;
        }
      }
    }
  }
  const foreheadJoint = rig.joints.find((joint) => joint.id === "face-profile-forehead");
  if (foreheadJoint && foreheadJoint.parentJointId === "face-profile-upper-attach"
    && foreheadJoint.x === 0 && foreheadJoint.y === 20
    && Math.abs(foreheadJoint.z - head.z - 45.5) < 1e-9
    && foreheadJoint.radius === DEFAULT_FACE_FOREHEAD_RADIUS) {
    foreheadJoint.parentJointId = "face-frame";
    foreheadJoint.y = -32;
    foreheadJoint.baseOffset = { x: 0, y: -32, z: 45.5 - DEFAULT_FACE_FRAME_FORWARD_OFFSET };
  }
  rig.peerGroups = rig.peerGroups.filter((group) => group.id !== "face-crown-forehead-capsule");

  // The first frame prototype was a flat front plane. Replace it with one
  // sagittal profile so the side silhouette can be authored before width.
  rig.faces = rig.faces.filter((face) => face.id !== "face-left" && face.id !== "face-right"
    && face.id !== "face-nose-jaw"
    && face.id !== "face-forehead-skull-left" && face.id !== "face-forehead-skull-right");
  const existingFaceIds = new Set(rig.faces.map((face) => face.id));
  for (const face of createDefaultFaceFrameFaces()) {
    if (!existingFaceIds.has(face.id)) rig.faces.push(face);
  }
  const frontFace = rig.faces.find((face) => face.id === "face-front");
  const legacyFrontIds = [
    "face-front-left-attach", "face-front-left-jaw", "face-front-chin",
    "face-front-right-jaw", "face-front-right-attach",
  ];
  if (frontFace && frontFace.vertices.length === legacyFrontIds.length
    && frontFace.vertices.every((vertex, index) => vertex.jointId === legacyFrontIds[index])) {
    frontFace.vertices = DEFAULT_FACE_FRONT_POINTS.map((point) => ({
      jointId: getFramePointJointId("face-front", point.id), axisId: "point", side: 1 as const,
    }));
    frontFace.hiddenOutlineEdges = DEFAULT_FACE_FRONT_POINTS.map((_, index) => index);
  }
  for (const { faceId, prefix, points } of [
    { faceId: "face-profile", prefix: "face-profile-", points: DEFAULT_FACE_PROFILE_POINTS },
    { faceId: "face-front", prefix: "face-front-", points: DEFAULT_FACE_FRONT_POINTS },
  ]) {
    const face = rig.faces.find((candidate) => candidate.id === faceId);
    if (face && face.vertices.every((vertex, index) =>
      vertex.jointId === getFramePointJointId(prefix.slice(0, -1), points[index].id))) {
      face.hiddenOutlineEdges = points.map((_, index) => index);
    }
  }
}
