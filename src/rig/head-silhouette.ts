import type { Face, Joint, Rig } from "./types.ts";

export const DEFAULT_HEAD_SPHERE_RADIUS = 52;
export const LEGACY_HEAD_SPHERE_RADIUS = 60;
export const DEFAULT_HEAD_VERTICAL_OFFSET = -8;
export const DEFAULT_FACE_FRAME_RADIUS = 52;
export const DEFAULT_FACE_FRAME_FORWARD_OFFSET = 58;
export const DEFAULT_FACE_PROFILE_EDGE_RADIUS = 1;
export const DEFAULT_FACE_NOSE_RADIUS = 6;
export const DEFAULT_FACE_NOSE_BRIDGE_RADIUS = 4;
export const DEFAULT_FACE_NASAL_ROOT_RADIUS = 4;
const LEGACY_FACE_FOREHEAD_RADIUS = 10;
/** Legacy authoring values retained only for document/test compatibility. */
export const DEFAULT_FACE_FOREHEAD_RADIUS = LEGACY_FACE_FOREHEAD_RADIUS;
export const DEFAULT_FACE_JAW_HINGE_RADIUS = 6;
export const DEFAULT_FACE_SKULL_JAW_ATTACH_RADIUS = 4;
export const DEFAULT_FACE_SKULL_JAW_ATTACH_WIDTH = 43;
export const DEFAULT_FACE_SKULL_JAW_ATTACH_HEIGHT = 20;
export const DEFAULT_FACE_SKULL_JAW_ATTACH_DEPTH = -1;
export const DEFAULT_FACE_SIDE_POINTS = [] as const;
export const HEAD_UPPER_SHELL_GROUP_ID = "head-upper-shell";
export const DEFAULT_FACE_FRONT_CHIN_RADIUS = 14;
export const DEFAULT_FACE_JAW_RADIUS = 11;
export const DEFAULT_FACE_CHEEKBONE_RADIUS = 9;
export const DEFAULT_FACE_CHEEKBONE_CENTER = { x: 24, y: 27, z: 28 } as const;
export const DEFAULT_FACE_CHIN_CENTER = { x: 0, y: 54, z: 40 } as const;
export const DEFAULT_FACE_JAW_DEPTH = 7.5;
export const HEAD_GROUP_ID = "head";
/** Lower-head primitives now share the ordinary head layer group. */
export const HEAD_LOWER_FRAME_GROUP_ID = HEAD_GROUP_ID;
const LEGACY_HEAD_LOWER_FRAME_GROUP_ID = "head-lower-frame";

export const DEFAULT_FACE_PROFILE_POINTS = [
  // The nasal-root node sits just inside the cranial surface. It anchors the
  // small nasal bridge and becomes the upper vertex of the lower-face patches.
  { id: "nasal-root", y: 8, z: 43, radius: DEFAULT_FACE_NASAL_ROOT_RADIUS },
  { id: "nose-tip", y: 35, z: 58, radius: DEFAULT_FACE_NOSE_RADIUS },
  { id: "chin", y: DEFAULT_FACE_CHIN_CENTER.y, z: DEFAULT_FACE_CHIN_CENTER.z },
] as const;

export const DEFAULT_FACE_FRONT_POINTS = [
  { id: "left-jaw", x: -26, y: 42, z: DEFAULT_FACE_JAW_DEPTH, radius: DEFAULT_FACE_JAW_RADIUS },
  { id: "chin", ...DEFAULT_FACE_CHIN_CENTER, radius: DEFAULT_FACE_FRONT_CHIN_RADIUS },
  { id: "right-jaw", x: 26, y: 42, z: DEFAULT_FACE_JAW_DEPTH, radius: DEFAULT_FACE_JAW_RADIUS },
] as const;

// Non-output landmarks widen only the frontal lower-face patches. They sit
// inside the cranial sphere, so they do not change the side silhouette.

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
    groupId: HEAD_LOWER_FRAME_GROUP_ID,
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
      groupId: HEAD_LOWER_FRAME_GROUP_ID,
      parentJointId: "face-frame",
      x: 0,
      y: point.y,
      z,
      baseZ: z,
      baseOffset: { x: 0, y: point.y, z: point.z - DEFAULT_FACE_FRAME_FORWARD_OFFSET },
      localRotation: 0,
      isVirtual: true,
      radius: "radius" in point ? point.radius : DEFAULT_FACE_PROFILE_EDGE_RADIUS,
      axes: [{ id: "point", angle: 0, length: DEFAULT_FACE_PROFILE_EDGE_RADIUS, pointSides: [-1, 1] }],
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
    const frameAngle = point.id === "left-jaw" ? 45 : point.id === "right-jaw" ? 135 : -90;
    return {
      id: `face-front-${point.id}`,
      groupId: HEAD_LOWER_FRAME_GROUP_ID,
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
      axes: [
        { id: "point", angle: 0, length: DEFAULT_FACE_PROFILE_EDGE_RADIUS, pointSides: [-1, 1] },
        // A face vertex is a point on the sphere aimed into the lower-frame
        // triangle. This is a standard joint axis, shared by the ordinary
        // Face renderer rather than a head-only rendering primitive.
        { id: "frame", angle: frameAngle, pointSides: [1] },
      ],
      renderOrder: 31,
      guideVisible: false,
      bodyVisible: true,
    } satisfies Joint;
  });
}

export function createDefaultFaceCheekJoints(headZ: number): Joint[] {
  return (["left", "right"] as const).map((side) => {
    const x = side === "left" ? -DEFAULT_FACE_CHEEKBONE_CENTER.x : DEFAULT_FACE_CHEEKBONE_CENTER.x;
    const z = headZ + DEFAULT_FACE_CHEEKBONE_CENTER.z;
    return {
      id: `face-front-${side}-cheek`,
      groupId: HEAD_LOWER_FRAME_GROUP_ID,
      parentJointId: "face-frame",
      x,
      y: DEFAULT_FACE_CHEEKBONE_CENTER.y,
      z,
      baseZ: z,
      baseOffset: {
        x,
        y: DEFAULT_FACE_CHEEKBONE_CENTER.y,
        z: DEFAULT_FACE_CHEEKBONE_CENTER.z - DEFAULT_FACE_FRAME_FORWARD_OFFSET,
      },
      localRotation: 0,
      isVirtual: true,
      radius: DEFAULT_FACE_CHEEKBONE_RADIUS,
      axes: [{ id: "point", angle: 0, length: DEFAULT_FACE_PROFILE_EDGE_RADIUS, pointSides: [-1, 1] }],
      renderOrder: 31,
      guideVisible: false,
      bodyVisible: true,
    } satisfies Joint;
  });
}

/**
 * The lower-face frame reaches the cranium through real joints and tubes.
 * These anchors remain inside the head sphere; normal occlusion exposes only
 * the section that leaves the skull toward the jaw.
 */
export function createDefaultFaceSkullJawAttachJoints(headZ: number): Joint[] {
  return (["left", "right"] as const).map((side) => {
    const x = side === "left" ? -DEFAULT_FACE_SKULL_JAW_ATTACH_WIDTH : DEFAULT_FACE_SKULL_JAW_ATTACH_WIDTH;
    const y = DEFAULT_FACE_SKULL_JAW_ATTACH_HEIGHT;
    const z = headZ + DEFAULT_FACE_SKULL_JAW_ATTACH_DEPTH;
    return {
      id: `face-front-${side}-skull-attach`,
      groupId: HEAD_LOWER_FRAME_GROUP_ID,
      parentJointId: "face-frame",
      x,
      y,
      z,
      baseZ: z,
      baseOffset: { x, y, z: DEFAULT_FACE_SKULL_JAW_ATTACH_DEPTH - DEFAULT_FACE_FRAME_FORWARD_OFFSET },
      localRotation: 0,
      isVirtual: true,
      radius: DEFAULT_FACE_SKULL_JAW_ATTACH_RADIUS,
      axes: [{ id: "point", angle: 0, length: DEFAULT_FACE_PROFILE_EDGE_RADIUS, pointSides: [-1, 1] }],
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

function createFrameTriangle(
  id: string,
  jointIds: [string, string, string],
  groupId: string,
  layerOrder: number,
  edgeFaceIds?: [string | undefined, string | undefined, string | undefined],
  tangentMode: "both" | "exterior" = "both",
): Face[] {
  const triangle: Face = {
    id,
    frameTriangle: {
      jointIds,
      ...(edgeFaceIds ? { edgeFaceIds } : {}),
      tangentMode,
      ...(tangentMode === "exterior" ? { interiorJointId: "head" } : {}),
    },
    rotationTarget: { type: "child", childJointId: "head" },
    groupId,
    layerOrder,
    vertices: [],
    orderOffset: 0,
  };
  return [triangle, ...jointIds.flatMap((startJointId, index) => {
    if (edgeFaceIds?.[index]) return [];
    const endJointId = jointIds[(index + 1) % jointIds.length];
    return {
      id: `${id}-edge-${index}`,
      cameraFacingLimb: { startJointId, endJointId },
      rotationTarget: { type: "child", childJointId: endJointId },
      groupId,
      layerOrder: layerOrder - 1,
      vertices: [],
      orderOffset: 0,
    } satisfies Face;
  })];
}

export function createDefaultFaceFrameFaces(): Face[] {
  return [
    ...createFrameTriangle("face-profile-fill",
      ["face-profile-nasal-root", "face-profile-nose-tip", "face-front-chin"],
      HEAD_LOWER_FRAME_GROUP_ID, 33),
    // The cheek spheres split each former nasal-root-to-jaw panel into two
    // tangent triangles. They are real frame nodes rather than an overlay.
    ...createFrameTriangle("face-profile-left-cheek-fill",
      ["face-profile-nasal-root", "face-front-chin", "face-front-left-cheek"],
      HEAD_LOWER_FRAME_GROUP_ID, 34,
      ["face-profile-fill-edge-2", undefined, undefined], "exterior"),
    ...createFrameTriangle("face-profile-left-jaw-fill",
      ["face-front-left-cheek", "face-front-chin", "face-front-left-jaw"],
      HEAD_LOWER_FRAME_GROUP_ID, 34,
      ["face-profile-left-cheek-fill-edge-1", "face-jaw-chin-fill-edge-2", undefined], "exterior"),
    ...createFrameTriangle("face-profile-right-cheek-fill",
      ["face-profile-nasal-root", "face-front-right-cheek", "face-front-chin"],
      HEAD_LOWER_FRAME_GROUP_ID, 34,
      [undefined, undefined, "face-profile-fill-edge-2"], "exterior"),
    ...createFrameTriangle("face-profile-right-jaw-fill",
      ["face-front-right-cheek", "face-front-right-jaw", "face-front-chin"],
      HEAD_LOWER_FRAME_GROUP_ID, 34,
      [undefined, "face-jaw-chin-fill-edge-1", "face-profile-right-cheek-fill-edge-1"], "exterior"),
    ...(["left", "right"] as const).map((side): Face => ({
      id: `face-front-${side}-skull-jaw`,
      cameraFacingLimb: {
        startJointId: `face-front-${side}-skull-attach`,
        endJointId: `face-front-${side}-jaw`,
      },
      rotationTarget: { type: "child", childJointId: `face-front-${side}-jaw` },
      groupId: HEAD_LOWER_FRAME_GROUP_ID,
      layerOrder: 32,
      vertices: [],
      orderOffset: 0,
    })),
    // The frontal silhouette keeps the skull-to-jaw tangent above. This
    // second branch carries the same cranial attachment into the cheek node
    // so intermediate views have a continuous frame without redefining the
    // attachment position from the cheek.
    ...(["left", "right"] as const).map((side): Face => ({
      id: `face-front-${side}-skull-cheek`,
      cameraFacingLimb: {
        startJointId: `face-front-${side}-skull-attach`,
        endJointId: `face-front-${side}-cheek`,
      },
      rotationTarget: { type: "child", childJointId: `face-front-${side}-cheek` },
      groupId: HEAD_LOWER_FRAME_GROUP_ID,
      layerOrder: 32,
      vertices: [],
      orderOffset: 0,
    })),
    ...createFrameTriangle("face-front-left-skull-cheek-fill",
      ["face-front-left-skull-attach", "face-front-left-cheek", "face-front-left-jaw"],
      HEAD_LOWER_FRAME_GROUP_ID, 34,
      ["face-front-left-skull-cheek", "face-profile-left-jaw-fill-edge-2", "face-front-left-skull-jaw"], "exterior"),
    ...createFrameTriangle("face-front-right-skull-cheek-fill",
      ["face-front-right-skull-attach", "face-front-right-cheek", "face-front-right-jaw"],
      HEAD_LOWER_FRAME_GROUP_ID, 34,
      ["face-front-right-skull-cheek", "face-profile-right-jaw-fill-edge-0", "face-front-right-skull-jaw"], "exterior"),
    ...createFrameTriangle("face-jaw-chin-fill",
      ["face-front-left-jaw", "face-front-right-jaw", "face-front-chin"],
      HEAD_LOWER_FRAME_GROUP_ID, 34, undefined, "exterior"),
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
    if (face.frameTriangle?.jointIds.some((jointId) => removedJointIds.has(jointId))) return false;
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
  const legacyHeadGroup = rig.groups.find((group) => group.id === LEGACY_HEAD_LOWER_FRAME_GROUP_ID);
  if (legacyHeadGroup || rig.joints.some((joint) => joint.groupId === LEGACY_HEAD_LOWER_FRAME_GROUP_ID)
    || rig.faces.some((face) => face.groupId === LEGACY_HEAD_LOWER_FRAME_GROUP_ID)
    || (rig.artShapes ?? []).some((shape) => shape.groupId === LEGACY_HEAD_LOWER_FRAME_GROUP_ID)) {
    if (!rig.groups.some((group) => group.id === HEAD_GROUP_ID)) {
      rig.groups.push({
        id: HEAD_GROUP_ID,
        name: "머리",
        visible: legacyHeadGroup?.visible ?? true,
        order: legacyHeadGroup?.order ?? 40,
      });
    }
    for (const joint of rig.joints) {
      if (joint.groupId === LEGACY_HEAD_LOWER_FRAME_GROUP_ID) joint.groupId = HEAD_GROUP_ID;
    }
    for (const face of rig.faces) {
      if (face.groupId === LEGACY_HEAD_LOWER_FRAME_GROUP_ID) face.groupId = HEAD_GROUP_ID;
    }
    for (const shape of rig.artShapes ?? []) {
      if (shape.groupId === LEGACY_HEAD_LOWER_FRAME_GROUP_ID) shape.groupId = HEAD_GROUP_ID;
    }
    rig.groups = rig.groups.filter((group) => group.id !== LEGACY_HEAD_LOWER_FRAME_GROUP_ID);
  }
  const head = rig.joints.find((joint) => joint.id === "head");
  const headShape = (rig.artShapes ?? []).find((shape) => shape.id === "head-base");
  const center = headShape?.vertices[0];
  const stockHead = head && headShape?.kind === "sphere" && headShape.vertices.length === 1
    && center?.source === "joint-center" && center.jointId === head.id
    && rig.faces.some((face) => face.id === "neck");
  if (!stockHead) return;

  if (!rig.groups.some((candidate) => candidate.id === HEAD_GROUP_ID)) {
    rig.groups.push({ id: HEAD_GROUP_ID, name: "머리", visible: true, order: 40 });
  }
  rig.groups = rig.groups.filter((group) => group.id !== "head-upper-shell");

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
  frame.groupId = HEAD_LOWER_FRAME_GROUP_ID;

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
  // The old forward skull overlay is temporary construction geometry.  A
  // single head sphere now owns the cranial silhouette.
  rig.artShapes = rig.artShapes.filter((shape) => shape.id !== "head-upper");

  const splitFrontChinIds = new Set(["face-front-left-chin", "face-front-right-chin"]);
  const usesSplitFrontChin = rig.joints.some((joint) => splitFrontChinIds.has(joint.id))
    || rig.faces.some((face) => face.id === "face-front"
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

  // `upper-jaw` was a misleading public id for the nasal-root landmark.
  // Preserve saved rigs while giving the current frame its anatomical name.
  const legacyNasalRoot = rig.joints.find((joint) => joint.id === "face-profile-upper-jaw");
  if (legacyNasalRoot && !rig.joints.some((joint) => joint.id === "face-profile-nasal-root")) {
    legacyNasalRoot.id = "face-profile-nasal-root";
  }

  // The initial orthogonal fills and nose-to-hinge lines are no longer part of
  // the shared frame: both become internal once the lateral triangular patches exist.
  rig.faces = rig.faces.filter((face) => face.id !== "face-profile" && face.id !== "face-front"
    && face.id !== "face-profile-fill"
    && face.id !== "face-profile-jaw-fill"
    && face.id !== "face-profile-upper-cheek-fill"
    && face.id !== "face-profile-right-upper-cheek-fill"
    && face.id !== "face-jaw-chin-fill"
    && !face.id.startsWith("face-nose-jaw")
    && !face.id.startsWith("face-nose-jaw-edge-nose-"));
  const retiredUpperJointIds = new Set([
    "face-profile-upper-attach", "face-profile-upper-jaw", "face-profile-forehead", "face-profile-nose-bridge",
    "face-profile-lower-attach",
    "face-front-left-attach", "face-front-right-attach",
    "face-front-left-hinge", "face-front-right-hinge",
    "face-front-left-skull-anchor", "face-front-right-skull-anchor",
  ]);
  rig.joints = rig.joints.filter((joint) => !retiredUpperJointIds.has(joint.id)
    && !joint.id.startsWith("face-side-"));
  rig.faces = rig.faces.filter((face) => !face.id.startsWith("face-side-")
    && !face.id.startsWith("face-left-") && !face.id.startsWith("face-right-")
    && !face.id.startsWith("face-upper-cheek-") && !face.id.startsWith("face-cheek-jaw-")
    && face.id !== "face-jaw-band" && face.id !== "face-jaw-line"
    && face.id !== "face-front-left-skull-jaw" && face.id !== "face-front-right-skull-jaw"
    && face.id !== "face-front-left-skull-cheek" && face.id !== "face-front-right-skull-cheek"
    && !face.id.startsWith("face-profile-edge-")
    && !face.id.startsWith("face-profile-fill-edge-")
    && !face.id.startsWith("face-profile-jaw-fill-edge-")
    && !face.id.startsWith("face-profile-right-")
    && !face.id.startsWith("face-front-edge-")
    && !face.id.startsWith("face-jaw-chin-fill-edge-"));

  const existingJointIds = new Set(rig.joints.map((joint) => joint.id));
  for (const joint of [
    ...createDefaultFaceProfileJoints(head.z),
    ...createDefaultFaceFrontJoints(head.z),
    ...createDefaultFaceCheekJoints(head.z),
    ...createDefaultFaceSkullJawAttachJoints(head.z),
  ]) {
    const existing = rig.joints.find((candidate) => candidate.id === joint.id);
    if (!existingJointIds.has(joint.id)) {
      rig.joints.push(joint);
    } else if (existing?.parentJointId === "face-frame") {
      existing.groupId = HEAD_LOWER_FRAME_GROUP_ID;
      const previousNasalRoot = existing.id === "face-profile-nasal-root"
        && existing.x === joint.x && existing.y === -18
        && Math.abs(existing.z - joint.z) < 1e-9
        && existing.radius === DEFAULT_FACE_NASAL_ROOT_RADIUS;
      if (previousNasalRoot) {
        existing.y = joint.y;
        existing.baseOffset = {
          x: joint.baseOffset?.x ?? joint.x,
          y: joint.baseOffset?.y ?? joint.y,
          z: joint.baseOffset?.z ?? joint.z - head.z,
        };
      }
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
      const misplacedTangentJaw = (existing.id === "face-front-left-jaw"
        || existing.id === "face-front-right-jaw")
        && Math.abs(Math.abs(existing.x) - 20) < 1e-9 && existing.y === 57.962963
        && Math.abs(existing.z - head.z - 14.467) < 1e-9
        && existing.radius === DEFAULT_FACE_JAW_RADIUS;
      const misplacedTangentChin = existing.id === "face-front-chin"
        && existing.x === 0 && existing.y === 54
        && Math.abs(existing.z - head.z) < 1e-9
        && existing.radius === DEFAULT_FACE_FRONT_CHIN_RADIUS;
      const previousSkullJawAttach = (existing.id === "face-front-left-skull-attach"
        || existing.id === "face-front-right-skull-attach")
        && Math.abs(Math.abs(existing.x) - 25) < 1e-9 && existing.y === 25
        && Math.abs(existing.z - head.z - 20) < 1e-9
        && existing.radius === 6;
      const transientSkullCheekAttach = (existing.id === "face-front-left-skull-attach"
        || existing.id === "face-front-right-skull-attach")
        && Math.abs(Math.abs(existing.x) - 32.33988455897661) < 1e-9
        && Math.abs(existing.y - 29.59629152040567) < 1e-9
        && Math.abs(existing.z - head.z - 19.549715981344335) < 1e-9
        && existing.radius === 4;
      const previousStockJaw = (existing.id === "face-front-left-jaw"
        || existing.id === "face-front-right-jaw")
        && Math.abs(Math.abs(existing.x) - 26) < 1e-9 && existing.y === 47
        && Math.abs(existing.z - head.z - DEFAULT_FACE_JAW_DEPTH) < 1e-9
        && existing.radius === DEFAULT_FACE_JAW_RADIUS;
      const previousStockCheek = (existing.id === "face-front-left-cheek"
        || existing.id === "face-front-right-cheek")
        && Math.abs(Math.abs(existing.x) - 24) < 1e-9 && existing.y === 27
        && (Math.abs(existing.z - head.z - 25) < 1e-9
          || Math.abs(existing.z - head.z - 32) < 1e-9)
        && existing.radius === DEFAULT_FACE_CHEEKBONE_RADIUS;
      const previousStockNasalRoot = existing.id === "face-profile-nasal-root"
        && existing.x === 0 && existing.y === 5
        && Math.abs(existing.z - head.z - 43) < 1e-9
        && existing.radius === DEFAULT_FACE_NASAL_ROOT_RADIUS;
      const previousStockNoseTip = existing.id === "face-profile-nose-tip"
        && existing.x === 0
        && ((existing.y === 15.5 && Math.abs(existing.z - head.z - 61) < 1e-9
          && existing.radius === DEFAULT_FACE_NOSE_RADIUS)
          || (existing.y === 30 && Math.abs(existing.z - head.z - 58) < 1e-9
            && (existing.radius === DEFAULT_FACE_NOSE_RADIUS || existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS)));
      const previousStockSkullAttach = (existing.id === "face-front-left-skull-attach"
        || existing.id === "face-front-right-skull-attach")
        && Math.abs(Math.abs(existing.x) - 40) < 1e-9 && existing.y === 25
        && Math.abs(existing.z - head.z) < 1e-9 && existing.radius === 4;
      if (legacyFrontAttach || legacyFrontJaw || legacyFrontChin
        || previousFrontAttach || previousFrontHinge || previousFrontJaw
        || misplacedTangentJaw || misplacedTangentChin || previousSkullJawAttach || transientSkullCheekAttach
        || previousStockJaw || previousStockCheek || previousStockNasalRoot || previousStockNoseTip
        || previousStockSkullAttach) {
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
      const stockNasalRoot = existing.id === "face-profile-nasal-root"
        && existing.x === joint.x && existing.y === joint.y && Math.abs(existing.z - joint.z) < 1e-9;
      if (stockNasalRoot && existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS) {
        existing.radius = DEFAULT_FACE_NASAL_ROOT_RADIUS;
        existing.bodyVisible = true;
      }
      const stockForehead = existing.id === "face-profile-forehead"
        && existing.x === joint.x && existing.y === joint.y && Math.abs(existing.z - joint.z) < 1e-9;
      if (stockForehead && existing.radius === DEFAULT_FACE_PROFILE_EDGE_RADIUS) {
        existing.radius = LEGACY_FACE_FOREHEAD_RADIUS;
        existing.bodyVisible = true;
      }
      const protrudingStockForehead = existing.id === "face-profile-forehead"
        && existing.x === 0 && existing.y === -32
        && Math.abs(existing.z - head.z - 45.5) < 1e-9
        && existing.radius === 14;
      if (protrudingStockForehead) {
        existing.y = joint.y;
        existing.z = joint.z;
        existing.baseZ = joint.baseZ;
        existing.baseOffset = joint.baseOffset;
        existing.radius = joint.radius;
      }
      const previousStockForehead = existing.id === "face-profile-forehead"
        && existing.x === joint.x && existing.y === -43 && Math.abs(existing.z - joint.z) < 1e-9
        && existing.radius === 8;
      if (previousStockForehead) {
        existing.y = joint.y;
        existing.baseOffset = joint.baseOffset;
        existing.radius = LEGACY_FACE_FOREHEAD_RADIUS;
      }
      const loweredStockForehead = existing.id === "face-profile-forehead"
        && existing.x === joint.x && existing.y === joint.y && Math.abs(existing.z - joint.z) < 1e-9
        && (existing.radius === 8 || existing.radius === 11);
      if (loweredStockForehead) existing.radius = LEGACY_FACE_FOREHEAD_RADIUS;
      const previousRoundedForehead = existing.id === "face-profile-forehead"
        && existing.x === joint.x && existing.y === -38 && Math.abs(existing.z - joint.z) < 1e-9
        && existing.radius === 11;
      if (previousRoundedForehead) {
        existing.y = joint.y;
        existing.baseOffset = joint.baseOffset;
        existing.radius = LEGACY_FACE_FOREHEAD_RADIUS;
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
        && existing.x === joint.x && (existing.y === 30 || existing.y === joint.y)
        && Math.abs(existing.z - head.z - PREVIOUS_FACE_NOSE_DEPTH) < 1e-9
        && existing.radius === PREVIOUS_FACE_NOSE_RADIUS;
      if (previousStockNose) {
        existing.y = joint.y;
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
      const pointAxis = existing.axes.find((axis) => axis.id === "point");
      if (pointAxis && !pointAxis.pointSides.includes(-1)) {
        pointAxis.pointSides = [-1, ...pointAxis.pointSides];
      }
      for (const requiredAxis of joint.axes) {
        if (!existing.axes.some((axis) => axis.id === requiredAxis.id)) {
          existing.axes.push(structuredClone(requiredAxis));
        }
      }
    }
  }
  const foreheadJoint = rig.joints.find((joint) => joint.id === "face-profile-forehead");
  if (foreheadJoint && foreheadJoint.parentJointId === "face-profile-upper-attach"
    && foreheadJoint.x === 0 && foreheadJoint.y === 20
    && Math.abs(foreheadJoint.z - head.z - 45.5) < 1e-9
    && foreheadJoint.radius === LEGACY_FACE_FOREHEAD_RADIUS) {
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
    const existing = rig.faces.find((candidate) => candidate.id === face.id);
    if (!existingFaceIds.has(face.id)) {
      rig.faces.push(face);
    } else if (existing) {
      if (face.frameTriangle) {
        existing.frameTriangle ??= structuredClone(face.frameTriangle);
        existing.frameTriangle.tangentMode = face.frameTriangle.tangentMode;
        existing.frameTriangle.interiorJointId = face.frameTriangle.interiorJointId;
      }
      if ((face.id === "face-nose-jaw-left" || face.id === "face-nose-jaw-right")
        && existing.vertices.length === 3 && existing.vertices.every((vertex) => vertex.side === 1)) {
        existing.vertices = face.vertices;
        existing.hiddenOutlineEdges = face.hiddenOutlineEdges;
        existing.groupId = HEAD_LOWER_FRAME_GROUP_ID;
      }
    }
  }
  for (const face of rig.faces) {
    if (face.id === "face-profile-fill" || face.id === "face-profile-jaw-fill" || face.id === "face-profile-upper-cheek-fill" || face.id === "face-jaw-line" || face.id === "face-jaw-chin-fill" || face.id.startsWith("face-profile-edge-") || face.id.startsWith("face-profile-fill-edge-") || face.id.startsWith("face-profile-jaw-fill-edge-") || face.id.startsWith("face-profile-right-") || face.id.startsWith("face-front-edge-")
      || face.id.startsWith("face-side-edge-") || face.id.startsWith("face-side-shell-")
      || face.id === "face-left-forehead" || face.id === "face-right-forehead"
      || face.id === "face-left-cheek" || face.id === "face-right-cheek"
      || face.id === "face-left-lower-cheek" || face.id === "face-right-lower-cheek"
      || face.id === "face-left-lower-jaw" || face.id === "face-right-lower-jaw"
      || face.id.startsWith("face-nose-jaw-") || face.id.startsWith("face-profile-left-cheek-")
      || face.id.startsWith("face-profile-left-jaw-") || face.id.startsWith("face-front-left-skull-jaw")
      || face.id.startsWith("face-front-right-skull-jaw") || face.id.startsWith("face-front-left-skull-cheek")
      || face.id.startsWith("face-front-right-skull-cheek")) {
      face.groupId = HEAD_LOWER_FRAME_GROUP_ID;
    }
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
