import type { Face, Joint, Rig } from "./types.ts";

export const DEFAULT_HEAD_SPHERE_RADIUS = 52;
export const DEFAULT_HEAD_VERTICAL_OFFSET = -8;
export const DEFAULT_FACE_FRAME_RADIUS = 52;
export const DEFAULT_FACE_FRAME_FORWARD_OFFSET = 58;
export const DEFAULT_FACE_PROFILE_EDGE_RADIUS = 1;
export const DEFAULT_FACE_FRONT_CHIN_RADIUS = 14;
export const DEFAULT_FACE_JAW_RADIUS = DEFAULT_FACE_FRONT_CHIN_RADIUS;
export const DEFAULT_FACE_CHIN_CENTER = { x: 0, y: 54, z: 40 } as const;
export const DEFAULT_FACE_JAW_DEPTH = 7.5;

export const DEFAULT_FACE_PROFILE_POINTS = [
  { id: "upper-attach", y: -51, z: 7.5 },
  { id: "forehead", y: -43, z: 45.5 },
  { id: "nose-bridge", y: 5.5, z: 54 },
  { id: "nose-tip", y: 15.5, z: 70 },
  { id: "chin", y: DEFAULT_FACE_CHIN_CENTER.y, z: DEFAULT_FACE_CHIN_CENTER.z },
  { id: "lower-attach", y: 49.5, z: DEFAULT_FACE_JAW_DEPTH },
] as const;

export const DEFAULT_FACE_FRONT_POINTS = [
  { id: "left-attach", x: -48, y: 20, z: 0 },
  { id: "left-jaw", x: -29, y: 46, z: DEFAULT_FACE_JAW_DEPTH, radius: DEFAULT_FACE_JAW_RADIUS },
  { id: "chin", ...DEFAULT_FACE_CHIN_CENTER, radius: DEFAULT_FACE_FRONT_CHIN_RADIUS },
  { id: "right-jaw", x: 29, y: 46, z: DEFAULT_FACE_JAW_DEPTH, radius: DEFAULT_FACE_JAW_RADIUS },
  { id: "right-attach", x: 48, y: 20, z: 0 },
] as const;

const LEGACY_HEAD_SPHERE_RADIUS = 60;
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
      radius: DEFAULT_FACE_PROFILE_EDGE_RADIUS,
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
  return [
    ...createFrameFace("face-profile", "face-profile", DEFAULT_FACE_PROFILE_POINTS),
    ...createFrameFace("face-front", "face-front", DEFAULT_FACE_FRONT_POINTS),
  ];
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
      const legacyFrontChin = existing.id === "face-front-chin"
        && existing.x === 0
        && (existing.y === LEGACY_FACE_FRONT_CHIN_Y || existing.y === INTERIM_FACE_FRONT_CHIN_Y)
        && Math.abs(existing.z - head.z - DEFAULT_FACE_CHIN_CENTER.z) < 1e-9
        && existing.radius === DEFAULT_FACE_FRONT_CHIN_RADIUS;
      if (legacyFrontAttach || legacyFrontJaw || legacyFrontChin) {
        existing.x = joint.x;
        existing.y = joint.y;
        existing.z = joint.z;
        existing.baseZ = joint.baseZ;
        existing.baseOffset = joint.baseOffset;
      }
      const stockFrontJaw = (existing.id === "face-front-left-jaw"
        || existing.id === "face-front-right-jaw")
        && existing.x === joint.x
        && existing.y === joint.y
        && Math.abs(existing.z - joint.z) < 1e-9;
      if (stockFrontJaw && existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS) {
        existing.radius = DEFAULT_FACE_JAW_RADIUS;
        existing.bodyVisible = true;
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

  // The first frame prototype was a flat front plane. Replace it with one
  // sagittal profile so the side silhouette can be authored before width.
  rig.faces = rig.faces.filter((face) => face.id !== "face-left" && face.id !== "face-right");
  const existingFaceIds = new Set(rig.faces.map((face) => face.id));
  for (const face of createDefaultFaceFrameFaces()) {
    if (!existingFaceIds.has(face.id)) rig.faces.push(face);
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
