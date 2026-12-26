import {
  DEFAULT_RIG_LIMITS,
  type AxisPointSide,
  type AxisExpansionRule,
  type ArtCompositeMode,
  type ArtShape,
  type ArtShapeVertex,
  type ElementLayerId,
  normalizeBodyViewProfiles,
  type Rig,
  type RigLimits,
} from "./types.ts";
import {
  createDefaultFaceCheekJoints,
  createDefaultFaceFrontJoints,
  createDefaultFaceProfileJoints,
  createDefaultFaceSkullJawAttachJoints,
  DEFAULT_HEAD_SPHERE_RADIUS,
  DEFAULT_HEAD_VERTICAL_OFFSET,
  normalizeDefaultHeadSilhouette,
} from "./head-silhouette.ts";

function isValidAxisExpansionRule(rule: AxisExpansionRule | undefined): boolean {
  return Boolean(rule && (rule.mode === "centered" || rule.mode === "directional")
    && (rule.fixedSide === undefined || rule.fixedSide === -1 || rule.fixedSide === 1));
}

function normalizeAxisExpansionRules(rig: Rig): void {
  for (const group of rig.peerGroups) group.axisExpansionRule ??= { mode: "centered" };
  for (const joint of rig.joints) {
    joint.capsuleAxisExpansionRules ??= {};
    for (const axis of joint.capsuleFlatAxes ?? []) {
      joint.capsuleAxisExpansionRules[axis] ??= joint.capsuleFlatAlignment
        ? { mode: "directional", fixedSide: -1 }
        : { mode: "centered" };
    }
  }
  for (const face of rig.faces) {
    const expansion = face.torsoExpansion;
    if (!expansion) continue;
    if (expansion.widthAxis?.mode === "directional") expansion.widthAxis.fixedSide ??= -1;
    if (expansion.lengthAxis?.mode === "directional") expansion.lengthAxis.fixedSide ??= -1;
  }
}

export type AxisExpansionTarget =
  | { kind: "peer-axis"; peerGroupId: string }
  | { kind: "joint-axis"; jointId: string; axisId: string }
  | { kind: "joint-capsule-axis"; jointId: string; axis: "x" | "y" | "z" }
  | { kind: "face-axis"; faceId: string; axis: "widthAxis" | "lengthAxis" };
import {
  getAxisPoint,
  getArtShapeVertexPoint,
  getCameraFacingLimbSurface,
  getCameraBasis,
  getCameraZ,
  getCircleTangentPoints,
  getJointWorldTransform,
  getJointParentWorldTransform,
  getPeerGroupCentroid,
  getPeerGroupPivot,
  getProjectionScale,
  normalizeAngle,
  rotateVectorAroundAxis,
} from "./geometry.ts";

const VALID_SIDES = new Set<AxisPointSide>([-1, 1]);

/**
 * Migrates documents written before z became a required coordinate.
 * Only an omitted legacy value is repaired; malformed values remain for
 * validateRig to report.
 */
export function normalizeRigZCoordinates(rig: Rig): void {
  for (const joint of rig.joints) {
    const legacyJoint = joint as unknown as { z?: number; depth?: number };
    if (legacyJoint.z === undefined) legacyJoint.z = legacyJoint.depth ?? 0;
    delete legacyJoint.depth;
  }
}

/**
 * Gives the stock neck its own rendered endpoint sphere. Older documents used
 * the hidden chest control as the tube endpoint, which accidentally made the
 * neck part of the shoulder-band topology and bypassed normal surface depth.
 */
export function normalizeNeckBaseSphere(rig: Rig): void {
  const chest = rig.joints.find((joint) => joint.id === "chest");
  const head = rig.joints.find((joint) => joint.id === "head");
  const neck = rig.faces.find((face) => face.id === "neck");
  if (!chest || !head || !neck) return;

  // Undo the short-lived stock migration that reused the chest control as a
  // shoulder-band centre. That relation made the neck and torso one exempt
  // topology, so their actual overlap could not be resolved by depth masks.
  const shoulderGroup = rig.peerGroups.find((group) => group.id === "shoulder-band");
  const canonicalShoulders = shoulderGroup?.jointIds.length === 2
    && shoulderGroup.jointIds.includes("left-shoulder")
    && shoulderGroup.jointIds.includes("right-shoulder");
  if (canonicalShoulders && shoulderGroup?.centerJointId === chest.id) {
    delete shoulderGroup.centerJointId;
    delete chest.isVirtual;
  }

  let neckBase = rig.joints.find((joint) => joint.id === "neck-base");
  if (!neckBase) {
    neckBase = {
      id: "neck-base",
      groupId: "torso",
      parentJointId: chest.id,
      x: 0,
      y: 0,
      z: 0,
      localRotation: 0,
      radius: chest.radius,
      axes: [],
      renderOrder: 20,
      guideVisible: false,
      bodyVisible: true,
    };
    rig.joints.push(neckBase);
  }
  neck.cameraFacingLimb = { startJointId: neckBase.id, endJointId: head.id };
}

/**
 * Upgrades the stock limb faces in documents saved before their rendered
 * boundary became camera-facing. It deliberately recognizes only the stock
 * neck and limb ids, leaving custom faces and their authored axis endpoints
 * untouched.
 */
export function normalizeCameraFacingLimbFaces(rig: Rig): void {
  const endpoints: Record<string, readonly [string, string]> = {
    neck: ["neck-base", "head"],
    "left-upper-arm": ["left-shoulder", "left-elbow"],
    "left-lower-arm": ["left-elbow", "left-wrist"],
    "right-upper-arm": ["right-shoulder", "right-elbow"],
    "right-lower-arm": ["right-elbow", "right-wrist"],
    "left-upper-leg": ["left-hip", "left-knee"],
    "left-lower-leg": ["left-knee", "left-ankle"],
    "right-upper-leg": ["right-hip", "right-knee"],
    "right-lower-leg": ["right-knee", "right-ankle"],
  };
  const jointIds = new Set(rig.joints.map((joint) => joint.id));
  for (const face of rig.faces) {
    if (face.cameraFacingLimb) continue;
    const pair = endpoints[face.id];
    if (pair && pair.every((jointId) => jointIds.has(jointId))) {
      face.cameraFacingLimb = { startJointId: pair[0], endJointId: pair[1] };
    }
  }
}

/** Upgrades the stock shoulder pair to the derived virtual-capsule surface. */
export function normalizePeerGroupCapsules(rig: Rig): void {
  const shoulderGroup = rig.peerGroups.find((group) => group.id === "shoulder-band");
  if (shoulderGroup?.jointIds.includes("left-shoulder")
    && shoulderGroup.jointIds.includes("right-shoulder")
    && shoulderGroup.virtualCapsule === undefined) {
    shoulderGroup.virtualCapsule = true;
  }
  if (shoulderGroup?.virtualCapsule) shoulderGroup.virtualCapsuleDisplay ??= "capsule";
  if (shoulderGroup?.virtualCapsule) shoulderGroup.interactionMode ??= "capsule";
  if (shoulderGroup?.virtualCapsule) shoulderGroup.tubeVisible ??= true;
  if (shoulderGroup?.virtualCapsule) shoulderGroup.memberJointsSelectable ??= true;
  const hipGroup = rig.peerGroups.find((group) => group.id === "hip-band");
  const canonicalHips = hipGroup?.jointIds.length === 2
    && hipGroup.jointIds.includes("left-hip") && hipGroup.jointIds.includes("right-hip");
  if (!canonicalHips || !hipGroup) return;
  hipGroup.virtualCapsule ??= true;
  if (hipGroup.virtualCapsule) hipGroup.virtualCapsuleDisplay ??= "capsule";
  if (hipGroup.virtualCapsule) hipGroup.interactionMode ??= "capsule";
  if (hipGroup.virtualCapsule) hipGroup.tubeVisible ??= true;
  if (hipGroup.virtualCapsule) hipGroup.memberJointsSelectable ??= true;
  if (!hipGroup.virtualCapsule) return;

  // The capsule and its procedural waist bridge supersede the old tangent
  // construction. Keep only the upper-leg section used by the thigh connection.
  for (const jointId of hipGroup.jointIds) {
    const hip = rig.joints.find((joint) => joint.id === jointId);
    if (!hip) continue;
    hip.axes = hip.axes.filter((axis) => axis.id !== "pelvis-horizontal" && axis.id !== "pelvis-vertical");
    if (hip.axisReferenceJointId === "waist") delete hip.axisReferenceJointId;
  }
  const waist = rig.joints.find((joint) => joint.id === "waist");
  if (waist) waist.axes = waist.axes.filter((axis) => axis.id !== "pelvis");
  const legacyPelvisFaces = new Set(["pelvis", "left-pelvis-triangle", "right-pelvis-triangle"]);
  rig.faces = rig.faces.filter((face) => !legacyPelvisFaces.has(face.id));
  if (!rig.faces.some((face) => face.id === "waist-hip")) {
    rig.faces.push({
      id: "waist-hip", proceduralSurface: "waist-hip",
      proceduralConnection: {
        start: { type: "joint", jointId: "waist" },
        end: { type: "peer-group", peerGroupId: hipGroup.id },
      },
      rotationTarget: { type: "peer", peerGroupId: hipGroup.id, referenceJointId: "left-hip" },
      groupId: "torso", layerOrder: 19, vertices: [], orderOffset: 0,
    });
  }
}

/** Adds section references to stock procedural connections saved before they were data-driven. */
export function normalizeProceduralConnections(rig: Rig): void {
  const jointIds = new Set(rig.joints.map((joint) => joint.id));
  const peerGroupIds = new Set(rig.peerGroups.map((group) => group.id));
  for (const face of rig.faces) {
    if (!face.proceduralConnection && face.proceduralSurface === "torso"
      && jointIds.has("waist") && peerGroupIds.has("shoulder-band")) {
      face.proceduralConnection = {
        start: { type: "peer-group", peerGroupId: "shoulder-band" },
        end: { type: "joint", jointId: "waist" },
      };
    } else if (!face.proceduralConnection && face.proceduralSurface === "waist-hip"
      && jointIds.has("waist") && peerGroupIds.has("hip-band")) {
      face.proceduralConnection = {
        start: { type: "joint", jointId: "waist" },
        end: { type: "peer-group", peerGroupId: "hip-band" },
      };
    }
    if (face.proceduralSurface === "torso") {
      const connection = face.proceduralConnection;
      const startPeerGroupId = connection?.start.type === "peer-group" ? connection.start.peerGroupId : null;
      const endJointId = connection?.end.type === "joint" ? connection.end.jointId : null;
      const startGroup = startPeerGroupId
        ? rig.peerGroups.find((group) => group.id === startPeerGroupId)
        : null;
      const endJoint = endJointId
        ? rig.joints.find((joint) => joint.id === endJointId)
        : null;
      const startJoints = startGroup?.jointIds
        .map((jointId) => rig.joints.find((joint) => joint.id === jointId))
        .filter((joint): joint is Rig["joints"][number] => Boolean(joint)) ?? [];
      const startCenter = startJoints.length ? startJoints.reduce((sum, joint) => {
        const world = getJointWorldTransform(rig, joint.id);
        return { x: sum.x + world.x, y: sum.y + world.y, z: sum.z + joint.z };
      }, { x: 0, y: 0, z: 0 }) : { x: 0, y: 0, z: 0 };
      if (startJoints.length) {
        startCenter.x /= startJoints.length;
        startCenter.y /= startJoints.length;
        startCenter.z /= startJoints.length;
      }
      const endWorld = endJoint ? getJointWorldTransform(rig, endJoint.id) : null;
      const connectionLength = endJoint && endWorld
        ? Math.hypot(endWorld.x - startCenter.x, endWorld.y - startCenter.y, endJoint.z - startCenter.z)
        : 96;
      if (!face.torsoExpansion) {
        face.torsoExpansion = { length: connectionLength / 2, forwardAngle: 7 };
      }
      const shoulderDistance = startJoints.length === 2 ? (() => {
        const first = getJointWorldTransform(rig, startJoints[0].id);
        const second = getJointWorldTransform(rig, startJoints[1].id);
        return Math.hypot(second.x - first.x, second.y - first.y, startJoints[1].z - startJoints[0].z);
      })() : 120;
      face.torsoExpansion.widthAxis ??= {
        mode: "centered",
        negativeDistance: shoulderDistance / 2,
        positiveDistance: shoulderDistance / 2,
      };
      face.torsoExpansion.lengthAxis ??= {
        mode: "directional",
        negativeDistance: 0,
        positiveDistance: face.torsoExpansion.length,
      };
      face.torsoExpansion.length = face.torsoExpansion.lengthAxis.negativeDistance
        + face.torsoExpansion.lengthAxis.positiveDistance;
    }
  }
}

/**
 * Stock connection surfaces are procedural, so each joint keeps only the axis
 * that controls its own child connection. Shape vertices bound to a removed
 * legacy axis are rebased to the model root before the axis is discarded.
 */
export function normalizeConnectionControlAxes(rig: Rig): void {
  const allowedAxes: Record<string, readonly string[]> = {
    waist: ["upper-torso"], chest: ["neck"], head: [],
    "left-shoulder": ["upper-arm"], "right-shoulder": ["upper-arm"],
    "left-elbow": ["lower-arm"], "right-elbow": ["lower-arm"],
    "left-wrist": [], "right-wrist": [],
    "left-hip": ["upper-leg"], "right-hip": ["upper-leg"],
    "left-knee": ["lower-leg"], "right-knee": ["lower-leg"],
    "left-ankle": [], "right-ankle": [],
  };
  if (!Object.keys(allowedAxes).every((jointId) => rig.joints.some((joint) => joint.id === jointId))) return;

  const root = rig.joints.find((joint) => joint.id === "scene-root") ?? rig.joints.find((joint) => !joint.parentJointId);
  const rootWorld = root ? getJointWorldTransform(rig, root.id) : { x: 0, y: 0, rotation: 0 };
  const radians = rootWorld.rotation * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  for (const shape of rig.artShapes ?? []) {
    shape.vertices = shape.vertices.map((vertex) => {
      if (vertex.source !== "axis-point") return vertex;
      const allowed = allowedAxes[vertex.jointId];
      if (!allowed || allowed.includes(vertex.axisId) || vertex.axisId.startsWith("art-axis-")) return vertex;
      const point = getArtShapeVertexPoint(rig, vertex);
      const dx = point.x - rootWorld.x;
      const dy = point.y - rootWorld.y;
      return {
        id: vertex.id, source: "root" as const, rootJointId: root?.id ?? "scene-root",
        x: cosine * dx + sine * dy,
        y: -sine * dx + cosine * dy,
      };
    });
  }
  for (const [jointId, allowed] of Object.entries(allowedAxes)) {
    const joint = rig.joints.find((candidate) => candidate.id === jointId)!;
    joint.axes = joint.axes.filter((axis) => allowed.includes(axis.id) || axis.id.startsWith("art-axis-"));
    for (const axis of joint.axes) {
      if (allowed.includes(axis.id)) axis.alignment = "child-perpendicular";
    }
  }

  const proceduralFaceIds = new Set([
    "neck", "shoulder-band", "torso", "waist-hip",
    "left-upper-arm", "left-lower-arm", "right-upper-arm", "right-lower-arm",
    "left-upper-leg", "left-lower-leg", "right-upper-leg", "right-lower-leg",
  ]);
  for (const face of rig.faces) {
    if (!proceduralFaceIds.has(face.id)) continue;
    face.vertices = [];
    if (face.id === "shoulder-band") face.proceduralSurface = "peer-capsule";
    if (face.id === "torso") face.proceduralSurface = "torso";
    if (face.id === "waist-hip") face.proceduralSurface = "waist-hip";
  }
}

/** Adds the stock capsule profiles to documents created before profiles existed. */
export function normalizeSurfaceProfiles(rig: Rig): void {
  const profiles = rig.surfaceProfiles ??= [];
  for (const profile of profiles) if (profile.id === "waist-flat") profile.id = "rounded-rect";
  for (const joint of rig.joints) if (joint.surfaceProfileId === "waist-flat") joint.surfaceProfileId = "rounded-rect";
  if (!profiles.some((profile) => profile.id === "rounded-rect")) {
    profiles.push({ id: "rounded-rect", depthScale: 1, outline: [
      { x: -1, y: -.55 }, { x: .55, y: -1 }, { x: 1, y: -.55 }, { x: 1, y: .55 },
      { x: .55, y: 1 }, { x: -.55, y: 1 }, { x: -1, y: .55 },
    ] });
  }
  const waist = rig.joints.find((joint) => joint.id === "waist");
  if (waist) {
    waist.surfaceProfileId ??= "rounded-rect";
    if (!waist.surfaceScale) {
      const limbRadius = rig.joints.find((joint) => joint.id === "left-shoulder")?.radius ?? waist.radius;
      waist.surfaceScale = { x: 1, y: 1, z: limbRadius / waist.radius };
    }
    waist.capsuleFlatAxes ??= ["x"];
    waist.capsuleFlatLengths ??= { x: waist.radius };
    waist.capsuleFlatLengths.x ??= waist.radius;
    // Older documents stored the front half-width in radius and reduced only Z
    // for the side view. Rebase that depth to the actual capsule radius while
    // retaining the intended front width through the flat X span.
    if (Math.abs(waist.surfaceScale.z - 1) > 1e-9) {
      const frontHalfWidth = waist.radius * waist.surfaceScale.x;
      const sideRadius = waist.radius * waist.surfaceScale.z;
      waist.radius = sideRadius;
      waist.surfaceScale = { x: 1, y: 1, z: 1 };
      waist.capsuleFlatLengths.x = Math.max(0, (frontHalfWidth - sideRadius) * 2);
    }
  }

  const shoulderGroup = rig.peerGroups.find((group) => group.id === "shoulder-band"
    && group.jointIds.length === 2
    && group.jointIds.includes("left-shoulder") && group.jointIds.includes("right-shoulder"));
  if (shoulderGroup) {
    const shoulderChildren: Record<string, string> = {
      "left-shoulder": "left-elbow", "right-shoulder": "right-elbow",
    };
    const childSnapshots = shoulderGroup.jointIds.flatMap((jointId) => {
      const joint = rig.joints.find((candidate) => candidate.id === shoulderChildren[jointId]
        && candidate.parentJointId === jointId && !candidate.parentAnchor);
      return joint ? [{ joint, world: getJointWorldTransform(rig, joint.id) }] : [];
    });
    for (const jointId of shoulderGroup.jointIds) {
      const shoulder = rig.joints.find((joint) => joint.id === jointId);
      if (!shoulder) continue;
      shoulder.surfaceProfileId ??= "rounded-rect";
      shoulder.surfaceScale ??= { x: 1, y: 1, z: 1 };
      shoulder.capsuleFlatAxes ??= ["x"];
      shoulder.capsuleFlatLengths ??= {};
      shoulder.capsuleFlatLengths.x ??= shoulder.radius;
      shoulder.capsuleFlatAlignment = "peer-outward";
    }
    for (const { joint, world } of childSnapshots) {
      joint.parentAnchor = { type: "capsule-end", role: "outer" };
      const parent = getJointParentWorldTransform(rig, joint.id);
      if (!parent) continue;
      const radians = -parent.rotation * Math.PI / 180;
      const dx = world.x - parent.x;
      const dy = world.y - parent.y;
      joint.x = Math.cos(radians) * dx - Math.sin(radians) * dy;
      joint.y = Math.sin(radians) * dx + Math.cos(radians) * dy;
      const percent = joint.distancePercent && joint.distancePercent > 1e-9 ? joint.distancePercent : 100;
      joint.baseDistance = Math.hypot(joint.x, joint.y) / (percent / 100);
    }
  }
}

/** Migrates the stock 2D head circle to the joint-bound 3D sphere primitive. */
export function normalizeArtShapeSpheres(rig: Rig): void {
  const head = (rig.artShapes ?? []).find((shape) => shape.id === "head-base");
  if (head?.kind !== "circle" || head.vertices.length !== 1) return;
  const center = head.vertices[0];
  if (center.source !== "joint-center" || center.jointId !== "head") return;
  head.kind = "sphere";
  const legacyRadius = Math.max(head.radiusX ?? 0, head.radiusY ?? 0) || 60;
  head.radius = legacyRadius === 60 ? DEFAULT_HEAD_SPHERE_RADIUS : legacyRadius;
  delete head.radiusX;
  delete head.radiusY;
}

/** Upgrade legacy preset breast spheres into one tube-disabled derived capsule. */
export function normalizeAvatarPresetBreastAttachments(rig: Rig): void {
  const shoulderBand = rig.peerGroups.find((group) => group.id === "shoulder-band");
  const chestBand = shoulderBand?.derivedCapsules?.find((section) => section.id === "chest-band");
  // First-generation capsule breasts were stored in the shoulder frame.
  // Preserve their world position while making their real parent explicit.
  const existingBreastBand = shoulderBand?.derivedCapsules?.find((section) => section.id === "breast-band");
  if (existingBreastBand && chestBand && !existingBreastBand.parentSectionId) {
    existingBreastBand.parentSectionId = chestBand.id;
    existingBreastBand.offset = {
      x: existingBreastBand.offset.x - chestBand.offset.x,
      y: existingBreastBand.offset.y - chestBand.offset.y,
      z: existingBreastBand.offset.z - chestBand.offset.z,
    };
  }
  const legacy = (rig.artShapes ?? []).filter((shape) => shape.id === "avatar-preset-breast-left" || shape.id === "avatar-preset-breast-right");
  if (!legacy.length) return;
  if (shoulderBand && chestBand && !shoulderBand.derivedCapsules?.some((section) => section.id === "breast-band")) {
    const radius = legacy.reduce((sum, shape) => sum + (shape.radius ?? 1), 0) / legacy.length;
    const verticalOffset = legacy.reduce((sum, shape) => {
      const vertex = shape.vertices[0];
      return sum + (vertex?.source === "joint-center" ? vertex.offsetY : 0);
    }, 0) / legacy.length;
    const depthOffset = legacy.reduce((sum, shape) => sum + (shape.depthOffset ?? 0), 0) / legacy.length;
    shoulderBand.derivedCapsules ??= [];
    shoulderBand.derivedCapsules.push({
      id: "breast-band",
      parentSectionId: "chest-band",
      offset: { x: 0, y: verticalOffset, z: depthOffset },
      negativeDistance: chestBand.negativeDistance,
      positiveDistance: chestBand.positiveDistance,
      radius,
      tubeVisible: false,
    });
  }
  rig.artShapes = (rig.artShapes ?? []).filter((shape) => !legacy.includes(shape));
}

export interface PolygonDraftPoint {
  x: number;
  y: number;
  axisPoint?: { jointId: string; axisId: string; side: AxisPointSide };
}

export function validateRig(
  rig: Rig,
  limits: Readonly<RigLimits> = DEFAULT_RIG_LIMITS,
): string[] {
  const errors: string[] = [];
  if (rig.outputPivot && ((rig.outputPivot.mode !== "auto" && rig.outputPivot.mode !== "manual")
    || rig.outputPivot.space !== "output-canvas" || !Number.isFinite(rig.outputPivot.x)
    || !Number.isFinite(rig.outputPivot.y)
    || (rig.outputPivot.jointId !== undefined && typeof rig.outputPivot.jointId !== "string"))) {
    errors.push("Invalid output pivot");
  }
  const jointIds = new Set<string>();
  const faceIds = new Set<string>();
  const shapeIds = new Set<string>();
  const groupIds = new Set<string>();
  const paletteIds = new Set<string>();
  if (rig.elementLayers && ["spheres", "tubes", "faces"].some((key) => (
    typeof rig.elementLayers![key as ElementLayerId] !== "boolean"
  ))) errors.push("Invalid element layer visibility");
  if (rig.surfaceVisibility && Object.entries(rig.surfaceVisibility).some(([id, visible]) => !id.trim() || typeof visible !== "boolean")) {
    errors.push("Invalid generated surface visibility");
  }
  const head = rig.joints.find((joint) => joint.id === "head");
  const faceFrame = rig.joints.find((joint) => joint.id === "face-frame");
  const cranialFrameJoints = rig.joints.filter((joint) => [
    "face-profile-nasal-root", "face-front-left-skull-attach", "face-front-right-skull-attach",
  ].includes(joint.id));
  const headShape = (rig.artShapes ?? []).find((shape) => shape.id === "head-base" && shape.kind === "sphere");
  if (head && faceFrame && headShape) {
    const centerOffsetY = headShape.vertices[0]?.source === "joint-center"
      ? headShape.vertices[0].offsetY : 0;
    const radius = headShape.radius ?? DEFAULT_HEAD_SPHERE_RADIUS;
    for (const joint of cranialFrameJoints.filter((candidate) => candidate.parentJointId === faceFrame.id)) {
      const relativeY = faceFrame.y + joint.y - (centerOffsetY ?? 0);
      const relativeZ = joint.z - head.z;
      if (Math.hypot(joint.x, relativeY, relativeZ) + joint.radius > radius + 1e-7) {
        errors.push(`${joint.id} must remain inside head-base`);
      }
    }
  }

  if (!isHexColor(rig.defaultColor)) {
    errors.push(`Invalid default color: ${rig.defaultColor}`);
  }
  if (!Number.isFinite(rig.projectionStrength) || rig.projectionStrength < 0 || rig.projectionStrength > 100) {
    errors.push(`Projection strength must be between 0 and 100: ${rig.projectionStrength}`);
  }
  if (rig.perspectiveEnabled !== undefined && typeof rig.perspectiveEnabled !== "boolean") {
    errors.push("Perspective enabled must be boolean");
  }
  if (!Number.isFinite(rig.viewYRotation) || rig.viewYRotation < -180 || rig.viewYRotation > 180) {
    errors.push(`View Y rotation must be between -180 and 180: ${rig.viewYRotation}`);
  }
  for (const view of ["front", "side", "back"] as const) {
    const profile = rig.bodyViewProfiles?.[view];
    if (!profile || !profile.jointRadiusScale) {
      errors.push(`Missing body view profile: ${view}`);
      continue;
    }
    for (const [jointId, scale] of Object.entries(profile.jointRadiusScale)) {
      if (!Number.isFinite(scale) || scale <= 0) errors.push(`Invalid body view radius scale: ${view}.${jointId}`);
    }
  }
  for (const entry of rig.palette) {
    if (!entry.id.trim()) errors.push("Palette id cannot be empty");
    if (paletteIds.has(entry.id)) errors.push(`Duplicate palette id: ${entry.id}`);
    if (!isHexColor(entry.color)) errors.push(`Invalid palette color: ${entry.id}.${entry.color}`);
    paletteIds.add(entry.id);
  }

  for (const group of rig.groups) {
    if (!group.id.trim()) errors.push("Layer group id cannot be empty");
    if (!group.name.trim()) errors.push(`Layer group name cannot be empty: ${group.id}`);
    if (groupIds.has(group.id)) errors.push(`Duplicate layer group id: ${group.id}`);
    if (!Number.isFinite(group.order)) errors.push(`Layer group order must be finite: ${group.id}`);
    groupIds.add(group.id);
  }

  for (const joint of rig.joints) {
    if (jointIds.has(joint.id)) {
      errors.push(`Duplicate joint id: ${joint.id}`);
    }
    jointIds.add(joint.id);

    if (!Number.isFinite(joint.x) || !Number.isFinite(joint.y)) {
      errors.push(`Joint position must be finite: ${joint.id}`);
    }
    if (!Number.isFinite(joint.localRotation)) {
      errors.push(`Joint local rotation must be finite: ${joint.id}`);
    }
    if (joint.localRotationX !== undefined && !Number.isFinite(joint.localRotationX)) {
      errors.push(`Joint local X rotation must be finite: ${joint.id}`);
    }
    if (joint.localRotationY !== undefined && !Number.isFinite(joint.localRotationY)) {
      errors.push(`Joint local Y rotation must be finite: ${joint.id}`);
    }
    if (!Number.isFinite(joint.renderOrder)) {
      errors.push(`Joint render order must be finite: ${joint.id}`);
    }
    if (joint.outlineVisible !== undefined && typeof joint.outlineVisible !== "boolean") {
      errors.push(`Invalid joint outline visibility: ${joint.id}`);
    }
    if (joint.faceExtensionEnabled !== undefined && typeof joint.faceExtensionEnabled !== "boolean") {
      errors.push(`Invalid joint face extension: ${joint.id}`);
    }
    if (joint.groupId && !groupIds.has(joint.groupId)) {
      errors.push(`Unknown joint layer group: ${joint.id}.${joint.groupId}`);
    }

    if (!(joint.radius > 0)) {
      errors.push(`Joint radius must be positive: ${joint.id}`);
    }
    if (joint.sideRadius !== undefined && !(joint.sideRadius > 0)) {
      errors.push(`Joint side radius must be positive: ${joint.id}`);
    }
    if (!Number.isFinite(joint.z)) {
      errors.push(`Joint z coordinate must be finite: ${joint.id}`);
    }
    if (joint.bodyRadius !== undefined && !(joint.bodyRadius > 0)) {
      errors.push(`Joint body radius must be positive: ${joint.id}`);
    }
    if (joint.capsuleFlatAlignment !== undefined && joint.capsuleFlatAlignment !== "peer-inward"
      && joint.capsuleFlatAlignment !== "peer-outward") {
      errors.push(`Invalid capsule flat alignment: ${joint.id}`);
    }
    for (const [axis, rule] of Object.entries(joint.capsuleAxisExpansionRules ?? {})) {
      if (!joint.capsuleFlatAxes?.includes(axis as "x" | "y" | "z") || !isValidAxisExpansionRule(rule)) {
        errors.push(`Invalid capsule axis expansion rule: ${joint.id}.${axis}`);
      }
    }
    if (joint.parentAnchor !== undefined
      && (joint.parentAnchor.type !== "capsule-end" || joint.parentAnchor.role !== "outer")) {
      errors.push(`Invalid parent anchor: ${joint.id}`);
    }
    if (joint.color !== undefined && !isHexColor(joint.color)) {
      errors.push(`Invalid joint color: ${joint.id}.${joint.color}`);
    }
    if (joint.paletteId && !paletteIds.has(joint.paletteId)) errors.push(`Unknown joint palette: ${joint.id}.${joint.paletteId}`);
    if (joint.axes.length > limits.maxAxesPerJoint) {
      errors.push(
        `Joint ${joint.id} has ${joint.axes.length} axes; current limit is ${limits.maxAxesPerJoint}`,
      );
    }

    const axisIds = new Set<string>();
    for (const axis of joint.axes) {
      if (axisIds.has(axis.id)) {
        errors.push(`Duplicate axis id: ${joint.id}.${axis.id}`);
      }
      axisIds.add(axis.id);
      if (axis.length !== undefined && (!(axis.length > 0) || !Number.isFinite(axis.length))) {
        errors.push(`Axis length must be positive: ${joint.id}.${axis.id}`);
      }
      if (axis.expansionRule !== undefined && !isValidAxisExpansionRule(axis.expansionRule)) {
        errors.push(`Invalid axis expansion rule: ${joint.id}.${axis.id}`);
      }

      const sides = new Set<AxisPointSide>();
      for (const side of axis.pointSides) {
        if (!VALID_SIDES.has(side)) {
          errors.push(`Invalid axis point side: ${joint.id}.${axis.id}[${side}]`);
        } else if (sides.has(side)) {
          errors.push(`Duplicate axis point side: ${joint.id}.${axis.id}[${side}]`);
        }
        sides.add(side);
      }
    }
  }

  if (rig.outputPivot?.jointId && !jointIds.has(rig.outputPivot.jointId)) {
    errors.push(`Unknown output pivot joint: ${rig.outputPivot.jointId}`);
  }

  for (const joint of rig.joints) {
    if (joint.parentJointId && !jointIds.has(joint.parentJointId)) {
      errors.push(`Unknown parent joint: ${joint.id}.${joint.parentJointId}`);
    }
    if (joint.parentAnchor && !joint.parentJointId) errors.push(`Parent anchor needs a parent joint: ${joint.id}`);
    if (joint.parentAnchor && joint.parentJointId) {
      const parent = rig.joints.find((candidate) => candidate.id === joint.parentJointId);
      if (parent && (!parent.capsuleFlatAlignment || parent.capsuleFlatAxes?.length !== 1)) {
        errors.push(`Parent anchor needs a peer-aligned capsule: ${joint.id}.${parent.id}`);
      }
    }
    if (joint.axisReferenceJointId && !jointIds.has(joint.axisReferenceJointId)) errors.push(`Unknown axis reference joint: ${joint.id}.${joint.axisReferenceJointId}`);
    for (const axis of joint.axes) {
      if (axis.alignment !== "reference-axis-outer-tangent") continue;
      const referenceJointId = joint.axisReferenceJointId ?? joint.parentJointId;
      const referenceJoint = rig.joints.find((candidate) => candidate.id === referenceJointId);
      const referenceAxis = referenceJoint?.axes.find((candidate) => candidate.id === axis.referenceAxisId);
      if (!referenceJointId) errors.push(`Tangent axis needs a reference joint: ${joint.id}.${axis.id}`);
      else if (referenceJoint && !referenceAxis) errors.push(`Unknown tangent reference axis: ${joint.id}.${axis.id}.${axis.referenceAxisId ?? ""}`);
      if (!VALID_SIDES.has(axis.referenceAxisSide as AxisPointSide)
        || (referenceAxis && !referenceAxis.pointSides.includes(axis.referenceAxisSide!))) {
        errors.push(`Invalid tangent reference side: ${joint.id}.${axis.id}`);
      }
      if (!VALID_SIDES.has(axis.alignedPointSide as AxisPointSide)
        || !axis.pointSides.includes(axis.alignedPointSide!)) {
        errors.push(`Invalid tangent aligned side: ${joint.id}.${axis.id}`);
      }
      if (!rig.peerGroups.some((group) => group.jointIds.includes(joint.id))) {
        errors.push(`Tangent axis needs a peer group: ${joint.id}.${axis.id}`);
      }
    }
    const ancestors = new Set<string>([joint.id]);
    let parentId = joint.parentJointId;
    while (parentId) {
      if (ancestors.has(parentId)) {
        errors.push(`Parent cycle: ${joint.id}`);
        break;
      }
      ancestors.add(parentId);
      parentId = rig.joints.find((candidate) => candidate.id === parentId)?.parentJointId;
    }
  }

  const peerGroupIds = new Set<string>();
  for (const group of rig.peerGroups) {
    if (peerGroupIds.has(group.id)) errors.push(`Duplicate peer group id: ${group.id}`);
    peerGroupIds.add(group.id);
    if (group.jointIds.length < 2) errors.push(`Peer group needs two joints: ${group.id}`);
    const members = new Set<string>();
    for (const jointId of group.jointIds) {
      if (!jointIds.has(jointId)) errors.push(`Unknown peer joint: ${group.id}.${jointId}`);
      if (members.has(jointId)) errors.push(`Duplicate peer joint: ${group.id}.${jointId}`);
      members.add(jointId);
    }
    if (group.virtualCapsule !== undefined && typeof group.virtualCapsule !== "boolean") {
      errors.push(`Peer virtual capsule must be boolean: ${group.id}`);
    }
    if (group.axisExpansionRule !== undefined && !isValidAxisExpansionRule(group.axisExpansionRule)) {
      errors.push(`Invalid peer axis expansion rule: ${group.id}`);
    }
    if (group.tubeVisible !== undefined && typeof group.tubeVisible !== "boolean") {
      errors.push(`Peer capsule tube visibility must be boolean: ${group.id}`);
    }
    if (group.memberJointsSelectable !== undefined && typeof group.memberJointsSelectable !== "boolean") {
      errors.push(`Peer capsule member selection must be boolean: ${group.id}`);
    }
    if (group.virtualCapsuleDisplay !== undefined
      && group.virtualCapsuleDisplay !== "capsule" && group.virtualCapsuleDisplay !== "joints") {
      errors.push(`Invalid peer capsule display: ${group.id}`);
    }
    if (group.relationship !== undefined && group.relationship !== "peer" && group.relationship !== "parent-child") {
      errors.push(`Invalid capsule relationship: ${group.id}`);
    }
    if (group.originJointId && !members.has(group.originJointId)) errors.push(`Capsule origin must be a member: ${group.id}.${group.originJointId}`);
    if (group.relationship === "parent-child" && !group.originJointId) errors.push(`Parent-child capsule needs an origin: ${group.id}`);
    if (group.relationship === "parent-child" && group.originJointId) {
      const childId = group.jointIds.find((id) => id !== group.originJointId);
      const child = childId ? rig.joints.find((joint) => joint.id === childId) : undefined;
      if (!child || child.parentJointId !== group.originJointId) {
        errors.push(`부모-자식 가상 캡슐 구조가 직접 자식을 가리켜야 합니다: ${group.id}`);
      }
    }
    if (group.sourceFaceId && !rig.faces.some((face) => face.id === group.sourceFaceId)) errors.push(`Unknown capsule source face: ${group.id}.${group.sourceFaceId}`);
    if (group.interactionMode !== undefined && group.interactionMode !== "capsule" && group.interactionMode !== "joints") {
      errors.push(`Invalid peer interaction mode: ${group.id}`);
    }
    if (group.centerJointId) {
      const center = rig.joints.find((joint) => joint.id === group.centerJointId);
      if (!center?.isVirtual) errors.push(`Peer center must be a virtual joint: ${group.id}.${group.centerJointId}`);
      if (members.has(group.centerJointId)) errors.push(`Peer center cannot be a member: ${group.id}`);
    }
    if (group.virtualCapsule && group.jointIds.length !== 2) {
      errors.push(`Peer virtual capsule needs exactly two joints: ${group.id}`);
    }
  }

  for (const face of rig.faces) {
    if (faceIds.has(face.id)) {
      errors.push(`Duplicate face id: ${face.id}`);
    }
    faceIds.add(face.id);

    if (face.visible !== undefined && typeof face.visible !== "boolean") {
      errors.push(`Face visibility must be boolean: ${face.id}`);
    }

    if (face.color !== undefined && !isHexColor(face.color)) {
      errors.push(`Invalid face color: ${face.id}.${face.color}`);
    }
    if (face.paletteId && !paletteIds.has(face.paletteId)) errors.push(`Unknown face palette: ${face.id}.${face.paletteId}`);
    if (!Number.isFinite(face.orderOffset)) {
      errors.push(`Face order offset must be finite: ${face.id}`);
    }
    if (face.layerOrder !== undefined && !Number.isFinite(face.layerOrder)) {
      errors.push(`Face layer order must be finite: ${face.id}`);
    }
    if (face.hiddenOutlineEdges?.some((index) => !Number.isInteger(index)
      || index < 0 || index >= face.vertices.length)) {
      errors.push(`Invalid hidden face outline edge: ${face.id}`);
    }
    if (face.groupId && !groupIds.has(face.groupId)) {
      errors.push(`Unknown face layer group: ${face.id}.${face.groupId}`);
    }
    if (face.proceduralSurface !== undefined
      && face.proceduralSurface !== "torso" && face.proceduralSurface !== "peer-capsule"
      && face.proceduralSurface !== "waist-hip") {
      errors.push(`Invalid procedural face surface: ${face.id}`);
    }
    if (face.proceduralConnection) {
      for (const section of [face.proceduralConnection.start, face.proceduralConnection.end]) {
        if (section.type === "joint") {
          if (!rig.joints.some((joint) => joint.id === section.jointId)) {
            errors.push(`Unknown procedural section joint: ${face.id}.${section.jointId}`);
          }
        } else if (!rig.peerGroups.some((group) => group.id === section.peerGroupId)) {
          errors.push(`Unknown procedural section peer group: ${face.id}.${section.peerGroupId}`);
        }
      }
    }
    if (face.torsoExpansion !== undefined) {
      if (face.proceduralSurface !== "torso" || !Number.isFinite(face.torsoExpansion.length)
        || face.torsoExpansion.length < 0 || !Number.isFinite(face.torsoExpansion.forwardAngle)
        || Math.abs(face.torsoExpansion.forwardAngle) > 90) {
        errors.push(`Invalid torso expansion: ${face.id}`);
      }
      for (const axis of [face.torsoExpansion.widthAxis, face.torsoExpansion.lengthAxis]) {
        if (!axis || !isValidAxisExpansionRule(axis)
          || !Number.isFinite(axis.negativeDistance) || axis.negativeDistance < 0
          || !Number.isFinite(axis.positiveDistance) || axis.positiveDistance < 0
          || axis.mode === "centered" && Math.abs(axis.negativeDistance - axis.positiveDistance) > 1e-8) {
          errors.push(`Invalid torso rectangle axis: ${face.id}`);
        }
      }
    }
    if (face.cameraFacingLimb) {
      for (const jointId of [face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId]) {
        if (!rig.joints.some((joint) => joint.id === jointId)) {
          errors.push(`Unknown camera-facing limb joint: ${face.id}.${jointId}`);
        }
      }
      if (face.cameraFacingLimb.startJointId === face.cameraFacingLimb.endJointId) {
        errors.push(`Camera-facing limb needs two joints: ${face.id}`);
      }
    }
    const rotationTarget = face.rotationTarget;
    if (rotationTarget.type === "child") {
      const child = rig.joints.find((joint) => joint.id === rotationTarget.childJointId);
      if (!child) {
        errors.push(`Unknown face rotation child: ${face.id}.${rotationTarget.childJointId}`);
      } else if (!child.parentJointId) {
        errors.push(`Face rotation child needs a parent: ${face.id}.${child.id}`);
      }
    } else {
      const group = rig.peerGroups.find((candidate) => candidate.id === rotationTarget.peerGroupId);
      if (!group) {
        errors.push(`Unknown face rotation peer group: ${face.id}.${rotationTarget.peerGroupId}`);
      } else if (!group.jointIds.includes(rotationTarget.referenceJointId)) {
        errors.push(`Face rotation reference is not in peer group: ${face.id}.${rotationTarget.referenceJointId}`);
      }
    }

    for (const vertex of face.vertices) {
      const joint = rig.joints.find((candidate) => candidate.id === vertex.jointId);
      const axis = joint?.axes.find((candidate) => candidate.id === vertex.axisId);
      if (!joint) {
        errors.push(`Face ${face.id} references unknown joint: ${vertex.jointId}`);
      } else if (!axis) {
        errors.push(
          `Face ${face.id} references unknown axis: ${vertex.jointId}.${vertex.axisId}`,
        );
      } else if (!axis.pointSides.includes(vertex.side)) {
        errors.push(
          `Face ${face.id} references inactive point: ${vertex.jointId}.${vertex.axisId}[${vertex.side}]`,
        );
      }
    }
  }

  for (const shape of rig.artShapes ?? []) {
    if (!shape.id.trim() || shapeIds.has(shape.id)) errors.push(`Invalid or duplicate art shape id: ${shape.id}`);
    shapeIds.add(shape.id);
    if (shape.visible !== undefined && typeof shape.visible !== "boolean") {
      errors.push(`Art shape visibility must be boolean: ${shape.id}`);
    }
    if (shape.kind === "polygon" && shape.vertices.length < 3) errors.push(`Art shape needs at least three vertices: ${shape.id}`);
    if (shape.kind === "line" && (shape.vertices.length !== 2 || !(shape.strokeWidth! > 0) || !Number.isFinite(shape.strokeWidth))) {
      errors.push(`Art line needs two vertices and a positive width: ${shape.id}`);
    }
    if (shape.kind === "circle" && (shape.vertices.length !== 1 || !(shape.radiusX! > 0) || !(shape.radiusY! > 0)
      || !Number.isFinite(shape.radiusX) || !Number.isFinite(shape.radiusY))) errors.push(`Art circle needs one center and positive radii: ${shape.id}`);
    if (shape.kind === "sphere" && (shape.vertices.length !== 1 || !(shape.radius! > 0)
      || !Number.isFinite(shape.radius))) errors.push(`Art sphere needs one center and a positive radius: ${shape.id}`);
    if (shape.kind !== "polygon" && shape.kind !== "line" && shape.kind !== "circle" && shape.kind !== "sphere") errors.push(`Unknown art shape kind: ${shape.id}`);
    if (!Number.isFinite(shape.layerOrder)) errors.push(`Art shape layer order must be finite: ${shape.id}`);
    if (shape.color !== undefined && !isHexColor(shape.color)) errors.push(`Invalid art shape color: ${shape.id}.${shape.color}`);
    if (shape.paletteId && !paletteIds.has(shape.paletteId)) errors.push(`Unknown art shape palette: ${shape.id}.${shape.paletteId}`);
    if (shape.groupId && !groupIds.has(shape.groupId)) errors.push(`Unknown art shape layer group: ${shape.id}.${shape.groupId}`);
    if (shape.compositeMode !== undefined && shape.compositeMode !== "paint"
      && shape.compositeMode !== "cutout" && shape.compositeMode !== "overlay") {
      errors.push(`Invalid art shape composite mode: ${shape.id}`);
    }
    if (shape.compositeMode === "cutout" && shape.kind === "line") errors.push(`Art lines cannot be cutouts: ${shape.id}`);
    if (shape.compositeGroupId !== undefined && !shape.compositeGroupId.trim()) errors.push(`Invalid art shape composite group: ${shape.id}`);
    const vertexIds = new Set<string>();
    for (const vertex of shape.vertices) {
      if (!vertex.id.trim() || vertexIds.has(vertex.id)) errors.push(`Invalid art shape vertex id: ${shape.id}.${vertex.id}`);
      vertexIds.add(vertex.id);
      if (vertex.source === "self" && (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y))) errors.push(`Invalid self vertex: ${shape.id}.${vertex.id}`);
      if (vertex.source === "root") {
        if (!jointIds.has(vertex.rootJointId) || !Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) errors.push(`Invalid root vertex: ${shape.id}.${vertex.id}`);
      }
      if (vertex.source === "joint-center") {
        if (!jointIds.has(vertex.jointId) || !Number.isFinite(vertex.offsetX) || !Number.isFinite(vertex.offsetY)) errors.push(`Invalid joint-center vertex: ${shape.id}.${vertex.id}`);
      }
      if (vertex.source === "axis-point") {
        const joint = rig.joints.find((candidate) => candidate.id === vertex.jointId);
        const axis = joint?.axes.find((candidate) => candidate.id === vertex.axisId);
        if (!axis || !axis.pointSides.includes(vertex.side) || !Number.isFinite(vertex.offsetX) || !Number.isFinite(vertex.offsetY)) {
          errors.push(`Invalid axis-point vertex: ${shape.id}.${vertex.id}`);
        }
      }
    }
  }

  const compositeGroupIds = new Set<string>();
  for (const group of rig.artCompositeGroups ?? []) {
    if (!group.id.trim() || compositeGroupIds.has(group.id)) errors.push(`Invalid or duplicate art composite group: ${group.id}`);
    compositeGroupIds.add(group.id);
    if (group.compositeMode !== undefined && group.compositeMode !== "paint"
      && group.compositeMode !== "cutout" && group.compositeMode !== "overlay") {
      errors.push(`Invalid art composite group mode: ${group.id}`);
    }
  }
  for (const group of rig.artCompositeGroups ?? []) {
    if (group.parentGroupId && !compositeGroupIds.has(group.parentGroupId)) errors.push(`Unknown art composite parent: ${group.id}.${group.parentGroupId}`);
    const ancestors = new Set([group.id]);
    let parentId = group.parentGroupId;
    while (parentId) {
      if (ancestors.has(parentId)) {
        errors.push(`Art composite group cycle: ${group.id}`);
        break;
      }
      ancestors.add(parentId);
      parentId = rig.artCompositeGroups?.find((candidate) => candidate.id === parentId)?.parentGroupId;
    }
  }

  return errors;
}

export class RigState {
  private readonly listeners = new Set<() => void>();
  private readonly undoStack: Rig[] = [];
  private readonly redoStack: Rig[] = [];
  private lastSnapshot: Rig;
  private transactionStart: Rig | null = null;
  private restoringHistory = false;
  private renderBatchDepth = 0;
  private renderBatchPending = false;

  public constructor(
    public readonly rig: Rig,
    public readonly limits: Readonly<RigLimits> = DEFAULT_RIG_LIMITS,
  ) {
    normalizeRigZCoordinates(rig);
    normalizeArtShapeSpheres(rig);
    normalizeDefaultHeadSilhouette(rig);
    normalizeBodyViewProfiles(rig);
    normalizeNeckBaseSphere(rig);
    normalizeCameraFacingLimbFaces(rig);
    normalizePeerGroupCapsules(rig);
    normalizeProceduralConnections(rig);
    normalizeAxisExpansionRules(rig);
    normalizeConnectionControlAxes(rig);
    normalizeSurfaceProfiles(rig);
    normalizeAvatarPresetBreastAttachments(rig);
    rig.perspectiveEnabled ??= true;
    rig.outputPivot ??= { mode: "auto", space: "output-canvas", x: 300, y: 700 };
    rig.artShapes ??= [];
    rig.artCompositeGroups ??= [];
    const legacyLayers = rig.elementLayers as (typeof rig.elementLayers & {
      joints?: boolean; axes?: boolean; shapes?: boolean;
    }) | undefined;
    if (!legacyLayers || typeof legacyLayers.spheres !== "boolean"
      || typeof legacyLayers.tubes !== "boolean" || typeof legacyLayers.faces !== "boolean") {
      const legacyShapesVisible = legacyLayers?.shapes !== false;
      rig.elementLayers = {
        spheres: legacyLayers?.joints !== false && legacyShapesVisible,
        tubes: legacyLayers?.faces !== false && legacyShapesVisible,
        faces: legacyLayers?.faces !== false && legacyShapesVisible,
      };
    } else {
      delete legacyLayers.joints;
      delete legacyLayers.axes;
      delete legacyLayers.shapes;
    }
    for (const joint of rig.joints) {
      if (!joint.parentJointId) continue;
      joint.baseDistance ??= Math.hypot(joint.x, joint.y);
      joint.distancePercent ??= 100;
      const parent = rig.joints.find((candidate) => candidate.id === joint.parentJointId);
      joint.baseOffset ??= { x: joint.x, y: joint.y, z: joint.z - (parent?.z ?? 0) };
    }
    const errors = validateRig(rig, limits);
    if (errors.length > 0) {
      throw new Error(`Invalid rig:\n${errors.join("\n")}`);
    }
    for (const joint of rig.joints) this.alignDirectConnectionAxes(joint.id);
    this.alignShoulderBandAxes();
    this.lastSnapshot = cloneRig(rig);
  }

  public get canUndo(): boolean { return this.undoStack.length > 0; }
  public get canRedo(): boolean { return this.redoStack.length > 0; }

  /** Replace the complete joint hierarchy while retaining this observable state object. */
  public replaceRig(nextRig: Rig): void {
    const candidate = cloneRig(nextRig);
    // Construction runs every migration and validates references before the
    // active document is touched.
    new RigState(candidate, this.limits);
    this.beginHistoryTransaction();
    const target = this.rig as unknown as Record<string, unknown>;
    for (const key of Object.keys(target)) delete target[key];
    Object.assign(target, cloneRig(candidate));
    this.endHistoryTransaction();
  }

  public beginHistoryTransaction(): void {
    if (!this.transactionStart) this.transactionStart = cloneRig(this.rig);
  }

  public endHistoryTransaction(): void {
    if (!this.transactionStart) return;
    const current = cloneRig(this.rig);
    if (!sameRig(this.transactionStart, current)) {
      this.undoStack.push(this.transactionStart);
      this.redoStack.length = 0;
      this.trimHistory();
    }
    this.transactionStart = null;
    this.lastSnapshot = current;
    this.emitOrQueue();
  }

  /**
   * Defer observable rendering while a multi-property mutation is applied.
   * History and geometric alignment still run per mutation; listeners receive
   * only the completed rig when the outer batch ends.
   */
  public beginRenderBatch(): void {
    this.renderBatchDepth += 1;
  }

  /** Flush a pending render when the outermost batch is complete. */
  public endRenderBatch(): boolean {
    if (this.renderBatchDepth === 0) return false;
    this.renderBatchDepth -= 1;
    if (this.renderBatchDepth !== 0 || !this.renderBatchPending) return false;
    this.renderBatchPending = false;
    this.emit();
    return true;
  }

  public undo(): void {
    this.endOpenTransactionWithoutEmit();
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.redoStack.push(cloneRig(this.rig));
    this.restore(previous);
  }

  public redo(): void {
    this.endOpenTransactionWithoutEmit();
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(cloneRig(this.rig));
    this.restore(next);
  }

  public getJoint(jointId: string) {
    const joint = this.rig.joints.find((candidate) => candidate.id === jointId);
    if (!joint) {
      throw new Error(`Unknown joint: ${jointId}`);
    }
    return joint;
  }

  public getFace(faceId: string) {
    const face = this.rig.faces.find((candidate) => candidate.id === faceId);
    if (!face) {
      throw new Error(`Unknown face: ${faceId}`);
    }
    return face;
  }

  /** Apply the same expansion-origin rule to any authored or derived axis. */
  public setAxisExpansionRule(
    target: AxisExpansionTarget,
    mode: "centered" | "directional",
    fixedSide: AxisPointSide = -1,
  ): void {
    const rule: AxisExpansionRule = mode === "centered" ? { mode } : { mode, fixedSide };
    if (target.kind === "peer-axis") {
      const group = this.rig.peerGroups.find((candidate) => candidate.id === target.peerGroupId);
      if (!group || group.jointIds.length !== 2) return;
      group.axisExpansionRule = rule;
    } else if (target.kind === "joint-axis") {
      const axis = this.getJoint(target.jointId).axes.find((candidate) => candidate.id === target.axisId);
      if (!axis) return;
      axis.expansionRule = rule;
    } else if (target.kind === "joint-capsule-axis") {
      const joint = this.getJoint(target.jointId);
      if (!joint.capsuleFlatAxes?.includes(target.axis)) return;
      joint.capsuleAxisExpansionRules ??= {};
      joint.capsuleAxisExpansionRules[target.axis] = rule;
      this.alignOutgoingConnectionAxes(joint.id);
    } else {
      const expansion = this.getFace(target.faceId).torsoExpansion;
      const axis = expansion?.[target.axis];
      if (!expansion || !axis) return;
      axis.mode = rule.mode;
      if (rule.fixedSide === undefined) delete axis.fixedSide;
      else axis.fixedSide = rule.fixedSide;
      if (mode === "centered") {
        const distance = (axis.negativeDistance + axis.positiveDistance) / 2;
        axis.negativeDistance = distance;
        axis.positiveDistance = distance;
      }
      expansion.length = expansion.lengthAxis
        ? expansion.lengthAxis.negativeDistance + expansion.lengthAxis.positiveDistance
        : expansion.length;
    }
    this.notify();
  }

  /** Edit signed extents for axes that expose authored endpoint distances. */
  public setAxisExpansionDistance(
    target: Extract<AxisExpansionTarget, { kind: "face-axis" }>,
    side: "negativeDistance" | "positiveDistance",
    distance: number,
  ): void {
    if (!Number.isFinite(distance)) return;
    const expansion = this.getFace(target.faceId).torsoExpansion;
    const axis = expansion?.[target.axis];
    if (!expansion || !axis) return;
    const next = Math.max(0, distance);
    axis[side] = next;
    if (axis.mode === "centered") {
      axis.negativeDistance = next;
      axis.positiveDistance = next;
    }
    if (target.axis === "lengthAxis") {
      expansion.length = axis.negativeDistance + axis.positiveDistance;
    }
    this.notify();
  }

  public getArtShape(shapeId: string) {
    const shape = this.rig.artShapes?.find((candidate) => candidate.id === shapeId);
    if (!shape) throw new Error(`Unknown art shape: ${shapeId}`);
    return shape;
  }

  public addPolygon(points: PolygonDraftPoint[], rootJointId = "scene-root"): string {
    if (points.length < 3) throw new Error("다각형에는 3개 이상의 꼭짓점이 필요합니다.");
    const root = this.getJoint(rootJointId);
    let index = (this.rig.artShapes?.length ?? 0) + 1;
    let id = `polygon-${index}`;
    while (this.rig.artShapes?.some((shape) => shape.id === id)) id = `polygon-${++index}`;
    const vertices = points.map((point, vertexIndex): ArtShapeVertex => point.axisPoint
      ? { id: `vertex-${vertexIndex + 1}`, source: "axis-point", ...point.axisPoint, offsetX: 0, offsetY: 0 }
      : { id: `vertex-${vertexIndex + 1}`, source: "root", rootJointId, ...this.worldToLocal(root.id, point.x, point.y) });
    const maxOrder = Math.max(0, ...this.getBodyStackEntries().map((entry) => entry.order));
    this.rig.artShapes ??= [];
    this.rig.artShapes.push({ id, kind: "polygon", vertices, layerOrder: clampLayerValue(maxOrder + 1), compositeMode: "paint", compositeGroupId: `composite-${id}` });
    this.notify();
    return id;
  }

  public addLine(points: PolygonDraftPoint[], strokeWidth = 16, rootJointId = "scene-root"): string {
    if (points.length !== 2) throw new Error("선분에는 두 개의 끝점이 필요합니다.");
    if (!(strokeWidth > 0) || !Number.isFinite(strokeWidth)) throw new Error("선분 두께는 0보다 커야 합니다.");
    const root = this.getJoint(rootJointId);
    let index = (this.rig.artShapes?.filter((shape) => shape.kind === "line").length ?? 0) + 1;
    let id = `line-${index}`;
    while (this.rig.artShapes?.some((shape) => shape.id === id)) id = `line-${++index}`;
    const vertices = points.map((point, vertexIndex): ArtShapeVertex => point.axisPoint
      ? { id: `vertex-${vertexIndex + 1}`, source: "axis-point", ...point.axisPoint, offsetX: 0, offsetY: 0 }
      : { id: `vertex-${vertexIndex + 1}`, source: "root", rootJointId, ...this.worldToLocal(root.id, point.x, point.y) });
    const maxOrder = Math.max(0, ...this.getBodyStackEntries().map((entry) => entry.order));
    this.rig.artShapes ??= [];
    this.rig.artShapes.push({ id, kind: "line", vertices, strokeWidth, layerOrder: clampLayerValue(maxOrder + 1), compositeMode: "paint", compositeGroupId: `composite-${id}` });
    this.notify();
    return id;
  }

  public addCircle(x: number, y: number, radius = 36, rootJointId = "scene-root"): string {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(radius > 0)) throw new Error("원의 중심과 반지름이 올바르지 않습니다.");
    const root = this.getJoint(rootJointId);
    let index = (this.rig.artShapes?.filter((shape) => shape.kind === "circle").length ?? 0) + 1;
    let id = `circle-${index}`;
    while (this.rig.artShapes?.some((shape) => shape.id === id)) id = `circle-${++index}`;
    const maxOrder = Math.max(0, ...this.getBodyStackEntries().map((entry) => entry.order));
    this.rig.artShapes ??= [];
    this.rig.artShapes.push({ id, kind: "circle", vertices: [{ id: "center", source: "root", rootJointId, ...this.worldToLocal(root.id, x, y) }], radiusX: radius, radiusY: radius, layerOrder: clampLayerValue(maxOrder + 1), compositeMode: "paint", compositeGroupId: `composite-${id}` });
    this.notify();
    return id;
  }

  public addSphere(x: number, y: number, radius = 36, rootJointId = "scene-root"): string {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(radius > 0)) throw new Error("구의 중심과 반지름이 올바르지 않습니다.");
    const root = this.getJoint(rootJointId);
    let index = (this.rig.artShapes?.filter((shape) => shape.kind === "sphere").length ?? 0) + 1;
    let id = `sphere-${index}`;
    while (this.rig.artShapes?.some((shape) => shape.id === id)) id = `sphere-${++index}`;
    const maxOrder = Math.max(0, ...this.getBodyStackEntries().map((entry) => entry.order));
    this.rig.artShapes ??= [];
    this.rig.artShapes.push({ id, kind: "sphere", vertices: [{ id: "center", source: "root", rootJointId, ...this.worldToLocal(root.id, x, y) }], radius, layerOrder: clampLayerValue(maxOrder + 1), compositeMode: "paint", compositeGroupId: `composite-${id}` });
    this.notify();
    return id;
  }

  public addArtShapeFromFace(faceId: string): string {
    const face = this.getFace(faceId);
    let index = 1;
    let id = `${face.id}-shape-${index}`;
    while (this.rig.artShapes?.some((shape) => shape.id === id)) id = `${face.id}-shape-${++index}`;
    const rootJointId = this.rig.joints.some((joint) => joint.id === "scene-root") ? "scene-root" : this.rig.joints[0].id;
    const proceduralPoints = this.getProceduralFacePoints(face);
    const vertices: ArtShapeVertex[] = proceduralPoints
      ? proceduralPoints.map((point, vertexIndex) => ({
        id: `vertex-${vertexIndex + 1}`, source: "root", rootJointId,
        ...this.worldToLocal(rootJointId, point.x, point.y),
      }))
      : face.vertices.map((vertex, vertexIndex) => ({
        id: `vertex-${vertexIndex + 1}`,
        source: "axis-point",
        ...vertex,
        offsetX: 0,
        offsetY: 0,
      }));
    if (vertices.length < 3) throw new Error("도형으로 변환할 수 없는 연결 면입니다.");
    this.rig.artShapes ??= [];
    this.rig.artShapes.push({
      id,
      kind: "polygon",
      vertices,
      ...(face.color ? { color: face.color } : {}),
      ...(face.paletteId ? { paletteId: face.paletteId } : {}),
      ...(face.groupId ? { groupId: face.groupId } : {}),
      layerOrder: clampLayerValue(this.getFaceLayerOrder(face.id) + 1),
      compositeMode: "paint",
      compositeGroupId: `composite-${id}`,
    });
    this.notify();
    return id;
  }

  public insertArtShapeVertex(shapeId: string, afterVertexId: string, x: number, y: number, rootJointId = "scene-root"): string {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("꼭짓점 좌표가 올바르지 않습니다.");
    const shape = this.getArtShape(shapeId);
    if (shape.kind !== "polygon") throw new Error("꼭짓점 삽입은 다각형에서만 사용할 수 있습니다.");
    const index = shape.vertices.findIndex((vertex) => vertex.id === afterVertexId);
    if (index < 0) throw new Error(`Unknown art shape vertex: ${shapeId}.${afterVertexId}`);
    const root = this.getJoint(rootJointId);
    let sequence = shape.vertices.length + 1;
    let id = `vertex-${sequence}`;
    while (shape.vertices.some((vertex) => vertex.id === id)) id = `vertex-${++sequence}`;
    shape.vertices.splice(index + 1, 0, {
      id,
      source: "root",
      rootJointId,
      ...this.worldToLocal(root.id, x, y),
    });
    this.notify();
    return id;
  }

  public removeArtShapeVertex(shapeId: string, vertexId: string): string | null {
    const shape = this.getArtShape(shapeId);
    const minimum = shape.kind === "line" ? 2 : shape.kind === "circle" || shape.kind === "sphere" ? 1 : 3;
    if (shape.vertices.length <= minimum) throw new Error(shape.kind === "line" ? "선분에는 두 개의 끝점이 필요합니다." : "다각형에는 최소 3개의 꼭짓점이 필요합니다.");
    const index = shape.vertices.findIndex((vertex) => vertex.id === vertexId);
    if (index < 0) return null;
    shape.vertices.splice(index, 1);
    const next = shape.vertices[Math.min(index, shape.vertices.length - 1)] ?? null;
    this.notify();
    return next?.id ?? null;
  }

  public bindArtShapeVertexToAxis(
    shapeId: string,
    vertexId: string,
    jointId: string,
    axisId: string,
    side: AxisPointSide,
    snap = false,
  ): void {
    const shape = this.getArtShape(shapeId);
    const index = shape.vertices.findIndex((vertex) => vertex.id === vertexId);
    if (index < 0) throw new Error(`Unknown art shape vertex: ${shapeId}.${vertexId}`);
    const joint = this.getJoint(jointId);
    const axis = joint.axes.find((candidate) => candidate.id === axisId);
    if (!axis || !axis.pointSides.includes(side)) throw new Error("사용할 수 없는 축 끝점입니다.");
    const world = getArtShapeVertexPoint(this.rig, shape.vertices[index]);
    const next: ArtShapeVertex = { id: vertexId, source: "axis-point", jointId, axisId, side, offsetX: 0, offsetY: 0 };
    if (!snap) this.setArtShapeVertexWorldPosition(next, world.x, world.y);
    shape.vertices[index] = next;
    this.notify();
  }

  public unbindArtShapeVertex(shapeId: string, vertexId: string, rootJointId = "scene-root"): void {
    const shape = this.getArtShape(shapeId);
    const index = shape.vertices.findIndex((vertex) => vertex.id === vertexId);
    if (index < 0) throw new Error(`Unknown art shape vertex: ${shapeId}.${vertexId}`);
    const world = getArtShapeVertexPoint(this.rig, shape.vertices[index]);
    const root = this.getJoint(rootJointId);
    shape.vertices[index] = { id: vertexId, source: "root", rootJointId, ...this.worldToLocal(root.id, world.x, world.y) };
    this.notify();
  }

  public removeArtShape(shapeId: string): void {
    this.removeArtShapes([shapeId]);
  }

  public removeArtShapes(shapeIds: string[]): void {
    const ids = new Set(shapeIds);
    if (!ids.size || !this.rig.artShapes?.some((shape) => ids.has(shape.id))) return;
    this.rig.artShapes = this.rig.artShapes.filter((shape) => !ids.has(shape.id));
    const retainedGroups = new Set((this.rig.artShapes ?? [])
      .map((shape) => shape.compositeGroupId ?? `composite-${shape.id}`));
    for (const directGroupId of [...retainedGroups]) {
      let parentId = this.rig.artCompositeGroups?.find((group) => group.id === directGroupId)?.parentGroupId;
      while (parentId && !retainedGroups.has(parentId)) {
        retainedGroups.add(parentId);
        parentId = this.rig.artCompositeGroups?.find((group) => group.id === parentId)?.parentGroupId;
      }
    }
    this.rig.artCompositeGroups = (this.rig.artCompositeGroups ?? [])
      .filter((group) => retainedGroups.has(group.id));
    this.notify();
  }

  public duplicateArtShapes(shapeIds: string[]): string[] {
    const sourceIds = [...new Set(shapeIds)];
    if (!sourceIds.length) return [];
    const sources = sourceIds.map((shapeId) => this.getArtShape(shapeId));
    const existingIds = new Set((this.rig.artShapes ?? []).map((shape) => shape.id));
    const existingCompositeGroups = new Set([
      ...(this.rig.artShapes ?? []).map((shape) => shape.compositeGroupId ?? `composite-${shape.id}`),
      ...(this.rig.artCompositeGroups ?? []).map((group) => group.id),
    ]);
    const compositeCopies = new Map<string, string>();
    const copies = sources.map((source) => {
      let sequence = 1;
      let id = `${source.id}-copy`;
      while (existingIds.has(id)) id = `${source.id}-copy-${++sequence}`;
      existingIds.add(id);
      const sourceCompositeGroup = source.compositeGroupId ?? `composite-${source.id}`;
      let compositeGroupId = compositeCopies.get(sourceCompositeGroup);
      if (!compositeGroupId) {
        let groupSequence = 1;
        compositeGroupId = `${sourceCompositeGroup}-copy`;
        while (existingCompositeGroups.has(compositeGroupId)) compositeGroupId = `${sourceCompositeGroup}-copy-${++groupSequence}`;
        existingCompositeGroups.add(compositeGroupId);
        compositeCopies.set(sourceCompositeGroup, compositeGroupId);
      }
      return { ...structuredClone(source), id, compositeGroupId, layerOrder: clampLayerValue(source.layerOrder + 1) };
    });
    this.rig.artShapes ??= [];
    this.rig.artShapes.push(...copies);
    const relevantGroupIds = new Set(compositeCopies.keys());
    for (const directId of [...relevantGroupIds]) {
      let parentId = this.rig.artCompositeGroups?.find((group) => group.id === directId)?.parentGroupId;
      while (parentId && !relevantGroupIds.has(parentId)) {
        relevantGroupIds.add(parentId);
        parentId = this.rig.artCompositeGroups?.find((group) => group.id === parentId)?.parentGroupId;
      }
    }
    for (const sourceGroup of this.rig.artCompositeGroups ?? []) {
      if (!relevantGroupIds.has(sourceGroup.id) || compositeCopies.has(sourceGroup.id)) continue;
      let sequence = 1;
      let copiedId = `${sourceGroup.id}-copy`;
      while (existingCompositeGroups.has(copiedId)) copiedId = `${sourceGroup.id}-copy-${++sequence}`;
      existingCompositeGroups.add(copiedId);
      compositeCopies.set(sourceGroup.id, copiedId);
    }
    this.rig.artCompositeGroups ??= [];
    for (const sourceGroup of [...this.rig.artCompositeGroups]) {
      const copiedId = compositeCopies.get(sourceGroup.id);
      if (!copiedId) continue;
      this.rig.artCompositeGroups.push({
        id: copiedId,
        compositeMode: sourceGroup.compositeMode ?? "paint",
        ...(sourceGroup.parentGroupId && compositeCopies.has(sourceGroup.parentGroupId)
          ? { parentGroupId: compositeCopies.get(sourceGroup.parentGroupId)! } : {}),
      });
    }
    this.notify();
    return copies.map((shape) => shape.id);
  }

  public moveArtShapeVertex(shapeId: string, vertexId: string, x: number, y: number): void {
    const vertex = this.getArtShape(shapeId).vertices.find((candidate) => candidate.id === vertexId);
    if (!vertex || !Number.isFinite(x) || !Number.isFinite(y)) return;
    this.setArtShapeVertexWorldPosition(vertex, x, y);
    this.notify();
  }

  public moveArtShape(shapeId: string, deltaX: number, deltaY: number): void {
    this.moveArtShapes([shapeId], deltaX, deltaY);
  }

  public moveArtShapes(shapeIds: string[], deltaX: number, deltaY: number): void {
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return;
    const ids = [...new Set(shapeIds)];
    if (!ids.length || deltaX === 0 && deltaY === 0) return;
    for (const shapeId of ids) {
      const shape = this.getArtShape(shapeId);
      for (const vertex of shape.vertices) {
        const world = getArtShapeVertexPoint(this.rig, vertex);
        this.setArtShapeVertexWorldPosition(vertex, world.x + deltaX, world.y + deltaY);
      }
    }
    this.notify();
  }

  public paintArtShapeWithColor(shapeId: string, color: string): void {
    const paletteId = this.getOrCreatePaletteColor(color);
    if (!paletteId) return;
    const shape = this.getArtShape(shapeId);
    shape.paletteId = paletteId;
    delete shape.color;
    this.notify();
  }

  public setArtShapeStrokeWidth(shapeId: string, strokeWidth: number): void {
    if (!(strokeWidth > 0) || !Number.isFinite(strokeWidth)) return;
    const shape = this.getArtShape(shapeId);
    if (shape.kind !== "line") return;
    shape.strokeWidth = strokeWidth;
    this.notify();
  }

  public setArtShapeCircleRadii(shapeId: string, radiusX: number, radiusY: number): void {
    if (!(radiusX > 0) || !(radiusY > 0) || !Number.isFinite(radiusX) || !Number.isFinite(radiusY)) return;
    const shape = this.getArtShape(shapeId);
    if (shape.kind !== "circle") return;
    shape.radiusX = radiusX;
    shape.radiusY = radiusY;
    this.notify();
  }

  public setArtShapeSphereRadius(shapeId: string, radius: number): void {
    if (!(radius > 0) || !Number.isFinite(radius)) return;
    const shape = this.getArtShape(shapeId);
    if (shape.kind !== "sphere") return;
    shape.radius = radius;
    this.notify();
  }

  public setArtShapeGroup(shapeId: string, groupId: string | null): void {
    const shape = this.getArtShape(shapeId);
    if (groupId) this.getLayerGroup(groupId);
    shape.groupId = groupId ?? undefined;
    this.notify();
  }

  public setArtShapeLayerOrder(shapeId: string, layerOrder: number): void {
    if (!Number.isFinite(layerOrder)) return;
    this.getArtShape(shapeId).layerOrder = clampLayerValue(layerOrder);
    this.notify();
  }

  public setArtShapeComposite(shapeId: string, mode: ArtCompositeMode, compositeGroupId?: string): void {
    const shape = this.getArtShape(shapeId);
    if (mode === "cutout" && shape.kind === "line") throw new Error("선분은 제외 도형으로 사용할 수 없습니다.");
    const group = (compositeGroupId ?? shape.compositeGroupId ?? `composite-${shape.id}`).trim();
    if (!group) throw new Error("합성 그룹 이름이 필요합니다.");
    shape.compositeMode = mode;
    shape.compositeGroupId = group;
    this.notify();
  }

  public createArtShapeCompositeGroup(shapeIds: string[]): string {
    const uniqueIds = [...new Set(shapeIds)];
    if (uniqueIds.length < 2) throw new Error("합성 그룹에는 도형이 2개 이상 필요합니다.");
    const shapes = uniqueIds.map((shapeId) => this.getArtShape(shapeId));
    const used = new Set([
      ...(this.rig.artShapes ?? []).map((shape) => shape.compositeGroupId).filter(Boolean),
      ...(this.rig.artCompositeGroups ?? []).map((group) => group.id),
    ]);
    let index = 1;
    while (used.has(`composite-group-${index}`)) index += 1;
    const groupId = `composite-group-${index}`;
    for (const shape of shapes) shape.compositeGroupId = groupId;
    this.rig.artCompositeGroups ??= [];
    this.rig.artCompositeGroups.push({ id: groupId, compositeMode: "paint" });
    this.notify();
    return groupId;
  }

  public createNestedArtCompositeGroup(shapeIds: string[]): string {
    const selectedIds = new Set(shapeIds);
    const groups = this.rig.artCompositeGroups ??= [];
    const directGroupId = (shape: ArtShape) => shape.compositeGroupId ?? `composite-${shape.id}`;
    const topGroupId = (groupId: string) => {
      let current = groupId;
      const visited = new Set<string>();
      while (!visited.has(current)) {
        visited.add(current);
        const parent = groups.find((group) => group.id === current)?.parentGroupId;
        if (!parent) return current;
        current = parent;
      }
      return current;
    };
    const operandIds = [...new Set((this.rig.artShapes ?? [])
      .filter((shape) => selectedIds.has(shape.id)).map((shape) => topGroupId(directGroupId(shape))))];
    if (operandIds.length < 2) throw new Error("중첩하려면 서로 다른 합성 그룹을 2개 이상 선택해야 합니다.");
    const belongsToOperand = (shape: ArtShape, operandId: string) => topGroupId(directGroupId(shape)) === operandId;
    for (const operandId of operandIds) {
      const members = (this.rig.artShapes ?? []).filter((shape) => belongsToOperand(shape, operandId));
      if (members.some((shape) => !selectedIds.has(shape.id))) throw new Error("중첩할 그룹의 모든 도형을 선택해야 합니다.");
    }
    const used = new Set([
      ...(this.rig.artShapes ?? []).map((shape) => directGroupId(shape)),
      ...groups.map((group) => group.id),
    ]);
    let index = 1;
    while (used.has(`composite-parent-${index}`)) index += 1;
    const parentId = `composite-parent-${index}`;
    groups.push({ id: parentId, compositeMode: "paint" });
    for (const operandId of operandIds) {
      let group = groups.find((candidate) => candidate.id === operandId);
      if (!group) {
        group = { id: operandId, compositeMode: "paint" };
        groups.push(group);
      }
      group.parentGroupId = parentId;
    }
    this.notify();
    return parentId;
  }

  public setArtCompositeGroupMode(groupId: string, mode: ArtCompositeMode): void {
    const group = this.rig.artCompositeGroups?.find((candidate) => candidate.id === groupId);
    if (!group) throw new Error(`Unknown art composite group: ${groupId}`);
    group.compositeMode = mode;
    this.notify();
  }

  public setElementLayerVisibility(layer: ElementLayerId, visible: boolean): void {
    this.rig.elementLayers ??= { spheres: true, tubes: true, faces: true };
    this.rig.elementLayers[layer] = visible;
    this.notify();
  }

  public setFaceVisible(faceId: string, visible: boolean): void {
    this.getFace(faceId).visible = visible;
    this.notify();
  }

  public setArtShapeVisible(shapeId: string, visible: boolean): void {
    this.getArtShape(shapeId).visible = visible;
    this.notify();
  }

  public setGeneratedSurfaceVisible(surfaceId: string, visible: boolean): void {
    if (!surfaceId.trim()) return;
    this.rig.surfaceVisibility ??= {};
    this.rig.surfaceVisibility[surfaceId] = visible;
    this.notify();
  }

  public setAxisLength(jointId: string, axisId: string, length: number): void {
    if (!(length > 0) || !Number.isFinite(length)) return;
    const axis = this.getJoint(jointId).axes.find((candidate) => candidate.id === axisId);
    if (!axis) return;
    axis.length = length;
    this.notify();
  }

  public addAxis(jointId: string): string {
    const joint = this.getJoint(jointId);
    if (joint.axes.length >= this.limits.maxAxesPerJoint) {
      throw new Error(`관절당 축은 최대 ${this.limits.maxAxesPerJoint}개까지 추가할 수 있습니다.`);
    }
    let sequence = joint.axes.length + 1;
    let id = `art-axis-${sequence}`;
    while (joint.axes.some((axis) => axis.id === id)) id = `art-axis-${++sequence}`;
    joint.axes.push({ id, angle: 0, length: joint.radius, pointSides: [-1, 1] });
    this.notify();
    return id;
  }

  public setAxisPointSides(jointId: string, axisId: string, pointSides: AxisPointSide[]): void {
    const axis = this.getJoint(jointId).axes.find((candidate) => candidate.id === axisId);
    if (!axis) throw new Error(`Unknown axis: ${jointId}.${axisId}`);
    const unique = [...new Set(pointSides)].filter((side): side is AxisPointSide => side === -1 || side === 1);
    if (unique.length === 0) throw new Error("축 끝점은 한쪽 이상 활성화해야 합니다.");
    const removed = axis.pointSides.filter((side) => !unique.includes(side));
    const inUse = (this.rig.artShapes ?? []).some((shape) => shape.vertices.some((vertex) => (
      vertex.source === "axis-point" && vertex.jointId === jointId && vertex.axisId === axisId && removed.includes(vertex.side)
    ))) || this.rig.faces.some((face) => face.vertices.some((vertex) => (
      vertex.jointId === jointId && vertex.axisId === axisId && removed.includes(vertex.side)
    )));
    if (inUse) throw new Error("도형이나 면이 사용하는 축 끝점은 비활성화할 수 없습니다.");
    axis.pointSides = unique.sort((a, b) => a - b);
    this.notify();
  }

  public moveJoint(jointId: string, x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const joint = this.getJoint(jointId);
    this.setJointWorldPosition(joint, x, y);
    this.alignDirectConnectionAxes(jointId);
    this.notify();
  }

  /**
   * Move only one joint in world space. Its direct children are rebased so
   * their current world positions stay fixed instead of following the parent.
   */
  public moveJointIndependently(jointId: string, x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const joint = this.getJoint(jointId);
    const children = this.rig.joints
      .filter((candidate) => candidate.parentJointId === jointId)
      .map((child) => ({ child, world: getJointWorldTransform(this.rig, child.id) }));
    this.setJointWorldPosition(joint, x, y);
    for (const { child, world } of children) this.setJointWorldPosition(child, world.x, world.y);
    this.alignDirectConnectionAxes(jointId);
    for (const { child } of children) this.alignDirectConnectionAxes(child.id);
    this.notify();
  }

  public setJointDistance(movingJointId: string, anchorJointId: string, distance: number): void {
    if (!Number.isFinite(distance) || distance < 0 || movingJointId === anchorJointId) return;
    const moving = this.getJoint(movingJointId);
    const anchor = this.getJoint(anchorJointId);
    const related = moving.parentJointId === anchor.id || anchor.parentJointId === moving.id
      || this.rig.peerGroups.some((group) => group.jointIds.includes(moving.id) && group.jointIds.includes(anchor.id));
    // A descendant anchor would move along with its ancestor and cannot remain fixed.
    if (!related || this.isDescendant(anchor.id, moving.id)) return;
    if (moving.parentJointId === anchor.id) {
      this.setJointBaseDistance(moving.id, distance);
      return;
    }
    const movingWorld = getJointWorldTransform(this.rig, moving.id);
    const anchorWorld = getJointWorldTransform(this.rig, anchor.id);
    const dx = movingWorld.x - anchorWorld.x;
    const dy = movingWorld.y - anchorWorld.y;
    const dz = moving.z - anchor.z;
    const current = Math.hypot(dx, dy, dz);
    const directionX = current > 1e-9 ? dx / current : 1;
    const directionY = current > 1e-9 ? dy / current : 0;
    const directionZ = current > 1e-9 ? dz / current : 0;
    this.moveJoint(moving.id, anchorWorld.x + directionX * distance, anchorWorld.y + directionY * distance);
    const previousZ = moving.z;
    moving.z = anchor.z + directionZ * distance;
    this.translateDescendantDepths(moving.id, moving.z - previousZ);
  }

  /** Changes a body-type distance while retaining the current pose's distance percentage. */
  public setJointBaseDistance(jointId: string, distance: number): void {
    if (!Number.isFinite(distance) || distance < 0) return;
    const joint = this.getJoint(jointId);
    if (!joint.parentJointId) return;
    const current = Math.hypot(joint.x, joint.y);
    const fallback = Math.hypot(joint.x, joint.y) || 1;
    const percent = this.getJointDistancePercent(joint.id);
    joint.baseDistance = distance;
    const parent = this.getJoint(joint.parentJointId);
    joint.baseOffset ??= { x: joint.x, y: joint.y, z: joint.z - parent.z };
    const restLength = Math.hypot(joint.baseOffset.x, joint.baseOffset.y);
    const restDirectionX = restLength > 1e-9 ? joint.baseOffset.x / restLength
      : current > 1e-9 ? joint.x / current : 1;
    const restDirectionY = restLength > 1e-9 ? joint.baseOffset.y / restLength
      : current > 1e-9 ? joint.y / current : 0;
    joint.baseOffset.x = restDirectionX * distance;
    joint.baseOffset.y = restDirectionY * distance;
    joint.x = (current > 1e-9 ? joint.x / current : joint.x / fallback) * distance * percent / 100;
    joint.y = (current > 1e-9 ? joint.y / current : joint.y / fallback) * distance * percent / 100;
    this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public getJointDistancePercent(jointId: string): number {
    const joint = this.getJoint(jointId);
    if (!joint.parentJointId) return 100;
    const parent = this.getJoint(joint.parentJointId);
    const rest = joint.baseOffset;
    const baseDistance = rest
      ? Math.hypot(rest.x, rest.y, rest.z)
      : joint.baseDistance;
    if (!(baseDistance && baseDistance > 1e-9)) return 100;
    return Math.hypot(joint.x, joint.y, joint.z - parent.z) / baseDistance * 100;
  }

  public setJointDistancePercent(jointId: string, percent: number): void {
    if (!Number.isFinite(percent) || percent < 0) return;
    const joint = this.getJoint(jointId);
    if (!joint.parentJointId) return;
    const parent = this.getJoint(joint.parentJointId);
    const rest = joint.baseOffset;
    const baseDistance = rest ? Math.hypot(rest.x, rest.y, rest.z) : joint.baseDistance;
    if (!(baseDistance && baseDistance > 0)) return;
    const currentZ = joint.z - parent.z;
    const current = Math.hypot(joint.x, joint.y, currentZ);
    const directionX = current > 1e-9 ? joint.x / current : 1;
    const directionY = current > 1e-9 ? joint.y / current : 0;
    const directionZ = current > 1e-9 ? currentZ / current : 0;
    joint.distancePercent = percent;
    joint.x = directionX * baseDistance * percent / 100;
    joint.y = directionY * baseDistance * percent / 100;
    const previousZ = joint.z;
    joint.z = parent.z + directionZ * baseDistance * percent / 100;
    this.translateDescendantDepths(joint.id, joint.z - previousZ);
    this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public getPeerGroupDistance(peerGroupId: string): number | null {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group || group.jointIds.length !== 2) return null;
    const first = getJointWorldTransform(this.rig, group.jointIds[0]);
    const second = getJointWorldTransform(this.rig, group.jointIds[1]);
    return Math.hypot(second.x - first.x, second.y - first.y,
      this.getJoint(group.jointIds[1]).z - this.getJoint(group.jointIds[0]).z);
  }

  /** Set a two-member peer distance using the peer axis' shared expansion rule. */
  public setPeerGroupDistance(peerGroupId: string, distance: number): void {
    if (!Number.isFinite(distance) || distance < 0) return;
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group || group.jointIds.length !== 2) return;
    if (group.relationship === "parent-child") {
      const originId = group.originJointId;
      const endId = group.jointIds.find((id) => id !== originId);
      if (originId && endId) this.setParentChildCapsuleDistance(originId, endId, distance);
      return;
    }
    const first = this.getJoint(group.jointIds[0]);
    const second = this.getJoint(group.jointIds[1]);
    const firstWorld = getJointWorldTransform(this.rig, first.id);
    const secondWorld = getJointWorldTransform(this.rig, second.id);
    const midpoint = { x: (firstWorld.x + secondWorld.x) / 2, y: (firstWorld.y + secondWorld.y) / 2,
      z: (first.z + second.z) / 2 };
    const dx = secondWorld.x - firstWorld.x;
    const dy = secondWorld.y - firstWorld.y;
    const dz = second.z - first.z;
    const current = Math.hypot(dx, dy, dz);
    const directionX = current > 1e-9 ? dx / current : 1;
    const directionY = current > 1e-9 ? dy / current : 0;
    const directionZ = current > 1e-9 ? dz / current : 0;
    const half = distance / 2;
    const rule = group.axisExpansionRule ?? { mode: "centered" as const };
    const fixedSide = rule.fixedSide ?? -1;
    const firstTarget = rule.mode === "centered"
      ? { x: midpoint.x - directionX * half, y: midpoint.y - directionY * half, z: midpoint.z - directionZ * half }
      : fixedSide === -1
        ? { x: firstWorld.x, y: firstWorld.y, z: first.z }
        : { x: secondWorld.x - directionX * distance, y: secondWorld.y - directionY * distance,
          z: second.z - directionZ * distance };
    const secondTarget = rule.mode === "centered"
      ? { x: midpoint.x + directionX * half, y: midpoint.y + directionY * half, z: midpoint.z + directionZ * half }
      : fixedSide === -1
        ? { x: firstWorld.x + directionX * distance, y: firstWorld.y + directionY * distance,
          z: first.z + directionZ * distance }
        : { x: secondWorld.x, y: secondWorld.y, z: second.z };
    this.setJointWorldPosition(first, firstTarget.x, firstTarget.y);
    this.setJointWorldPosition(second, secondTarget.x, secondTarget.y);
    const firstPreviousZ = first.z;
    const secondPreviousZ = second.z;
    first.z = firstTarget.z;
    second.z = secondTarget.z;
    this.translateDescendantDepths(first.id, first.z - firstPreviousZ);
    this.translateDescendantDepths(second.id, second.z - secondPreviousZ);
    if (first.parentJointId === second.parentJointId) {
      first.baseOffset ??= { x: first.x, y: first.y, z: 0 };
      second.baseOffset ??= { x: second.x, y: second.y, z: 0 };
      const restMidpoint = {
        x: (first.baseOffset.x + second.baseOffset.x) / 2,
        y: (first.baseOffset.y + second.baseOffset.y) / 2,
        z: (first.baseOffset.z + second.baseOffset.z) / 2,
      };
      const restDx = second.baseOffset.x - first.baseOffset.x;
      const restDy = second.baseOffset.y - first.baseOffset.y;
      const restDz = second.baseOffset.z - first.baseOffset.z;
      const restDistance = Math.hypot(restDx, restDy, restDz);
      const restDirectionX = restDistance > 1e-9 ? restDx / restDistance : directionX;
      const restDirectionY = restDistance > 1e-9 ? restDy / restDistance : directionY;
      const restDirectionZ = restDistance > 1e-9 ? restDz / restDistance : directionZ;
      if (rule.mode === "centered") {
        first.baseOffset.x = restMidpoint.x - restDirectionX * half;
        first.baseOffset.y = restMidpoint.y - restDirectionY * half;
        first.baseOffset.z = restMidpoint.z - restDirectionZ * half;
        second.baseOffset.x = restMidpoint.x + restDirectionX * half;
        second.baseOffset.y = restMidpoint.y + restDirectionY * half;
        second.baseOffset.z = restMidpoint.z + restDirectionZ * half;
      } else if (fixedSide === -1) {
        second.baseOffset.x = first.baseOffset.x + restDirectionX * distance;
        second.baseOffset.y = first.baseOffset.y + restDirectionY * distance;
        second.baseOffset.z = first.baseOffset.z + restDirectionZ * distance;
      } else {
        first.baseOffset.x = second.baseOffset.x - restDirectionX * distance;
        first.baseOffset.y = second.baseOffset.y - restDirectionY * distance;
        first.baseOffset.z = second.baseOffset.z - restDirectionZ * distance;
      }
      first.baseDistance = Math.hypot(first.baseOffset.x, first.baseOffset.y, first.baseOffset.z);
      second.baseDistance = Math.hypot(second.baseOffset.x, second.baseOffset.y, second.baseOffset.z);
    }
    this.alignDirectConnectionAxes(first.id);
    this.alignDirectConnectionAxes(second.id);
    this.notify();
  }

  /**
   * Resizes a parent-child capsule in pose space. Unlike body-proportion
   * editing, the requested capsule length is the visible current length, so
   * the origin stays fixed even when the child has an existing pose scale.
   */
  private setParentChildCapsuleDistance(originId: string, childId: string, distance: number): void {
    const child = this.getJoint(childId);
    if (child.parentJointId !== originId) return;
    const origin = this.getJoint(originId);
    const originWorld = getJointWorldTransform(this.rig, origin.id);
    const childWorld = getJointWorldTransform(this.rig, child.id);
    const dx = childWorld.x - originWorld.x;
    const dy = childWorld.y - originWorld.y;
    const dz = child.z - origin.z;
    const current = Math.hypot(dx, dy, dz);
    const directionX = current > 1e-9 ? dx / current : 1;
    const directionY = current > 1e-9 ? dy / current : 0;
    const directionZ = current > 1e-9 ? dz / current : 0;
    const previousZ = child.z;
    this.setJointWorldPosition(child, originWorld.x + directionX * distance, originWorld.y + directionY * distance);
    child.z = origin.z + directionZ * distance;
    // Parent anchors (for example an outward shoulder capsule end) make the
    // local joint vector differ from the rendered sphere-centre distance.
    // Rebase to the resolved local vector so repeat edits stay exact.
    child.baseOffset = { x: child.x, y: child.y, z: child.z - origin.z };
    child.baseDistance = Math.hypot(child.baseOffset.x, child.baseOffset.y, child.baseOffset.z);
    child.distancePercent = 100;
    this.translateDescendantDepths(child.id, child.z - previousZ);
    this.alignDirectConnectionAxes(child.id);
    this.notify();
  }

  /** Toggle a derived capsule bridge without changing either member joint. */
  public setPeerGroupVirtualCapsule(peerGroupId: string, enabled: boolean): void {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group || group.jointIds.length !== 2 || group.virtualCapsule === enabled) return;
    group.virtualCapsule = enabled;
    if (enabled) group.virtualCapsuleDisplay ??= "capsule";
    if (enabled) group.interactionMode ??= "capsule";
    if (enabled) group.tubeVisible ??= true;
    if (enabled) group.memberJointsSelectable ??= true;
    this.notify();
  }

  /** Change only how a virtual capsule is drawn; its peer data remains intact. */
  public setPeerGroupVirtualCapsuleDisplay(peerGroupId: string, display: "capsule" | "joints"): void {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group?.virtualCapsule || group.virtualCapsuleDisplay === display) return;
    group.virtualCapsuleDisplay = display;
    this.notify();
  }

  /** Set the preferred selection and transform unit for a virtual capsule. */
  public setPeerGroupInteractionMode(peerGroupId: string, mode: "capsule" | "joints"): void {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group?.virtualCapsule || group.interactionMode === mode) return;
    group.interactionMode = mode;
    this.notify();
  }

  /** Toggle only the bridge of a virtual capsule; member spheres remain body joints. */
  public setPeerGroupTubeVisible(peerGroupId: string, visible: boolean): void {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group?.virtualCapsule || group.tubeVisible === visible) return;
    group.tubeVisible = visible;
    this.notify();
  }

  /** Keep member joints rendered while optionally disabling their canvas selection controls. */
  public setPeerGroupMemberJointsSelectable(peerGroupId: string, selectable: boolean): void {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group?.virtualCapsule || group.memberJointsSelectable === selectable) return;
    group.memberJointsSelectable = selectable;
    this.notify();
  }

  /** Update a renderable capsule derived from a two-member peer band. */
  public setDerivedCapsuleSection(
    peerGroupId: string,
    sectionId: string,
    changes: Partial<Pick<import("./types.ts").DerivedCapsuleSection, "visible" | "offset" | "negativeDistance" | "positiveDistance" | "radius" | "tubeVisible" | "selectionEnabled">>,
  ): void {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    const section = group?.derivedCapsules?.find((candidate) => candidate.id === sectionId);
    if (!section) return;
    if (changes.visible !== undefined) section.visible = changes.visible;
    if (changes.offset) section.offset = { ...changes.offset };
    if (changes.negativeDistance !== undefined && Number.isFinite(changes.negativeDistance)) section.negativeDistance = Math.max(0, changes.negativeDistance);
    if (changes.positiveDistance !== undefined && Number.isFinite(changes.positiveDistance)) section.positiveDistance = Math.max(0, changes.positiveDistance);
    if (changes.radius !== undefined && Number.isFinite(changes.radius)) section.radius = Math.max(1, changes.radius);
    if (changes.tubeVisible !== undefined) section.tubeVisible = changes.tubeVisible;
    if (changes.selectionEnabled !== undefined) section.selectionEnabled = changes.selectionEnabled;
    this.notify();
  }

  /** Return the virtual pivot offset in peer-axis coordinates: X along first-to-second, Y perpendicular. */
  public getPeerCenterOffset(peerGroupId: string): { x: number; y: number } | null {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group?.centerJointId || group.jointIds.length !== 2) return null;
    const first = getJointWorldTransform(this.rig, group.jointIds[0]);
    const second = getJointWorldTransform(this.rig, group.jointIds[1]);
    const center = getJointWorldTransform(this.rig, group.centerJointId);
    const midpoint = getPeerGroupCentroid(this.rig, peerGroupId);
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    const length = Math.hypot(dx, dy);
    const axisX = length > 1e-9 ? dx / length : 1;
    const axisY = length > 1e-9 ? dy / length : 0;
    const offsetX = center.x - midpoint.x;
    const offsetY = center.y - midpoint.y;
    return { x: offsetX * axisX + offsetY * axisY, y: -offsetX * axisY + offsetY * axisX };
  }

  /** Rebase a virtual peer pivot without changing the current pose of its direct children. */
  public setPeerCenterOffset(peerGroupId: string, offsetX: number, offsetY: number): void {
    if (!Number.isFinite(offsetX) || !Number.isFinite(offsetY)) return;
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group?.centerJointId || group.jointIds.length !== 2) return;
    const center = this.getJoint(group.centerJointId);
    const first = getJointWorldTransform(this.rig, group.jointIds[0]);
    const second = getJointWorldTransform(this.rig, group.jointIds[1]);
    const midpoint = getPeerGroupCentroid(this.rig, peerGroupId);
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    const length = Math.hypot(dx, dy);
    const axisX = length > 1e-9 ? dx / length : 1;
    const axisY = length > 1e-9 ? dy / length : 0;
    const children = this.rig.joints.filter((joint) => joint.parentJointId === center.id)
      .map((joint) => ({ joint, world: getJointWorldTransform(this.rig, joint.id) }));
    this.setJointWorldPosition(center, midpoint.x + axisX * offsetX - axisY * offsetY, midpoint.y + axisY * offsetX + axisX * offsetY);
    const centerRotation = getJointWorldTransform(this.rig, center.id).rotation;
    for (const { joint, world } of children) {
      this.setJointWorldPosition(joint, world.x, world.y);
      joint.localRotation = normalizeAngle(world.rotation - centerRotation);
    }
    for (const { joint } of children) this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public moveJointsBy(jointIds: string[], deltaX: number, deltaY: number): void {
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return;
    const roots = this.getSelectionRoots(jointIds);
    const snapshots = roots.map((jointId) => ({
      joint: this.getJoint(jointId),
      world: getJointWorldTransform(this.rig, jointId),
    }));
    for (const { joint, world } of snapshots) {
      this.setJointWorldPosition(joint, world.x + deltaX, world.y + deltaY);
      this.alignDirectConnectionAxes(joint.id);
    }
    this.notify();
  }

  /** Move selected roots along the current camera's screen plane. */
  public moveJointsInCameraPlane(jointIds: string[], screenDeltaX: number, screenDeltaY: number): void {
    if (![screenDeltaX, screenDeltaY].every(Number.isFinite)) return;
    const basis = getCameraBasis(this.rig);
    for (const jointId of this.getSelectionRoots(jointIds)) {
      const joint = this.getJoint(jointId);
      const world = getJointWorldTransform(this.rig, joint.id);
      const scale = getProjectionScale(this.rig, getCameraZ(this.rig, world, joint.z));
      const dx = (basis.right.x * screenDeltaX + basis.up.x * screenDeltaY) / scale;
      const dy = (basis.right.y * screenDeltaX + basis.up.y * screenDeltaY) / scale;
      const dz = (basis.right.z * screenDeltaX + basis.up.z * screenDeltaY) / scale;
      this.translateJointRoot3D(joint, dx, dy, dz);
      this.alignDirectConnectionAxes(joint.id);
    }
    this.notify();
  }

  public moveJointIndependentlyInCameraPlane(jointId: string, screenDeltaX: number, screenDeltaY: number): void {
    const joint = this.getJoint(jointId);
    const children = this.rig.joints.filter((candidate) => candidate.parentJointId === joint.id).map((child) => ({
      child, world: getJointWorldTransform(this.rig, child.id), z: child.z,
    }));
    const basis = getCameraBasis(this.rig);
    const world = getJointWorldTransform(this.rig, joint.id);
    const scale = getProjectionScale(this.rig, getCameraZ(this.rig, world, joint.z));
    this.translateJointRoot3D(joint,
      (basis.right.x * screenDeltaX + basis.up.x * screenDeltaY) / scale,
      (basis.right.y * screenDeltaX + basis.up.y * screenDeltaY) / scale,
      (basis.right.z * screenDeltaX + basis.up.z * screenDeltaY) / scale,
    );
    for (const { child, world: childWorld, z } of children) {
      this.setJointWorldPosition(child, childWorld.x, childWorld.y);
      const deltaZ = z - child.z;
      child.z = z;
      this.translateDescendantDepths(child.id, deltaZ);
      this.alignDirectConnectionAxes(child.id);
    }
    this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  /** Rotate selected connections around the camera-forward axis. */
  public rotateJointsInCameraPlane(jointIds: string[], angleDelta: number): void {
    if (!Number.isFinite(angleDelta) || Math.abs(angleDelta) < 1e-9) return;
    const axis = getCameraBasis(this.rig).forward;
    for (const jointId of [...new Set(jointIds)]) {
      const joint = this.getJoint(jointId);
      if (!joint.parentJointId) continue;
      this.rotateJointSubtree3D(jointId, axis, angleDelta, {
        x: (joint.localRotationX ?? 0) + axis.x * angleDelta,
        y: (joint.localRotationY ?? 0) + axis.y * angleDelta,
        z: joint.localRotation + axis.z * angleDelta,
      });
    }
    this.notify();
  }

  public rotateAxisInCameraPlane(jointId: string, axisId: string, angleDelta: number): void {
    const child = this.findAxisConnectionChild(jointId, axisId);
    if (!child) return;
    this.rotateJointsInCameraPlane([child.id], angleDelta);
  }

  public rotatePeerGroupInCameraPlane(peerGroupId: string, angleDelta: number): void {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group || !Number.isFinite(angleDelta) || Math.abs(angleDelta) < 1e-9) return;
    const pivot = getPeerGroupPivot(this.rig, peerGroupId);
    const pivotZ = group.jointIds.reduce((sum, id) => sum + this.getJoint(id).z, 0) / group.jointIds.length;
    const axis = getCameraBasis(this.rig).forward;
    for (const id of group.jointIds) {
      const joint = this.getJoint(id);
      const world = getJointWorldTransform(this.rig, id);
      const rotated = rotateVectorAroundAxis({ x: world.x - pivot.x, y: world.y - pivot.y, z: joint.z - pivotZ }, axis, angleDelta);
      const previousZ = joint.z;
      this.setJointWorldPosition(joint, pivot.x + rotated.x, pivot.y + rotated.y);
      joint.z = pivotZ + rotated.z;
      this.translateDescendantDepths(joint.id, joint.z - previousZ);
      this.alignDirectConnectionAxes(joint.id);
    }
    this.notify();
  }

  public rotateSelectionInCameraPlane(jointIds: string[], angleDelta: number): void {
    const roots = this.getSelectionRoots(jointIds);
    if (!roots.length || !Number.isFinite(angleDelta) || Math.abs(angleDelta) < 1e-9) return;
    const snapshots = roots.map((id) => {
      const joint = this.getJoint(id);
      return { joint, world: getJointWorldTransform(this.rig, id), z: joint.z };
    });
    const pivot = {
      x: snapshots.reduce((sum, entry) => sum + entry.world.x, 0) / snapshots.length,
      y: snapshots.reduce((sum, entry) => sum + entry.world.y, 0) / snapshots.length,
      z: snapshots.reduce((sum, entry) => sum + entry.z, 0) / snapshots.length,
    };
    const axis = getCameraBasis(this.rig).forward;
    for (const { joint, world, z } of snapshots) {
      const rotated = rotateVectorAroundAxis({ x: world.x - pivot.x, y: world.y - pivot.y, z: z - pivot.z }, axis, angleDelta);
      this.setJointWorldPosition(joint, pivot.x + rotated.x, pivot.y + rotated.y);
      const previousZ = joint.z;
      joint.z = pivot.z + rotated.z;
      this.translateDescendantDepths(joint.id, joint.z - previousZ);
      this.alignDirectConnectionAxes(joint.id);
    }
    this.notify();
  }

  public moveJointsConstrainedBy(jointIds: string[], angleDelta: number, deltaX: number, deltaY: number): void {
    if (![angleDelta, deltaX, deltaY].every(Number.isFinite)) return;
    const radians = angleDelta * Math.PI / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    const joints = [...new Set(jointIds)].map((jointId) => this.getJoint(jointId));
    for (const joint of joints) {
      if (!joint.parentJointId) {
        joint.x += deltaX;
        joint.y += deltaY;
      } else {
        const x = joint.x;
        const y = joint.y;
        joint.x = cosine * x - sine * y;
        joint.y = sine * x + cosine * y;
      }
    }
    for (const joint of joints) this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public rotateJointsAround(jointIds: string[], pivotX: number, pivotY: number, delta: number): void {
    if (!Number.isFinite(delta) || delta === 0) return;
    const radians = delta * Math.PI / 180;
    const snapshots = this.getSelectionRoots(jointIds).map((jointId) => ({
      joint: this.getJoint(jointId),
      world: getJointWorldTransform(this.rig, jointId),
    }));
    for (const { joint, world } of snapshots) {
      const relativeX = world.x - pivotX;
      const relativeY = world.y - pivotY;
      this.setJointWorldPosition(
        joint,
        pivotX + Math.cos(radians) * relativeX - Math.sin(radians) * relativeY,
        pivotY + Math.sin(radians) * relativeX + Math.cos(radians) * relativeY,
      );
      joint.localRotation = normalizeAngle(joint.localRotation + delta);
    }
    for (const { joint } of snapshots) this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public setParentJoint(jointId: string, parentJointId: string | null): void {
    const joint = this.getJoint(jointId);
    if (parentJointId === joint.parentJointId) return;
    if (parentJointId === jointId) throw new Error("A joint cannot be its own parent");
    if (parentJointId && this.isDescendant(parentJointId, jointId)) {
      throw new Error("A descendant cannot become a parent");
    }

    const world = getJointWorldTransform(this.rig, jointId);
    joint.parentJointId = parentJointId ?? undefined;
    // A capsule-end anchor belongs to the previous parent. Reparenting keeps
    // the joint's world pose, but must not carry that endpoint binding onto an
    // unrelated joint.
    delete joint.parentAnchor;
    // A fixed-origin capsule describes a direct hierarchy edge. Reparenting
    // either endpoint removes only the now-invalid derived relationship; the
    // actual joints and their rendered legacy tube remain intact.
    this.rig.peerGroups = this.rig.peerGroups.filter((group) => group.relationship !== "parent-child"
      || !group.jointIds.includes(jointId)
      || (() => {
        const childId = group.jointIds.find((id) => id !== group.originJointId);
        return childId ? this.getJoint(childId).parentJointId === group.originJointId : false;
      })());
    this.setJointWorldPosition(joint, world.x, world.y);
    const parentRotation = parentJointId
      ? getJointWorldTransform(this.rig, parentJointId).rotation
      : 0;
    joint.localRotation = normalizeAngle(world.rotation - parentRotation);
    this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public getValidParents(jointId: string): string[] {
    this.getJoint(jointId);
    return this.rig.joints
      .filter((candidate) => candidate.id !== jointId && !this.isDescendant(candidate.id, jointId))
      .map((candidate) => candidate.id);
  }

  /** Insert a virtual parent for two peer joints without changing their world pose. */
  public addPeerCenter(peerGroupId: string): string | null {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group || group.centerJointId || group.jointIds.length !== 2) return null;
    const members = group.jointIds.map((id) => this.getJoint(id));
    if (members[0].parentJointId !== members[1].parentJointId) return null;
    const parentId = members[0].parentJointId;
    const snapshots = members.map((joint) => ({ joint, world: getJointWorldTransform(this.rig, joint.id) }));
    const baseId = `${group.id}-center`;
    let id = baseId;
    let suffix = 2;
    while (this.rig.joints.some((joint) => joint.id === id)) id = `${baseId}-${suffix++}`;
    const center: Rig["joints"][number] = { id, parentJointId: parentId, groupId: members[0].groupId, x: 0, y: 0, z: 0, localRotation: 0, isVirtual: true, radius: 8, axes: [], renderOrder: 0, guideVisible: true, bodyVisible: false };
    this.rig.joints.push(center);
    normalizeBodyViewProfiles(this.rig);
    this.setJointWorldPosition(center, (snapshots[0].world.x + snapshots[1].world.x) / 2, (snapshots[0].world.y + snapshots[1].world.y) / 2);
    const rotation = getJointWorldTransform(this.rig, center.id).rotation;
    for (const { joint, world } of snapshots) {
      if (parentId && !joint.axisReferenceJointId && joint.axes.some((axis) => axis.alignment)) joint.axisReferenceJointId = parentId;
      joint.parentJointId = id;
      this.setJointWorldPosition(joint, world.x, world.y);
      joint.localRotation = normalizeAngle(world.rotation - rotation);
    }
    group.centerJointId = id;
    for (const joint of members) this.alignDirectConnectionAxes(joint.id);
    this.notify();
    return id;
  }

  public rotateChildAroundParent(jointId: string, worldAngle: number): void {
    const joint = this.getJoint(jointId);
    if (!joint.parentJointId) return;
    const parent = getJointParentWorldTransform(this.rig, joint.id);
    if (!parent) return;
    const current = getJointWorldTransform(this.rig, jointId);
    const currentAngle = Math.atan2(current.y - parent.y, current.x - parent.x) * 180 / Math.PI;
    const delta = worldAngle - currentAngle;
    const radians = (delta * Math.PI) / 180;
    const relativeX = current.x - parent.x;
    const relativeY = current.y - parent.y;
    const x = parent.x + Math.cos(radians) * relativeX - Math.sin(radians) * relativeY;
    const y = parent.y + Math.sin(radians) * relativeX + Math.cos(radians) * relativeY;
    this.setJointWorldPosition(joint, x, y);
    joint.localRotation = normalizeAngle(joint.localRotation + delta);
    this.rotateSharedParentAxes(joint.parentJointId, jointId, delta);
    this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public rotatePeerGroup(peerGroupId: string, worldAngle: number): void {
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group) throw new Error(`Unknown peer group: ${peerGroupId}`);
    const pivot = getPeerGroupPivot(this.rig, peerGroupId);
    const first = getJointWorldTransform(this.rig, group.jointIds[0]);
    const currentAngle = Math.atan2(first.y - pivot.y, first.x - pivot.x) * 180 / Math.PI;
    const delta = normalizeSignedAngle(worldAngle - currentAngle);
    if (Math.abs(delta) < 1e-9) return;
    if (group.centerJointId && group.jointIds.every((id) => this.isDescendant(id, group.centerJointId!))) {
      const center = this.getJoint(group.centerJointId);
      center.localRotation = normalizeAngle(center.localRotation + delta);
      for (const id of group.jointIds) this.alignDirectConnectionAxes(id);
      this.notify();
      return;
    }
    const radians = (delta * Math.PI) / 180;
    const snapshots = group.jointIds.map((id) => ({ joint: this.getJoint(id), world: getJointWorldTransform(this.rig, id) }));
    for (const { joint, world } of snapshots) {
      const relativeX = world.x - pivot.x;
      const relativeY = world.y - pivot.y;
      this.setJointWorldPosition(joint,
        pivot.x + Math.cos(radians) * relativeX - Math.sin(radians) * relativeY,
        pivot.y + Math.sin(radians) * relativeX + Math.cos(radians) * relativeY,
      );
      joint.localRotation = normalizeAngle(joint.localRotation + delta);
    }
    for (const { joint } of snapshots) this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public getFaceRotationAngle(faceId: string): number | null {
    const target = this.getFaceRotationTarget(faceId);
    if (!target) return null;
    if (target.type === "child") {
      const parent = getJointParentWorldTransform(this.rig, target.childJointId);
      if (!parent) return null;
      const child = getJointWorldTransform(this.rig, target.childJointId);
      return normalizeAngle(Math.atan2(child.y - parent.y, child.x - parent.x) * 180 / Math.PI);
    }
    const pivot = getPeerGroupPivot(this.rig, target.peerGroupId);
    const joint = getJointWorldTransform(this.rig, target.referenceJointId);
    return normalizeAngle(Math.atan2(joint.y - pivot.y, joint.x - pivot.x) * 180 / Math.PI);
  }

  public rotateFace(faceId: string, worldAngle: number): void {
    const target = this.getFaceRotationTarget(faceId);
    if (!target) return;
    if (target.type === "child") {
      this.rotateChildAroundParent(target.childJointId, worldAngle);
    } else {
      this.rotatePeerGroup(target.peerGroupId, worldAngle);
    }
  }

  public getGlobalRotation(): number {
    return this.getJoint("scene-root").localRotation;
  }

  public setGlobalRotation(angle: number): void {
    if (!Number.isFinite(angle)) return;
    if (!Number.isFinite(angle)) return;
    this.getJoint("scene-root").localRotation = normalizeAngle(angle);
    this.notify();
    this.notify();
  }

  public getGlobalAxisRotation(axis: "x" | "y" | "z"): number {
    return this.rig.worldRotation?.[axis] ?? 0;
  }

  public setGlobalAxisRotation(axis: "x" | "y" | "z", angle: number): void {
    if (!Number.isFinite(angle)) return;
    this.rig.worldRotation ??= { x: 0, y: 0, z: 0 };
    this.rig.worldRotation[axis] = angle;
    this.notify();
  }

  public setJointRadius(jointId: string, radius: number): void {
    if (!Number.isFinite(radius) || radius <= 0) return;
    this.getJoint(jointId).radius = radius;
    this.notify();
  }

  public setJointSurfaceScale(jointId: string, axis: "x" | "y" | "z", value: number): void {
    if (!Number.isFinite(value) || value <= 0) return;
    const joint = this.getJoint(jointId);
    joint.surfaceScale ??= { x: 1, y: 1, z: 1 };
    joint.surfaceScale[axis] = value;
    this.notify();
  }

  public setJointCapsuleFlatAxis(jointId: string, axis: "x" | "y" | "z", enabled: boolean): void {
    const joint = this.getJoint(jointId);
    const axes = new Set(joint.capsuleFlatAxes ?? []);
    const anchorsChild = this.rig.joints.some((candidate) => candidate.parentJointId === joint.id
      && candidate.parentAnchor?.type === "capsule-end");
    if (anchorsChild && (!enabled || !axes.has(axis))) return;
    if (enabled) { if (axes.size >= 2) return; axes.add(axis); } else axes.delete(axis);
    joint.capsuleFlatAxes = [...axes];
    joint.capsuleFlatLengths ??= {};
    joint.capsuleFlatLengths[axis] ??= joint.radius;
    joint.capsuleAxisExpansionRules ??= {};
    if (enabled) joint.capsuleAxisExpansionRules[axis] ??= { mode: "centered" };
    else delete joint.capsuleAxisExpansionRules[axis];
    this.notify();
  }

  public setJointCapsuleFlatLength(jointId: string, axis: "x" | "y" | "z", value: number): void {
    if (!Number.isFinite(value) || value < 0) return;
    const joint = this.getJoint(jointId);
    joint.capsuleFlatLengths ??= {};
    joint.capsuleFlatLengths[axis] = value;
    this.alignOutgoingConnectionAxes(joint.id);
    this.notify();
  }

  public setJointSideRadius(jointId: string, radius: number): void {
    if (!Number.isFinite(radius) || radius <= 0) return;
    this.getJoint(jointId).sideRadius = radius;
    this.notify();
  }

  public setJointZ(jointId: string, z: number): void {
    if (!Number.isFinite(z)) return;
    this.getJoint(jointId).z = z;
    this.notify();
  }

  /**
   * Adjust face-frame children in head-local coordinates. This is intentionally
   * narrower than the generic world-position editor: the head workspace needs
   * symmetric, pose-stable controls for its cheek, jaw, and nasal landmarks.
   */
  public setFaceFrameJointPositions(
    positions: Record<string, Partial<{ x: number; y: number; headZ: number; radius: number }>>,
    skullRadius?: number,
  ): void {
    const head = this.rig.joints.find((joint) => joint.id === "head");
    const frame = this.rig.joints.find((joint) => joint.id === "face-frame");
    if (!head || !frame) return;
    let changed = false;
    if (skullRadius !== undefined) {
      const skull = this.rig.artShapes?.find((shape) => shape.id === "head-base" && shape.kind === "sphere");
      if (!skull || !Number.isFinite(skullRadius) || skullRadius <= 0) return;
      skull.radius = skullRadius;
      changed = true;
    }
    for (const [jointId, position] of Object.entries(positions)) {
      const joint = this.rig.joints.find((candidate) => candidate.id === jointId);
      if (!joint || joint.parentJointId !== frame.id) continue;
      // The nasal-root remains an independently editable cranial node. Skull
      // attachment nodes are fitted below: their entered coordinates are a
      // preferred contact direction, not an unconstrained final position.
      if (joint.id === "face-profile-nasal-root") {
        const headShape = (this.rig.artShapes ?? []).find((shape) => shape.id === "head-base"
          && shape.kind === "sphere");
        const centerOffsetY = headShape?.vertices[0]?.source === "joint-center"
          ? headShape.vertices[0].offsetY : 0;
        const radius = headShape?.radius ?? DEFAULT_HEAD_SPHERE_RADIUS;
        const x = position.x ?? joint.x;
        const y = frame.y + (position.y ?? joint.y) - (centerOffsetY ?? 0);
        const z = position.headZ ?? joint.z - head.z;
        if (Math.hypot(x, y, z) + (position.radius ?? joint.radius) > radius + 1e-7) continue;
      }
      if (position.x !== undefined && Number.isFinite(position.x)) {
        joint.x = position.x;
        joint.baseOffset = { ...(joint.baseOffset ?? { x: joint.x, y: joint.y, z: joint.z - frame.z }), x: joint.x };
        changed = true;
      }
      if (position.y !== undefined && Number.isFinite(position.y)) {
        joint.y = position.y;
        joint.baseOffset = { ...(joint.baseOffset ?? { x: joint.x, y: joint.y, z: joint.z - frame.z }), y: joint.y };
        changed = true;
      }
      if (position.headZ !== undefined && Number.isFinite(position.headZ)) {
        joint.z = head.z + position.headZ;
        joint.baseZ = joint.z;
        joint.baseOffset = { ...(joint.baseOffset ?? { x: joint.x, y: joint.y, z: 0 }), z: joint.z - frame.z };
        changed = true;
      }
      if (position.radius !== undefined && Number.isFinite(position.radius) && position.radius > 0) {
        joint.radius = position.radius;
        changed = true;
      }
    }
    const updatesSkullConnection = skullRadius !== undefined || Object.keys(positions).some((jointId) => [
      "face-front-left-jaw", "face-front-right-jaw",
      "face-front-left-skull-attach", "face-front-right-skull-attach",
    ].includes(jointId));
    if (updatesSkullConnection && this.fitSkullJawAttachmentsToTangent()) changed = true;
    if (changed) this.notify();
  }

  /**
   * Place each hidden skull attachment sphere on the internal tangent of the
   * head sphere and its jaw sphere. The attachment's current coordinate is a
   * style direction: it selects one valid tangent from the circle of possible
   * tangent planes, while the resulting tube always shares the skull's outer
   * tangent plane and therefore cannot introduce a silhouette kink.
   */
  private fitSkullJawAttachmentsToTangent(): boolean {
    const head = this.rig.joints.find((joint) => joint.id === "head");
    const frame = this.rig.joints.find((joint) => joint.id === "face-frame");
    const headShape = (this.rig.artShapes ?? []).find((shape) => shape.id === "head-base" && shape.kind === "sphere");
    if (!head || !frame || !headShape) return false;
    const centerOffsetY = headShape.vertices[0]?.source === "joint-center"
      ? headShape.vertices[0].offsetY : 0;
    const skullRadius = headShape.radius ?? DEFAULT_HEAD_SPHERE_RADIUS;
    let changed = false;
    for (const side of ["left", "right"] as const) {
      const attachment = this.rig.joints.find((joint) => joint.id === `face-front-${side}-skull-attach`);
      const jaw = this.rig.joints.find((joint) => joint.id === `face-front-${side}-jaw`);
      if (!attachment || !jaw || attachment.parentJointId !== frame.id || jaw.parentJointId !== frame.id) continue;
      let jawVector = {
        x: jaw.x,
        y: frame.y + jaw.y - centerOffsetY,
        z: jaw.z - head.z,
      };
      let jawDistance = Math.hypot(jawVector.x, jawVector.y, jawVector.z);
      const minimumTangentDistance = Math.abs(skullRadius - jaw.radius) + 1e-5;
      // A sphere completely inside the skull has no external common tangent.
      // Keep the editable jaw frame viable by moving only this impossible
      // configuration to the nearest valid external-tangent position.
      if (jawDistance < minimumTangentDistance) {
        const fallback = {
          x: attachment.x,
          y: frame.y + attachment.y - centerOffsetY,
          z: attachment.z - head.z,
        };
        const fallbackLength = Math.hypot(fallback.x, fallback.y, fallback.z);
        const direction = jawDistance > 1e-8
          ? { x: jawVector.x / jawDistance, y: jawVector.y / jawDistance, z: jawVector.z / jawDistance }
          : fallbackLength > 1e-8
            ? { x: fallback.x / fallbackLength, y: fallback.y / fallbackLength, z: fallback.z / fallbackLength }
            : { x: side === "left" ? -1 : 1, y: 0, z: 0 };
        jawVector = {
          x: direction.x * minimumTangentDistance,
          y: direction.y * minimumTangentDistance,
          z: direction.z * minimumTangentDistance,
        };
        jawDistance = minimumTangentDistance;
        jaw.x = jawVector.x;
        jaw.y = jawVector.y - frame.y + centerOffsetY;
        jaw.z = head.z + jawVector.z;
        jaw.baseZ = jaw.z;
        jaw.baseOffset = { x: jaw.x, y: jaw.y, z: jaw.z - frame.z };
        changed = true;
      }
      const cosine = (skullRadius - jaw.radius) / jawDistance;
      if (Math.abs(cosine) >= 1 - 1e-8) continue;
      const jawDirection = {
        x: jawVector.x / jawDistance,
        y: jawVector.y / jawDistance,
        z: jawVector.z / jawDistance,
      };
      const requested = {
        x: attachment.x,
        y: frame.y + attachment.y - centerOffsetY,
        z: attachment.z - head.z,
      };
      const requestedLength = Math.hypot(requested.x, requested.y, requested.z);
      const requestedDirection = requestedLength > 1e-8
        ? { x: requested.x / requestedLength, y: requested.y / requestedLength, z: requested.z / requestedLength }
        : { x: side === "left" ? -1 : 1, y: 0, z: 0 };
      const projection = requestedDirection.x * jawDirection.x
        + requestedDirection.y * jawDirection.y + requestedDirection.z * jawDirection.z;
      let tangentDirection = {
        x: requestedDirection.x - jawDirection.x * projection,
        y: requestedDirection.y - jawDirection.y * projection,
        z: requestedDirection.z - jawDirection.z * projection,
      };
      let tangentLength = Math.hypot(tangentDirection.x, tangentDirection.y, tangentDirection.z);
      if (tangentLength <= 1e-8) {
        tangentDirection = { x: -jawDirection.y, y: jawDirection.x, z: 0 };
        tangentLength = Math.hypot(tangentDirection.x, tangentDirection.y);
        if (tangentLength <= 1e-8) {
          tangentDirection = { x: 1, y: 0, z: 0 };
          tangentLength = 1;
        }
      }
      const radial = Math.sqrt(1 - cosine * cosine);
      const normal = {
        x: jawDirection.x * cosine + tangentDirection.x / tangentLength * radial,
        y: jawDirection.y * cosine + tangentDirection.y / tangentLength * radial,
        z: jawDirection.z * cosine + tangentDirection.z / tangentLength * radial,
      };
      const attachmentDistance = Math.max(0, skullRadius - attachment.radius);
      const next = {
        x: normal.x * attachmentDistance,
        y: normal.y * attachmentDistance - frame.y + centerOffsetY,
        z: head.z + normal.z * attachmentDistance,
      };
      if (Math.abs(attachment.x - next.x) > 1e-8 || Math.abs(attachment.y - next.y) > 1e-8
        || Math.abs(attachment.z - next.z) > 1e-8) {
        attachment.x = next.x;
        attachment.y = next.y;
        attachment.z = next.z;
        attachment.baseZ = next.z;
        attachment.baseOffset = { x: next.x, y: next.y, z: next.z - frame.z };
        changed = true;
      }
    }
    return changed;
  }

  /** Fit all editable lower-face and nasal frame nodes to the current skull sphere. */
  public resetFaceFrame(): void {
    const head = this.rig.joints.find((joint) => joint.id === "head");
    const frame = this.rig.joints.find((joint) => joint.id === "face-frame");
    if (!head || !frame) return;
    const headShape = (this.rig.artShapes ?? []).find((shape) => shape.id === "head-base" && shape.kind === "sphere");
    const headRadius = headShape?.radius ?? DEFAULT_HEAD_SPHERE_RADIUS;
    const headCenterOffsetY = headShape?.vertices[0]?.source === "joint-center"
      ? headShape.vertices[0].offsetY : DEFAULT_HEAD_VERTICAL_OFFSET;
    const scale = headRadius / DEFAULT_HEAD_SPHERE_RADIUS;
    const defaults = [
      ...createDefaultFaceProfileJoints(head.z),
      ...createDefaultFaceFrontJoints(head.z),
      ...createDefaultFaceCheekJoints(head.z),
      ...createDefaultFaceSkullJawAttachJoints(head.z),
    ];
    let changed = false;
    for (const defaultJoint of defaults) {
      const joint = this.rig.joints.find((candidate) => candidate.id === defaultJoint.id);
      if (!joint || joint.parentJointId !== frame.id) continue;
      // The stock frame was authored with face-frame and head-base both at
      // DEFAULT_HEAD_VERTICAL_OFFSET, so defaultJoint.y is its skull-local Y.
      joint.x = defaultJoint.x * scale;
      joint.y = headCenterOffsetY - frame.y + defaultJoint.y * scale;
      joint.z = head.z + (defaultJoint.z - head.z) * scale;
      joint.baseZ = joint.z;
      joint.baseOffset = { x: joint.x, y: joint.y, z: joint.z - frame.z };
      joint.radius = defaultJoint.radius * scale;
      changed = true;
    }
    if (this.fitSkullJawAttachmentsToTangent()) changed = true;
    if (changed) this.notify();
  }

  /** Replace body-type depth while retaining the pose offset from the previous body type. */
  public setJointBaseZ(jointId: string, z: number, legacyBaseZ = this.getJoint(jointId).z): void {
    if (!Number.isFinite(z) || !Number.isFinite(legacyBaseZ)) return;
    const joint = this.getJoint(jointId);
    const poseOffset = joint.z - (joint.baseZ ?? legacyBaseZ);
    joint.baseZ = z;
    joint.z = z + poseOffset;
    const parent = joint.parentJointId ? this.getJoint(joint.parentJointId) : null;
    joint.baseOffset ??= { x: joint.x, y: joint.y, z: 0 };
    joint.baseOffset.z = z - (parent?.baseZ ?? parent?.z ?? 0);
    this.notify();
  }

  /** Make the current visible shape the body's neutral pose without moving any joint. */
  public rebaseCurrentPoseAsBodyRest(): void {
    const snapshots = this.rig.joints.map((joint) => {
      const world = getJointWorldTransform(this.rig, joint.id);
      return { joint, x: world.x, y: world.y, z: joint.z };
    });
    for (const { joint } of snapshots) {
      joint.localRotation = 0;
      joint.localRotationX = 0;
      joint.localRotationY = 0;
    }
    for (const entry of snapshots) {
      this.setJointWorldPosition(entry.joint, entry.x, entry.y);
      entry.joint.z = entry.z;
      const parent = entry.joint.parentJointId ? this.getJoint(entry.joint.parentJointId) : null;
      entry.joint.baseOffset = { x: entry.joint.x, y: entry.joint.y, z: entry.joint.z - (parent?.z ?? 0) };
      entry.joint.baseDistance = Math.hypot(entry.joint.x, entry.joint.y);
      entry.joint.distancePercent = 100;
      entry.joint.baseZ = entry.joint.z;
    }
    for (const { joint } of snapshots) this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public setJointAxisRotation(jointId: string, axis: "x" | "y" | "z", angle: number): void {
    if (!Number.isFinite(angle)) return;
    const joint = this.getJoint(jointId);
    const normalized = normalizeAngle(angle);
    const previous = axis === "x" ? joint.localRotationX ?? 0
      : axis === "y" ? joint.localRotationY ?? 0 : joint.localRotation;
    const delta = ((normalized - previous + 540) % 360) - 180;
    if (Math.abs(delta) < 1e-9) return;
    const parent = joint.parentJointId ? getJointParentWorldTransform(this.rig, joint.id) : null;
    const parentAngle = parent?.rotation ?? 0;
    const radians = parentAngle * Math.PI / 180;
    const modelAxis = axis === "x" ? { x: Math.cos(radians), y: Math.sin(radians), z: 0 }
      : axis === "y" ? { x: -Math.sin(radians), y: Math.cos(radians), z: 0 }
        : { x: 0, y: 0, z: 1 };
    this.rotateJointSubtree3D(jointId, modelAxis, delta, {
      x: axis === "x" ? normalized : joint.localRotationX ?? 0,
      y: axis === "y" ? normalized : joint.localRotationY ?? 0,
      z: axis === "z" ? normalized : joint.localRotation,
    });
    this.notify();
  }

  /** Rotate a joint's incoming parent connection and carry its entire child subtree with it. */
  private rotateJointSubtree3D(
    jointId: string,
    axis: { x: number; y: number; z: number },
    angleDelta: number,
    rotations: { x: number; y: number; z: number },
  ): void {
    const joint = this.getJoint(jointId);
    const parent = joint.parentJointId ? getJointParentWorldTransform(this.rig, joint.id) : null;
    const jointWorld = getJointWorldTransform(this.rig, joint.id);
    const parentJoint = joint.parentJointId ? this.getJoint(joint.parentJointId) : null;
    const pivot = parent
      ? { x: parent.x, y: parent.y, z: parentJoint?.z ?? joint.z }
      : { x: jointWorld.x, y: jointWorld.y, z: joint.z };
    const moving: Rig["joints"] = [];
    const visit = (id: string, includeSelf: boolean) => {
      if (includeSelf) moving.push(this.getJoint(id));
      for (const child of this.rig.joints.filter((candidate) => candidate.parentJointId === id)) visit(child.id, true);
    };
    visit(joint.id, Boolean(parent));
    const snapshots = moving.map((entry) => {
      const world = getJointWorldTransform(this.rig, entry.id);
      const relative = { x: world.x - pivot.x, y: world.y - pivot.y, z: entry.z - pivot.z };
      const rotated = rotateVectorAroundAxis(relative, axis, angleDelta);
      return { joint: entry, x: pivot.x + rotated.x, y: pivot.y + rotated.y, z: pivot.z + rotated.z };
    });

    joint.localRotationX = normalizeAngle(rotations.x);
    joint.localRotationY = normalizeAngle(rotations.y);
    joint.localRotation = normalizeAngle(rotations.z);
    for (const entry of snapshots) {
      this.setJointWorldPosition(entry.joint, entry.x, entry.y);
      entry.joint.z = entry.z;
    }
    for (const entry of snapshots) this.alignDirectConnectionAxes(entry.joint.id);
  }

  public setProjectionStrength(strength: number): void {
    if (!Number.isFinite(strength)) return;
    this.rig.projectionStrength = Math.min(100, Math.max(0, strength));
    this.notify();
  }

  public setOutputPivot(mode: "auto" | "manual", x = 300, y = 700, jointId?: string): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (jointId && !this.rig.joints.some((joint) => joint.id === jointId)) return;
    this.rig.outputPivot = { mode, space: "output-canvas", x, y, ...(jointId ? { jointId } : {}) };
    this.notify();
  }

  public setPerspectiveEnabled(enabled: boolean): void {
    this.rig.perspectiveEnabled = enabled;
    this.notify();
  }

  public setViewYRotation(angle: number): void {
    if (!Number.isFinite(angle)) return;
    this.rig.viewYRotation = Math.min(180, Math.max(-180, angle));
    this.notify();
  }

  public applyJointPose(
    jointId: string,
    pose: { x: number; y: number; localRotation: number; axes: Record<string, number>; z?: number;
      distancePercent?: number; localRotationX?: number; localRotationY?: number },
  ): void {
    const joint = this.getJoint(jointId);
    joint.x = pose.x;
    joint.y = pose.y;
    joint.localRotation = normalizeAngle(pose.localRotation);
    joint.localRotationX = normalizeAngle(pose.localRotationX ?? 0);
    joint.localRotationY = normalizeAngle(pose.localRotationY ?? 0);
    if (Number.isFinite(pose.z)) joint.z = pose.z!;
    if (Number.isFinite(pose.distancePercent) && pose.distancePercent! >= 0 && joint.parentJointId) {
      joint.distancePercent = pose.distancePercent!;
    }
    for (const axis of joint.axes) {
      const angle = pose.axes[axis.id];
      if (Number.isFinite(angle)) axis.angle = normalizeAngle(angle);
    }
    this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public applyJointProportions(
    jointId: string,
    proportions: { x: number; y: number; radius: number; bodyRadius?: number; sideRadius?: number },
  ): void {
    const joint = this.getJoint(jointId);
    if (joint.parentJointId) {
      const baseDistance = Math.hypot(proportions.x, proportions.y);
      const current = Math.hypot(joint.x, joint.y);
      const directionX = current > 1e-9 ? joint.x / current : proportions.x / Math.max(baseDistance, 1e-9);
      const directionY = current > 1e-9 ? joint.y / current : proportions.y / Math.max(baseDistance, 1e-9);
      const percent = this.getJointDistancePercent(joint.id);
      joint.baseDistance = baseDistance;
      joint.x = directionX * baseDistance * percent / 100;
      joint.y = directionY * baseDistance * percent / 100;
    } else {
      joint.x = proportions.x;
      joint.y = proportions.y;
    }
    if (Number.isFinite(proportions.radius) && proportions.radius > 0) joint.radius = proportions.radius;
    if (proportions.sideRadius === undefined) delete joint.sideRadius;
    else if (Number.isFinite(proportions.sideRadius) && proportions.sideRadius > 0) {
      joint.sideRadius = proportions.sideRadius;
    }
    if (proportions.bodyRadius === undefined) delete joint.bodyRadius;
    else if (proportions.bodyRadius > 0) joint.bodyRadius = proportions.bodyRadius;
    this.alignDirectConnectionAxes(joint.id);
    this.notify();
  }

  public applyColors(colors: {
    defaultColor: string;
    palette: Rig["palette"];
    joints: Record<string, { color?: string; paletteId?: string } | null>;
    faces: Record<string, { color?: string; paletteId?: string } | null>;
  }): void {
    if (isHexColor(colors.defaultColor)) this.rig.defaultColor = colors.defaultColor;
    const seenPaletteIds = new Set<string>();
    const palette = colors.palette.filter((entry) => entry.id.trim()
      && isHexColor(entry.color) && !seenPaletteIds.has(entry.id) && (seenPaletteIds.add(entry.id), true));
    if (palette.length > 0) this.rig.palette = palette.map((entry) => ({ ...entry }));
    for (const joint of this.rig.joints) {
      const assignment = colors.joints[joint.id];
      if (assignment === null) {
        delete joint.color;
        delete joint.paletteId;
      } else if (assignment) {
        if (isHexColor(assignment.color ?? "")) joint.color = assignment.color;
        else delete joint.color;
        if (assignment.paletteId && this.rig.palette.some((entry) => entry.id === assignment.paletteId)) joint.paletteId = assignment.paletteId;
        else delete joint.paletteId;
      }
    }
    for (const face of this.rig.faces) {
      const assignment = colors.faces[face.id];
      if (assignment === null) {
        delete face.color;
        delete face.paletteId;
      } else if (assignment) {
        if (isHexColor(assignment.color ?? "")) face.color = assignment.color;
        else delete face.color;
        if (assignment.paletteId && this.rig.palette.some((entry) => entry.id === assignment.paletteId)) face.paletteId = assignment.paletteId;
        else delete face.paletteId;
      }
    }
    this.notify();
  }

  public setJointBodyVisible(jointId: string, visible: boolean): void {
    this.setJointsBodyVisible([jointId], visible);
  }

  public setJointsBodyVisible(jointIds: string[], visible: boolean): void {
    const ids = [...new Set(jointIds)];
    if (!ids.length) return;
    for (const jointId of ids) this.getJoint(jointId).bodyVisible = visible;
    this.notify();
  }

  public setJointsOutlineVisible(jointIds: string[], visible: boolean): void {
    const ids = [...new Set(jointIds)];
    if (!ids.length) return;
    for (const jointId of ids) this.getJoint(jointId).outlineVisible = visible;
    this.notify();
  }

  public setJointsFaceExtensionEnabled(jointIds: string[], enabled: boolean): void {
    const ids = [...new Set(jointIds)];
    if (!ids.length) return;
    for (const jointId of ids) this.getJoint(jointId).faceExtensionEnabled = enabled;
    this.notify();
  }

  public setJointColor(jointId: string, color: string): void {
    if (!isHexColor(color)) return;
    const joint = this.getJoint(jointId);
    joint.color = color;
    delete joint.paletteId;
    this.notify();
  }

  public clearJointColor(jointId: string): void {
    const joint = this.getJoint(jointId);
    delete joint.color;
    delete joint.paletteId;
    this.notify();
  }

  public setJointRenderOrder(jointId: string, order: number): void {
    if (!Number.isFinite(order)) return;
    this.getJoint(jointId).renderOrder = clampLayerValue(order);
    this.notify();
  }

  public setFaceOrderOffset(faceId: string, orderOffset: number): void {
    if (!Number.isFinite(orderOffset)) return;
    this.getFace(faceId).orderOffset = clampLayerValue(orderOffset);
    this.notify();
  }

  public getFaceLayerOrder(faceId: string): number {
    const face = this.getFace(faceId);
    if (face.layerOrder !== undefined) return face.layerOrder;
    const jointIds = getFaceJointIds(this.rig, face);
    const total = jointIds.reduce((sum, jointId) => sum + this.getJoint(jointId).renderOrder, 0);
    return total / Math.max(jointIds.length, 1) + face.orderOffset;
  }

  public setFaceLayerOrder(faceId: string, layerOrder: number): void {
    if (!Number.isFinite(layerOrder)) return;
    this.getFace(faceId).layerOrder = clampLayerValue(layerOrder);
    this.notify();
  }

  public addLayerGroup(name: string): string | null {
    const trimmedName = name.trim();
    if (!trimmedName) return null;
    let index = this.rig.groups.length + 1;
    let id = `group-${index}`;
    while (this.rig.groups.some((group) => group.id === id)) {
      index += 1;
      id = `group-${index}`;
    }
    const highestOrder = this.rig.groups.reduce((highest, group) => Math.max(highest, group.order), 0);
    this.rig.groups.push({ id, name: trimmedName, visible: true, order: highestOrder + 10 });
    this.notify();
    return id;
  }

  public setLayerGroupVisibility(groupId: string, visible: boolean): void {
    const group = this.getLayerGroup(groupId);
    group.visible = visible;
    this.notify();
  }

  public setLayerGroupOrder(groupId: string, order: number): void {
    if (!Number.isFinite(order)) return;
    this.getLayerGroup(groupId).order = clampLayerValue(order);
    this.notify();
  }

  /** Reorder group offsets without changing the individual item layers. */
  public moveLayerGroupInStack(groupId: string, direction: -1 | 1, toEnd: boolean): void {
    const groups = [...this.rig.groups].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const index = groups.findIndex((group) => group.id === groupId);
    if (index < 0 || (direction > 0 ? index === groups.length - 1 : index === 0)) return;
    const [target] = groups.splice(index, 1);
    const insertion = toEnd ? (direction > 0 ? groups.length : 0) : index + direction;
    const previous = groups[insertion - 1];
    const next = groups[insertion];
    const boundaryBlocked = (!previous && next.order <= -999) || (!next && previous.order >= 999);
    if ((!previous || !next || previous.order < next.order) && !boundaryBlocked) {
      const order = !previous ? Math.max(-999, next.order - 1) : !next ? Math.min(999, previous.order + 1) : (previous.order + next.order) / 2;
      target.order = order;
    } else {
      const tiedOrder = previous?.order ?? next.order;
      let first = insertion;
      let last = insertion - 1;
      while (first > 0 && groups[first - 1].order === tiedOrder) first--;
      while (last + 1 < groups.length && groups[last + 1].order === tiedOrder) last++;
      const tied = groups.slice(first, last + 1);
      tied.splice(insertion - first, 0, target);
      const lower = Math.max(-999, groups[first - 1]?.order ?? -999, tiedOrder - 0.5);
      const upper = Math.min(999, groups[last + 1]?.order ?? 999, tiedOrder + 0.5);
      if (upper - lower < 1e-8) return;
      tied.forEach((group, position) => { group.order = lower + (upper - lower) * (position + 1) / (tied.length + 1); });
    }
    this.notify();
  }

  public bringJointsToFront(jointIds: string[]): void {
    const ids = new Set(jointIds);
    const selected = [...ids].map((jointId) => this.getJoint(jointId));
    if (selected.length === 0) return;
    const highestOtherOrder = Math.max(0, ...this.getBodyStackEntries()
      .filter((entry) => entry.type !== "joint" || !ids.has(entry.id))
      .map((entry) => entry.order));
    if (selected.every((joint) => this.getJointStackOrder(joint) > highestOtherOrder)) return;
    selected
      .sort((first, second) => this.getJointStackOrder(first) - this.getJointStackOrder(second))
      .forEach((joint, index) => this.setJointStackOrder(joint, highestOtherOrder + index + 1));
    this.notify();
  }

  /** Move one visible item to an exact position in the rendered body stack. */
  public moveBodyItemInStack(type: "joint" | "face" | "shape", id: string, direction: -1 | 1, toEnd: boolean): void {
    const visible = (groupId: string | undefined) => !groupId || this.getLayerGroup(groupId).visible;
    const itemGroupId = (entry: { type: "joint" | "face" | "shape"; id: string }) => entry.type === "joint"
      ? this.getJoint(entry.id).groupId : entry.type === "face" ? this.getFace(entry.id).groupId : this.getArtShape(entry.id).groupId;
    const entries = this.getBodyStackEntries().filter((entry) => visible(
      itemGroupId(entry),
    )).sort((a, b) => a.order - b.order || `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`));
    const index = entries.findIndex((entry) => entry.type === type && entry.id === id);
    if (index < 0 || (direction > 0 ? index === entries.length - 1 : index === 0)) return;
    const [target] = entries.splice(index, 1);
    const insertion = toEnd ? (direction > 0 ? entries.length : 0) : index + direction;
    const previous = entries[insertion - 1];
    const next = entries[insertion];
    const groupOrder = (entry: typeof target) => this.getGroupStackOrder(
      itemGroupId(entry),
    );
    const assignments: Array<{ entry: typeof target; order: number }> = [];
    const assign = (entry: typeof target, order: number) => {
      assignments.push({ entry, order });
    };
    if (!previous || !next || previous.order < next.order) {
      const order = !previous ? next.order - 1 : !next ? previous.order + 1 : (previous.order + next.order) / 2;
      if (order - groupOrder(target) < -999 || order - groupOrder(target) > 999) return;
      assign(target, order);
    } else {
      // Break only the tied run around the insertion point, preserving its order.
      const order = previous.order;
      let first = insertion - 1;
      let last = insertion;
      while (first > 0 && entries[first - 1].order === order) first--;
      while (last + 1 < entries.length && entries[last + 1].order === order) last++;
      const run = entries.slice(first, last + 1);
      run.splice(insertion - first, 0, target);
      const lower = Math.max(entries[first - 1]?.order ?? -Infinity, ...run.map((entry) => groupOrder(entry) - 999));
      const upper = Math.min(entries[last + 1]?.order ?? Infinity, ...run.map((entry) => groupOrder(entry) + 999));
      const start = Math.max(lower, order - 0.5);
      const end = Math.min(upper, order + 0.5);
      if (end - start < 1e-8) return;
      run.forEach((entry, position) => assign(entry, start + (end - start) * (position + 1) / (run.length + 1)));
    }
    const movedJoints = new Set(assignments.filter(({ entry }) => entry.type === "joint").map(({ entry }) => entry.id));
    const assignedFaces = new Set(assignments.filter(({ entry }) => entry.type === "face").map(({ entry }) => entry.id));
    for (const face of this.rig.faces) {
      if (face.layerOrder === undefined && !assignedFaces.has(face.id)
        && getFaceJointIds(this.rig, face).some((jointId) => movedJoints.has(jointId))) {
        face.layerOrder = this.getFaceLayerOrder(face.id);
      }
    }
    for (const { entry, order } of assignments) {
      const local = order - groupOrder(entry);
      if (entry.type === "joint") this.getJoint(entry.id).renderOrder = local;
      else if (entry.type === "face") this.getFace(entry.id).layerOrder = local;
      else this.getArtShape(entry.id).layerOrder = local;
    }
    this.notify();
  }

  public moveJointsInLayerStack(jointIds: string[], direction: -1 | 1): void {
    const ids = new Set(jointIds);
    const selected = [...ids].map((jointId) => this.getJoint(jointId));
    if (selected.length === 0) return;
    const others = this.getBodyStackEntries()
      .filter((entry) => entry.type !== "joint" || !ids.has(entry.id));
    const selectedOrders = selected.map((joint) => this.getJointStackOrder(joint));
    const boundary = direction > 0 ? Math.max(...selectedOrders) : Math.min(...selectedOrders);
    const adjacentOrders = others.map((entry) => entry.order).filter((order) => (
      direction > 0 ? order > boundary : order < boundary
    ));
    const adjacent = direction > 0
      ? Math.min(...adjacentOrders)
      : Math.max(...adjacentOrders);
    const target = Number.isFinite(adjacent) ? adjacent + direction : boundary + direction;
    const ordered = selected.sort((first, second) => this.getJointStackOrder(first) - this.getJointStackOrder(second));
    ordered.forEach((joint, index) => {
      const offset = direction > 0 ? index : index - ordered.length + 1;
      this.setJointStackOrder(joint, target + offset);
    });
    this.notify();
  }

  public moveFaceInLayerStack(faceId: string, direction: -1 | 1): void {
    const face = this.getFace(faceId);
    const current = this.getFaceStackOrder(face);
    const adjacentOrders = this.getBodyStackEntries()
      .filter((entry) => entry.type !== "face" || entry.id !== faceId)
      .map((entry) => entry.order)
      .filter((order) => direction > 0 ? order > current : order < current);
    const adjacent = direction > 0
      ? Math.min(...adjacentOrders)
      : Math.max(...adjacentOrders);
    this.setFaceStackOrder(face, Number.isFinite(adjacent) ? adjacent + direction : current + direction);
    this.notify();
  }

  public setJointGroup(jointId: string, groupId: string | null): void {
    const joint = this.getJoint(jointId);
    if (groupId) this.getLayerGroup(groupId);
    joint.groupId = groupId ?? undefined;
    this.notify();
  }

  public setFaceGroup(faceId: string, groupId: string | null): void {
    const face = this.getFace(faceId);
    if (groupId) this.getLayerGroup(groupId);
    face.groupId = groupId ?? undefined;
    this.notify();
  }

  public setFaceColor(faceId: string, color: string): void {
    if (!isHexColor(color)) return;
    const face = this.getFace(faceId);
    face.color = color;
    delete face.paletteId;
    this.notify();
  }

  public clearFaceColor(faceId: string): void {
    const face = this.getFace(faceId);
    delete face.color;
    delete face.paletteId;
    this.notify();
  }

  public setPaletteColor(paletteId: string, color: string): string | null {
    if (!isHexColor(color)) return null;
    const palette = this.rig.palette.find((entry) => entry.id === paletteId);
    if (!palette) throw new Error(`Unknown palette: ${paletteId}`);
    palette.color = color;
    const matching = this.rig.palette.find((entry) => entry.id !== paletteId
      && entry.color.toLowerCase() === color.toLowerCase());
    if (matching) {
      for (const joint of this.rig.joints) {
        if (joint.paletteId === paletteId) joint.paletteId = matching.id;
      }
      for (const face of this.rig.faces) {
        if (face.paletteId === paletteId) face.paletteId = matching.id;
      }
      for (const shape of this.rig.artShapes ?? []) {
        if (shape.paletteId === paletteId) shape.paletteId = matching.id;
      }
      this.rig.palette = this.rig.palette.filter((entry) => entry.id !== paletteId);
    }
    this.notify();
    return matching?.id ?? paletteId;
  }

  public paintJointWithPalette(jointId: string, paletteId: string): void {
    if (!this.rig.palette.some((entry) => entry.id === paletteId)) return;
    const joint = this.getJoint(jointId);
    joint.paletteId = paletteId;
    delete joint.color;
    this.notify();
  }

  public paintJointWithColor(jointId: string, color: string): void {
    const paletteId = this.getOrCreatePaletteColor(color);
    if (paletteId) this.paintJointWithPalette(jointId, paletteId);
  }

  public paintFaceWithPalette(faceId: string, paletteId: string): void {
    if (!this.rig.palette.some((entry) => entry.id === paletteId)) return;
    const face = this.getFace(faceId);
    face.paletteId = paletteId;
    delete face.color;
    this.notify();
  }

  public paintFaceWithColor(faceId: string, color: string): void {
    const paletteId = this.getOrCreatePaletteColor(color);
    if (paletteId) this.paintFaceWithPalette(faceId, paletteId);
  }

  private getOrCreatePaletteColor(color: string): string | null {
    if (!isHexColor(color)) return null;
    const existing = this.rig.palette.find((entry) => entry.color.toLowerCase() === color.toLowerCase());
    if (existing) return existing.id;
    let index = this.rig.palette.length + 1;
    let id = `color-${index}`;
    while (this.rig.palette.some((entry) => entry.id === id)) id = `color-${++index}`;
    this.rig.palette.push({ id, color });
    return id;
  }

  public setDefaultColor(color: string): void {
    if (!isHexColor(color)) return;
    this.rig.defaultColor = color;
    this.notify();
  }

  public setAxisAngle(jointId: string, axisId: string, angle: number): void {
    if (!Number.isFinite(angle)) return;
    const joint = this.getJoint(jointId);
    const axis = joint.axes.find(
      (candidate) => candidate.id === axisId,
    );
    if (!axis) {
      throw new Error(`Unknown axis: ${jointId}.${axisId}`);
    }
    if (axis.alignment && axis.alignment !== "child-perpendicular") return;
    const currentWorldAngle = normalizeAngle(
      getJointWorldTransform(this.rig, jointId).rotation + axis.angle,
    );
    const delta = normalizeSignedAngle(angle - currentWorldAngle);
    const shoulderBand = this.rig.faces.find((face) => face.id === "shoulder-band" && face.rotationTarget.type === "peer");
    if (shoulderBand?.rotationTarget.type === "peer"
      && shoulderBand.vertices.some((vertex) => vertex.jointId === jointId && vertex.axisId === axisId)) {
      const currentAngle = this.getFaceRotationAngle(shoulderBand.id);
      if (currentAngle !== null) this.rotatePeerGroup(shoulderBand.rotationTarget.peerGroupId, currentAngle + delta);
      return;
    }
    const connectionChild = this.findAxisConnectionChild(jointId, axisId);
    if (connectionChild?.parentJointId) {
      const parent = getJointParentWorldTransform(this.rig, connectionChild.id);
      if (!parent) return;
      const child = getJointWorldTransform(this.rig, connectionChild.id);
      const currentAngle = Math.atan2(child.y - parent.y, child.x - parent.x) * 180 / Math.PI;
      this.rotateChildAroundParent(connectionChild.id, currentAngle + delta);
      return;
    }
    axis.angle = normalizeAngle(angle - getJointWorldTransform(this.rig, jointId).rotation);
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const joint of this.rig.joints) {
      if (joint.axisReferenceJointId) this.alignDirectConnectionAxes(joint.id);
    }
    this.alignShoulderBandAxes();
    if (!this.restoringHistory && !this.transactionStart) {
      const current = cloneRig(this.rig);
      if (!sameRig(this.lastSnapshot, current)) {
        this.undoStack.push(this.lastSnapshot);
        this.redoStack.length = 0;
        this.trimHistory();
        this.lastSnapshot = current;
      }
    }
    this.emitOrQueue();
  }

  private emitOrQueue(): void {
    if (this.renderBatchDepth > 0) {
      this.renderBatchPending = true;
      return;
    }
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private restore(snapshot: Rig): void {
    this.restoringHistory = true;
    const target = this.rig as unknown as Record<string, unknown>;
    for (const key of Object.keys(target)) delete target[key];
    Object.assign(target, cloneRig(snapshot));
    this.lastSnapshot = cloneRig(this.rig);
    this.restoringHistory = false;
    this.emitOrQueue();
  }

  private endOpenTransactionWithoutEmit(): void {
    if (!this.transactionStart) return;
    const current = cloneRig(this.rig);
    if (!sameRig(this.transactionStart, current)) {
      this.undoStack.push(this.transactionStart);
      this.redoStack.length = 0;
      this.trimHistory();
    }
    this.transactionStart = null;
    this.lastSnapshot = current;
  }

  private trimHistory(): void {
    if (this.undoStack.length > 100) this.undoStack.splice(0, this.undoStack.length - 100);
  }

  private getLayerGroup(groupId: string) {
    const group = this.rig.groups.find((candidate) => candidate.id === groupId);
    if (!group) throw new Error(`Unknown layer group: ${groupId}`);
    return group;
  }

  private getGroupStackOrder(groupId: string | undefined): number {
    // Groups are visibility/organization containers only. Legacy `order`
    // values remain readable in old JSON but do not affect 3D rendering.
    void groupId;
    return 0;
  }

  private getJointStackOrder(joint: Rig["joints"][number]): number {
    return this.getGroupStackOrder(joint.groupId) + joint.renderOrder;
  }

  private getFaceStackOrder(face: Rig["faces"][number]): number {
    return this.getGroupStackOrder(face.groupId) + this.getFaceLayerOrder(face.id);
  }

  private setJointStackOrder(joint: Rig["joints"][number], stackOrder: number): void {
    joint.renderOrder = clampLayerValue(stackOrder - this.getGroupStackOrder(joint.groupId));
  }

  private setFaceStackOrder(face: Rig["faces"][number], stackOrder: number): void {
    face.layerOrder = clampLayerValue(stackOrder - this.getGroupStackOrder(face.groupId));
  }

  private getBodyStackEntries(): Array<{ type: "joint" | "face" | "shape"; id: string; order: number }> {
    return [
      ...this.rig.joints
        .filter((joint) => joint.bodyVisible)
        .map((joint) => ({ type: "joint" as const, id: joint.id, order: this.getJointStackOrder(joint) })),
      ...this.rig.faces
        .map((face) => ({ type: "face" as const, id: face.id, order: this.getFaceStackOrder(face) })),
      ...(this.rig.artShapes ?? [])
        .map((shape) => ({ type: "shape" as const, id: shape.id, order: this.getGroupStackOrder(shape.groupId) + shape.layerOrder })),
    ];
  }

  private getProceduralFacePoints(face: Rig["faces"][number]): Array<{ x: number; y: number }> | null {
    if (face.cameraFacingLimb) {
      return getCameraFacingLimbSurface(this.rig, face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId)
        ?.points.map(({ x, y }) => ({ x, y })) ?? null;
    }
    if (face.proceduralSurface === "peer-capsule" && face.rotationTarget.type === "peer") {
      const peerGroupId = face.rotationTarget.peerGroupId;
      const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
      if (!group || group.jointIds.length !== 2) return null;
      return getCameraFacingLimbSurface(this.rig, group.jointIds[0], group.jointIds[1])
        ?.points.map(({ x, y }) => ({ x, y })) ?? null;
    }
    if (face.proceduralSurface === "waist-hip") {
      const connection = face.proceduralConnection;
      if (connection?.start.type !== "joint" || connection.end.type !== "peer-group") return null;
      const waistJointId = connection.start.jointId;
      const hipPeerGroupId = connection.end.peerGroupId;
      const waist = this.rig.joints.find((joint) => joint.id === waistJointId);
      const hipGroup = this.rig.peerGroups.find((group) => group.id === hipPeerGroupId);
      const left = hipGroup && this.rig.joints.find((joint) => joint.id === hipGroup.jointIds[0]);
      const right = hipGroup && this.rig.joints.find((joint) => joint.id === hipGroup.jointIds[1]);
      if (!waist || !left || !right || hipGroup?.jointIds.length !== 2) return null;
      const waistCenter = getJointWorldTransform(this.rig, waist.id);
      const leftCenter = getJointWorldTransform(this.rig, left.id);
      const rightCenter = getJointWorldTransform(this.rig, right.id);
      const waistScale = waist.surfaceScale ?? { x: 1, y: 1, z: 1 };
      const waistWidth = waist.radius * waistScale.x
        + ((waist.capsuleFlatAxes ?? []).includes("x") ? (waist.capsuleFlatLengths?.x ?? 0) / 2 : 0);
      const angle = waistCenter.rotation * Math.PI / 180;
      const offset = { x: Math.cos(angle) * waistWidth, y: Math.sin(angle) * waistWidth };
      const hipDx = rightCenter.x - leftCenter.x;
      const hipDy = rightCenter.y - leftCenter.y;
      const hipLength = Math.hypot(hipDx, hipDy);
      const hipAxis = hipLength > 1e-9 ? { x: hipDx / hipLength, y: hipDy / hipLength } : { x: 1, y: 0 };
      return [
        { x: waistCenter.x - offset.x, y: waistCenter.y - offset.y },
        { x: waistCenter.x + offset.x, y: waistCenter.y + offset.y },
        { x: rightCenter.x + hipAxis.x * right.radius, y: rightCenter.y + hipAxis.y * right.radius },
        { x: leftCenter.x - hipAxis.x * left.radius, y: leftCenter.y - hipAxis.y * left.radius },
      ];
    }
    if (face.proceduralSurface !== "torso") return null;
    const connection = face.proceduralConnection;
    if (connection?.start.type !== "peer-group" || connection.end.type !== "joint") return null;
    const shoulderPeerGroupId = connection.start.peerGroupId;
    const waistJointId = connection.end.jointId;
    const shoulderGroup = this.rig.peerGroups.find((group) => group.id === shoulderPeerGroupId);
    const waist = this.rig.joints.find((joint) => joint.id === waistJointId);
    const left = shoulderGroup && this.rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[0]);
    const right = shoulderGroup && this.rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[1]);
    if (!waist || !left || !right || shoulderGroup?.jointIds.length !== 2) return null;
    const waistCenter = getJointWorldTransform(this.rig, waist.id);
    const leftCenter = getJointWorldTransform(this.rig, left.id);
    const rightCenter = getJointWorldTransform(this.rig, right.id);
    const dx = rightCenter.x - leftCenter.x;
    const dy = rightCenter.y - leftCenter.y;
    const length = Math.hypot(dx, dy);
    const normal = length > 1e-9 ? { x: -dy / length, y: dx / length } : { x: 0, y: 1 };
    const waistScale = waist.surfaceScale ?? { x: 1, y: 1, z: 1 };
    const waistWidth = waist.radius * waistScale.x
      + ((waist.capsuleFlatAxes ?? []).includes("x") ? (waist.capsuleFlatLengths?.x ?? 0) / 2 : 0);
    const angle = waistCenter.rotation * Math.PI / 180;
    const offset = { x: Math.cos(angle) * waistWidth, y: Math.sin(angle) * waistWidth };
    return [
      { x: leftCenter.x + normal.x * left.radius, y: leftCenter.y + normal.y * left.radius },
      { x: rightCenter.x + normal.x * right.radius, y: rightCenter.y + normal.y * right.radius },
      { x: waistCenter.x + offset.x, y: waistCenter.y + offset.y },
      { x: waistCenter.x - offset.x, y: waistCenter.y - offset.y },
    ];
  }

  private worldToLocal(jointId: string, x: number, y: number): { x: number; y: number } {
    const joint = getJointWorldTransform(this.rig, jointId);
    const radians = -joint.rotation * Math.PI / 180;
    const dx = x - joint.x;
    const dy = y - joint.y;
    return { x: Math.cos(radians) * dx - Math.sin(radians) * dy, y: Math.sin(radians) * dx + Math.cos(radians) * dy };
  }

  private setArtShapeVertexWorldPosition(vertex: ArtShapeVertex, x: number, y: number): void {
    if (vertex.source === "self") {
      vertex.x = x;
      vertex.y = y;
      return;
    }
    if (vertex.source === "root") {
      Object.assign(vertex, this.worldToLocal(vertex.rootJointId, x, y));
      return;
    }
    if (vertex.source === "joint-center") {
      const joint = getJointWorldTransform(this.rig, vertex.jointId);
      const radians = -joint.rotation * Math.PI / 180;
      const dx = x - joint.x;
      const dy = y - joint.y;
      vertex.offsetX = Math.cos(radians) * dx - Math.sin(radians) * dy;
      vertex.offsetY = Math.sin(radians) * dx + Math.cos(radians) * dy;
      return;
    }
    const joint = getJointWorldTransform(this.rig, vertex.jointId);
    const endpoint = getArtShapeVertexPoint(this.rig, { ...vertex, offsetX: 0, offsetY: 0 });
    const radians = -joint.rotation * Math.PI / 180;
    const dx = x - endpoint.x;
    const dy = y - endpoint.y;
    vertex.offsetX = Math.cos(radians) * dx - Math.sin(radians) * dy;
    vertex.offsetY = Math.sin(radians) * dx + Math.cos(radians) * dy;
  }

  private setJointWorldPosition(joint: Rig["joints"][number], x: number, y: number): void {
    if (!joint.parentJointId) {
      joint.x = x;
      joint.y = y;
      return;
    }
    const parent = getJointParentWorldTransform(this.rig, joint.id);
    if (!parent) return;
    const radians = (-parent.rotation * Math.PI) / 180;
    const relativeX = x - parent.x;
    const relativeY = y - parent.y;
    joint.x = Math.cos(radians) * relativeX - Math.sin(radians) * relativeY;
    joint.y = Math.sin(radians) * relativeX + Math.cos(radians) * relativeY;
  }

  private translateJointRoot3D(joint: Rig["joints"][number], dx: number, dy: number, dz: number): void {
    const world = getJointWorldTransform(this.rig, joint.id);
    this.setJointWorldPosition(joint, world.x + dx, world.y + dy);
    const previousZ = joint.z;
    joint.z += dz;
    this.translateDescendantDepths(joint.id, joint.z - previousZ);
  }

  private translateDescendantDepths(parentId: string, deltaZ: number): void {
    if (Math.abs(deltaZ) < 1e-9) return;
    for (const child of this.rig.joints.filter((candidate) => candidate.parentJointId === parentId)) {
      child.z += deltaZ;
      this.translateDescendantDepths(child.id, deltaZ);
    }
  }

  private isDescendant(candidateId: string, ancestorId: string): boolean {
    let currentId: string | undefined = candidateId;
    while (currentId) {
      if (currentId === ancestorId) return true;
      currentId = this.getJoint(currentId).parentJointId;
    }
    return false;
  }

  private getSelectionRoots(jointIds: string[]): string[] {
    const selected = new Set(jointIds);
    return [...selected].filter((jointId) => {
      let parentId = this.getJoint(jointId).parentJointId;
      while (parentId) {
        if (selected.has(parentId)) return false;
        parentId = this.getJoint(parentId).parentJointId;
      }
      return true;
    });
  }

  private findAxisConnectionChild(jointId: string, axisId: string) {
    const joint = this.getJoint(jointId);
    const isPrimaryControlAxis = joint.axes.find((axis) => !axis.id.startsWith("art-axis-"))?.id === axisId;
    const matchesAxis = (face: Rig["faces"][number]) => face.vertices.some(
      (vertex) => vertex.jointId === jointId && vertex.axisId === axisId,
    ) || (isPrimaryControlAxis && (
      face.cameraFacingLimb?.startJointId === jointId
      || face.proceduralSurface === "torso" && jointId === "waist"
    ));
    const outgoing = this.rig.faces.find((face) => {
      if (face.rotationTarget.type !== "child" || !matchesAxis(face)) return false;
      return this.getJoint(face.rotationTarget.childJointId).parentJointId === jointId;
    });
    if (outgoing?.rotationTarget.type === "child") {
      return this.getJoint(outgoing.rotationTarget.childJointId);
    }
    const incoming = this.rig.faces.find((face) => (
      face.rotationTarget.type === "child"
      && face.rotationTarget.childJointId === jointId
      && matchesAxis(face)
    ));
    return incoming ? this.getJoint(jointId) : null;
  }

  private alignDirectConnectionAxes(childJointId: string): void {
    const child = this.getJoint(childJointId);
    if (!child.parentJointId) {
      this.alignOutgoingConnectionAxes(child.id);
      return;
    }
    const parent = this.getJoint(child.parentJointId);
    const parentWorld = child.axisReferenceJointId
      ? getJointWorldTransform(this.rig, child.axisReferenceJointId)
      : getJointParentWorldTransform(this.rig, child.id) ?? getJointWorldTransform(this.rig, parent.id);
    const childWorld = getJointWorldTransform(this.rig, child.id);
    const connectionWorldAngle = Math.atan2(
      childWorld.y - parentWorld.y,
      childWorld.x - parentWorld.x,
    ) * 180 / Math.PI;
    const crossSectionWorldAngle = connectionWorldAngle - 90;

    for (const axis of child.axes) {
      const alignedWorldAngle = axis.alignment === "parent-perpendicular"
        ? crossSectionWorldAngle
        : axis.alignment === "parent-parallel"
          ? connectionWorldAngle
          : null;
      if (alignedWorldAngle !== null) axis.angle = normalizeAngle(alignedWorldAngle - childWorld.rotation);
    }

    const peerGroup = this.rig.peerGroups.find((group) => group.jointIds.includes(child.id));
    const peerCenter = peerGroup ? getPeerGroupCentroid(this.rig, peerGroup.id) : null;
    if (peerGroup) {
      const parentToPeerAngle = Math.atan2(
        peerCenter!.y - parentWorld.y,
        peerCenter!.x - parentWorld.x,
      ) * 180 / Math.PI;

      // Peer-aligned axes share the parent-to-geometric-center reference rather
      // than each member's diagonal. The virtual rotation pivot may be offset
      // independently without changing these structural face boundaries.
      for (const memberId of peerGroup.jointIds) {
        const member = this.getJoint(memberId);
        const memberWorld = getJointWorldTransform(this.rig, member.id);
        for (const axis of member.axes) {
          const alignedWorldAngle = axis.alignment === "parent-peer-perpendicular"
            ? parentToPeerAngle - 90
            : axis.alignment === "parent-peer-parallel"
              ? parentToPeerAngle
              : null;
          if (alignedWorldAngle !== null) {
            axis.angle = normalizeAngle(alignedWorldAngle - memberWorld.rotation);
          }
        }
      }
    }

    // The outer pelvis boundary touches the hip circle exactly. Of the two
    // possible tangents, use the point farther from the hip-pair centroid.
    const tangentReferenceJointId = child.axisReferenceJointId ?? child.parentJointId;
    if (peerCenter && tangentReferenceJointId) {
      const referenceJoint = this.getJoint(tangentReferenceJointId);
      for (const axis of child.axes) {
        if (axis.alignment !== "reference-axis-outer-tangent") continue;
        if (!axis.referenceAxisId || axis.referenceAxisSide === undefined
          || axis.alignedPointSide === undefined) continue;
        const referenceAxis = referenceJoint.axes.find((candidate) => candidate.id === axis.referenceAxisId);
        if (!referenceAxis) continue;
        const referencePoint = getAxisPoint(this.rig, referenceJoint, referenceAxis, axis.referenceAxisSide);
        const tangentPoints = getCircleTangentPoints(referencePoint, childWorld, child.radius);
        if (!tangentPoints) continue;
        const distanceToPeer = (point: { x: number; y: number }) => (
          (point.x - peerCenter.x) ** 2 + (point.y - peerCenter.y) ** 2
        );
        const target = tangentPoints[distanceToPeer(tangentPoints[0]) > distanceToPeer(tangentPoints[1]) ? 0 : 1];
        let alignedWorldAngle = Math.atan2(target.y - childWorld.y, target.x - childWorld.x) * 180 / Math.PI;
        if (axis.alignedPointSide === -1) alignedWorldAngle += 180;
        axis.angle = normalizeAngle(alignedWorldAngle - childWorld.rotation);
      }
    }

    for (const face of this.rig.faces) {
      if (face.rotationTarget.type !== "child" || face.rotationTarget.childJointId !== child.id) continue;
      const jointIds = new Set(face.vertices.map((vertex) => vertex.jointId));
      if (!jointIds.has(parent.id) || !jointIds.has(child.id)) continue;
      for (const vertex of face.vertices) {
        if (vertex.jointId !== parent.id && vertex.jointId !== child.id) continue;
        const endpoint = this.getJoint(vertex.jointId);
        const axis = endpoint.axes.find((candidate) => candidate.id === vertex.axisId);
        if (!axis) continue;
        const endpointWorld = getJointWorldTransform(this.rig, endpoint.id);
        axis.angle = normalizeAngle(crossSectionWorldAngle - endpointWorld.rotation);
      }
    }
    this.alignOutgoingConnectionAxes(parent.id);
    this.alignOutgoingConnectionAxes(child.id);
  }

  /** Keep a child-control handle on the same cross-section as its procedural face. */
  private alignOutgoingConnectionAxes(jointId: string): void {
    const joint = this.getJoint(jointId);
    const jointWorld = getJointWorldTransform(this.rig, joint.id);
    for (const axis of joint.axes) {
      if (axis.alignment !== "child-perpendicular") continue;
      const child = this.findAxisConnectionChild(joint.id, axis.id);
      if (!child || child.parentJointId !== joint.id) continue;
      const connectionOrigin = getJointParentWorldTransform(this.rig, child.id) ?? jointWorld;
      const childWorld = getJointWorldTransform(this.rig, child.id);
      const connectionWorldAngle = Math.atan2(
        childWorld.y - connectionOrigin.y,
        childWorld.x - connectionOrigin.x,
      ) * 180 / Math.PI;
      axis.angle = normalizeAngle(connectionWorldAngle - 90 - jointWorld.rotation);
    }
  }

  private alignShoulderBandAxes(): void {
    const face = this.rig.faces.find((candidate) => candidate.id === "shoulder-band");
    if (!face || face.rotationTarget.type !== "peer") return;
    const peerGroupId = face.rotationTarget.peerGroupId;
    const group = this.rig.peerGroups.find((candidate) => candidate.id === peerGroupId);
    if (!group || group.jointIds.length !== 2) return;
    const first = getJointWorldTransform(this.rig, group.jointIds[0]);
    const second = getJointWorldTransform(this.rig, group.jointIds[1]);
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    if (Math.hypot(dx, dy) < 1e-8) return;
    const axisWorldAngle = Math.atan2(dy, dx) * 180 / Math.PI - 90;
    for (const jointId of group.jointIds) {
      const joint = this.getJoint(jointId);
      const world = getJointWorldTransform(this.rig, jointId);
      for (const vertex of face.vertices) {
        if (vertex.jointId !== jointId) continue;
        const axis = joint.axes.find((candidate) => candidate.id === vertex.axisId);
        if (axis) axis.angle = normalizeAngle(axisWorldAngle - world.rotation);
      }
    }
  }

  private getFaceRotationTarget(faceId: string):
    | { type: "child"; parentJointId: string; childJointId: string }
    | { type: "peer"; peerGroupId: string; referenceJointId: string }
    | null {
    const target = this.getFace(faceId).rotationTarget;
    if (target.type === "peer") return target;
    const child = this.getJoint(target.childJointId);
    return child.parentJointId
      ? { type: "child", parentJointId: child.parentJointId, childJointId: child.id }
      : null;
  }

  /**
   * A child transform already rotates every axis on the child. Rotate the
   * matching axes on its parent as well so faces spanning this connection
   * move as rigid shapes rather than stretching at the parent edge. A torso
   * face can connect the parent to a descendant of the rotated child, so
   * that case is included as well.
   */
  private rotateSharedParentAxes(parentJointId: string, childJointId: string, delta: number): void {
    const sharedAxisIds = new Set<string>();
    for (const face of this.rig.faces) {
      const jointIds = new Set(getFaceJointIds(this.rig, face));
      const reachesRotatedBranch = [...jointIds].some(
        (jointId) => jointId === childJointId || this.isDescendant(jointId, childJointId),
      );
      if (!jointIds.has(parentJointId) || !reachesRotatedBranch) continue;
      for (const vertex of face.vertices) {
        if (vertex.jointId === parentJointId) sharedAxisIds.add(vertex.axisId);
      }
      if (face.cameraFacingLimb?.startJointId === parentJointId
        || face.proceduralSurface === "torso" && parentJointId === "waist") {
        const controlAxis = this.getJoint(parentJointId).axes.find((axis) => !axis.id.startsWith("art-axis-"));
        if (controlAxis) sharedAxisIds.add(controlAxis.id);
      }
    }

    const parent = this.getJoint(parentJointId);
    for (const axis of parent.axes) {
      if (sharedAxisIds.has(axis.id)) {
        axis.angle = normalizeAngle(axis.angle + delta);
      }
    }
  }
}

function getFaceJointIds(rig: Rig, face: Rig["faces"][number]): string[] {
  if (face.cameraFacingLimb) {
    return [face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId];
  }
  if (face.frameTriangle) return [...face.frameTriangle.jointIds];
  if (face.proceduralSurface === "peer-capsule" && face.rotationTarget.type === "peer") {
    const peerGroupId = face.rotationTarget.peerGroupId;
    return [...(rig.peerGroups.find((group) => group.id === peerGroupId)?.jointIds ?? [])];
  }
  if (face.proceduralConnection) {
    return [...new Set([
      ...getProceduralSectionJointIds(rig, face.proceduralConnection.start),
      ...getProceduralSectionJointIds(rig, face.proceduralConnection.end),
    ])];
  }
  if (face.proceduralSurface === "torso") return ["left-shoulder", "right-shoulder", "waist"];
  if (face.proceduralSurface === "waist-hip") return ["waist", "left-hip", "right-hip"];
  return [...new Set(face.vertices.map((vertex) => vertex.jointId))];
}

function getProceduralSectionJointIds(
  rig: Rig,
  section: NonNullable<Rig["faces"][number]["proceduralConnection"]>["start"],
): string[] {
  return section.type === "joint"
    ? [section.jointId]
    : [...(rig.peerGroups.find((group) => group.id === section.peerGroupId)?.jointIds ?? [])];
}

function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

function clampLayerValue(value: number): number {
  return Math.min(999, Math.max(-999, Math.round(value)));
}

function normalizeSignedAngle(angle: number): number {
  const normalized = normalizeAngle(angle);
  return normalized > 180 ? normalized - 360 : normalized;
}

function cloneRig(rig: Rig): Rig {
  return structuredClone(rig);
}

function sameRig(left: Rig, right: Rig): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
