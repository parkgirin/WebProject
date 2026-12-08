import { createNeutralBodyViewProfiles, type Rig } from "./types.ts";
import { DEFAULT_AVATAR_PRESET_ID, getAvatarProportionPreset } from "../presets/avatar-presets.ts";

export function createDefaultRig(): Rig {
  // Build a new document from the straight neutral preset directly. Do not
  // construct a male body and then mutate it through the preset command: that
  // creates an unnecessary history entry and leaves two competing defaults.
  const preset = getAvatarProportionPreset(DEFAULT_AVATAR_PRESET_ID);
  if (!preset) throw new Error(`Missing default avatar preset: ${DEFAULT_AVATAR_PRESET_ID}`);
  const shoulderOffset = preset.shoulderDistance / 2;
  const hipOffset = preset.hipDistance / 2;
  const depth = preset.depthProfile;
  const rig: Rig = {
    defaultColor: "#dca27b",
    elementLayers: { spheres: true, tubes: true, faces: true },
    perspectiveEnabled: true,
    projectionStrength: 35,
    viewYRotation: 0,
    bodyViewProfiles: { front: { jointRadiusScale: {} }, side: { jointRadiusScale: {} }, back: { jointRadiusScale: {} } },
    surfaceProfiles: [{ id: "rounded-rect", depthScale: 1, outline: [{ x: -1, y: -.55 }, { x: .55, y: -1 }, { x: 1, y: -.55 }, { x: 1, y: .55 }, { x: .55, y: 1 }, { x: -.55, y: 1 }, { x: -1, y: .55 }] }],
    palette: [],
    groups: [
      { id: "head", name: "머리", visible: true, order: 40 },
      { id: "torso", name: "몸통", visible: true, order: 30 },
      { id: "left-arm", name: "왼팔", visible: true, order: 20 },
      { id: "right-arm", name: "오른팔", visible: true, order: 20 },
      { id: "left-leg", name: "왼다리", visible: true, order: 10 },
      { id: "right-leg", name: "오른다리", visible: true, order: 10 },
    ],
    joints: [
      { id: "scene-root", groupId: "torso", x: 300, y: preset.rootY, z: 0, localRotation: 0, isVirtual: true, radius: 8, axes: [], renderOrder: 0, guideVisible: false, bodyVisible: false },
      { id: "pelvis-pivot", groupId: "torso", parentJointId: "scene-root", x: 0, y: 60, z: depth.pelvis, localRotation: 0, isVirtual: true, radius: 8, axes: [], renderOrder: 0, guideVisible: true, bodyVisible: false },
      { id: "waist", groupId: "torso", parentJointId: "pelvis-pivot", x: 0, y: -60, z: depth.waist, localRotation: 0, radius: preset.armRadius, surfaceProfileId: "rounded-rect", surfaceScale: { x: 1, y: 1, z: 1 }, capsuleFlatAxes: ["x"], capsuleFlatLengths: { x: Math.max(0, (preset.waistRadius - preset.armRadius) * 2) }, capsuleAxisExpansionRules: { x: { mode: "centered" } }, axes: [{ id: "upper-torso", angle: 0, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 10, guideVisible: true, bodyVisible: true },
      { id: "chest", groupId: "torso", parentJointId: "waist", x: 0, y: -preset.chestDistance, z: depth.chest, localRotation: 0, radius: 18, axes: [{ id: "neck", angle: 0, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 10, guideVisible: true, bodyVisible: false },
      { id: "neck-base", groupId: "torso", parentJointId: "chest", x: 0, y: 0, z: 0, localRotation: 0, radius: 18, axes: [], renderOrder: 20, guideVisible: false, bodyVisible: true },
      { id: "head", groupId: "head", parentJointId: "neck-base", x: 0, y: -preset.headDistance, z: depth.chest, localRotation: 0, radius: 18, axes: [
        { id: "face-top-center", angle: -90, pointSides: [1] },
        { id: "face-bottom-center", angle: 90, pointSides: [1] },
        { id: "face-top-left", angle: -135, pointSides: [1] },
        { id: "face-bottom-left", angle: 135, pointSides: [1] },
        { id: "face-top-right", angle: -45, pointSides: [1] },
        { id: "face-bottom-right", angle: 45, pointSides: [1] },
      ], renderOrder: 30, guideVisible: true, bodyVisible: false },
      { id: "face-frame", groupId: "head", parentJointId: "head", x: 0, y: 0, z: depth.chest + 61, localRotation: 0, isVirtual: true, radius: 60, axes: [
        { id: "top-center", angle: -90, pointSides: [1] },
        { id: "bottom-center", angle: 90, pointSides: [1] },
        { id: "top-left", angle: -135, pointSides: [1] },
        { id: "bottom-left", angle: 135, pointSides: [1] },
        { id: "top-right", angle: -45, pointSides: [1] },
        { id: "bottom-right", angle: 45, pointSides: [1] },
      ], renderOrder: 31, guideVisible: false, bodyVisible: false },
      { id: "left-shoulder", groupId: "left-arm", parentJointId: "chest", x: -shoulderOffset, y: 0, z: 0, localRotation: 0, radius: preset.armRadius, surfaceProfileId: "rounded-rect", surfaceScale: { x: 1, y: 1, z: 1 }, capsuleFlatAxes: ["x"], capsuleFlatLengths: { x: preset.shoulderFlatLength }, capsuleAxisExpansionRules: { x: { mode: "directional", fixedSide: -1 } }, capsuleFlatAlignment: "peer-outward", axes: [{ id: "upper-arm", angle: 90, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 18, guideVisible: true, bodyVisible: true },
      { id: "right-shoulder", groupId: "right-arm", parentJointId: "chest", x: shoulderOffset, y: 0, z: 0, localRotation: 0, radius: preset.armRadius, surfaceProfileId: "rounded-rect", surfaceScale: { x: 1, y: 1, z: 1 }, capsuleFlatAxes: ["x"], capsuleFlatLengths: { x: preset.shoulderFlatLength }, capsuleAxisExpansionRules: { x: { mode: "directional", fixedSide: -1 } }, capsuleFlatAlignment: "peer-outward", axes: [{ id: "upper-arm", angle: -90, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 22, guideVisible: true, bodyVisible: true },
      { id: "left-elbow", groupId: "left-arm", parentJointId: "left-shoulder", parentAnchor: { type: "capsule-end", role: "outer" }, x: -preset.armSegmentLength, y: 0, z: 0, localRotation: 0, radius: preset.armRadius, axes: [{ id: "lower-arm", angle: 90, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 18, guideVisible: true, bodyVisible: true },
      { id: "right-elbow", groupId: "right-arm", parentJointId: "right-shoulder", parentAnchor: { type: "capsule-end", role: "outer" }, x: preset.armSegmentLength, y: 0, z: 0, localRotation: 0, radius: preset.armRadius, axes: [{ id: "lower-arm", angle: -90, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 22, guideVisible: true, bodyVisible: true },
      { id: "left-wrist", groupId: "left-arm", parentJointId: "left-elbow", x: -preset.armSegmentLength, y: 0, z: 0, localRotation: 0, radius: preset.wristRadius, axes: [], renderOrder: 18, guideVisible: true, bodyVisible: true },
      { id: "right-wrist", groupId: "right-arm", parentJointId: "right-elbow", x: preset.armSegmentLength, y: 0, z: 0, localRotation: 0, radius: preset.wristRadius, axes: [], renderOrder: 22, guideVisible: true, bodyVisible: true },
      { id: "left-hip", groupId: "left-leg", parentJointId: "pelvis-pivot", x: -hipOffset, y: 0, z: 0, localRotation: 0, radius: preset.hipRadius, axes: [{ id: "upper-leg", angle: 0, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 14, guideVisible: true, bodyVisible: true },
      { id: "right-hip", groupId: "right-leg", parentJointId: "pelvis-pivot", x: hipOffset, y: 0, z: 0, localRotation: 0, radius: preset.hipRadius, axes: [{ id: "upper-leg", angle: 0, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 16, guideVisible: true, bodyVisible: true },
      { id: "left-knee", groupId: "left-leg", parentJointId: "left-hip", x: 0, y: preset.upperLegLength, z: 0, localRotation: 0, radius: preset.kneeRadius, axes: [{ id: "lower-leg", angle: 0, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 14, guideVisible: true, bodyVisible: true },
      { id: "right-knee", groupId: "right-leg", parentJointId: "right-hip", x: 0, y: preset.upperLegLength, z: 0, localRotation: 0, radius: preset.kneeRadius, axes: [{ id: "lower-leg", angle: 0, pointSides: [-1, 1], alignment: "child-perpendicular" }], renderOrder: 16, guideVisible: true, bodyVisible: true },
      { id: "left-ankle", groupId: "left-leg", parentJointId: "left-knee", x: 0, y: preset.lowerLegLength, z: 0, localRotation: 0, radius: preset.ankleRadius, axes: [], renderOrder: 14, guideVisible: true, bodyVisible: true },
      { id: "right-ankle", groupId: "right-leg", parentJointId: "right-knee", x: 0, y: preset.lowerLegLength, z: 0, localRotation: 0, radius: preset.ankleRadius, axes: [], renderOrder: 16, guideVisible: true, bodyVisible: true },
    ],
    peerGroups: [
      { id: "shoulder-band", jointIds: ["left-shoulder", "right-shoulder"], virtualCapsule: true, axisExpansionRule: { mode: "centered" }, derivedCapsules: [{ id: "chest-band", offset: { x: 0, y: preset.chestBandOffset, z: preset.chestBandDepth }, negativeDistance: preset.chestBandDistance / 2, positiveDistance: preset.chestBandDistance / 2, radius: preset.chestBandRadius }] },
      { id: "hip-band", jointIds: ["left-hip", "right-hip"], centerJointId: "pelvis-pivot", virtualCapsule: true, axisExpansionRule: { mode: "centered" } },
      ...createLimbCapsuleGroups(),
    ],
    artShapes: [{ id: "head-base", kind: "sphere", vertices: [{ id: "center", source: "joint-center", jointId: "head", offsetX: 0, offsetY: 0 }], radius: 60, groupId: "head", layerOrder: 31, compositeMode: "paint", compositeGroupId: "composite-head-base" }],
    faces: [
      {
        id: "neck",
        cameraFacingLimb: { startJointId: "neck-base", endJointId: "head" },
        rotationTarget: { type: "child", childJointId: "head" },
        groupId: "head",
        layerOrder: 20,
        vertices: [],
        orderOffset: -2,
      },
      {
        id: "face-left",
        vertices: [
          { jointId: "face-frame", axisId: "top-left", side: 1 },
          { jointId: "face-frame", axisId: "top-center", side: 1 },
          { jointId: "face-frame", axisId: "bottom-center", side: 1 },
          { jointId: "face-frame", axisId: "bottom-left", side: 1 },
        ],
        rotationTarget: { type: "child", childJointId: "head" },
        groupId: "head",
        layerOrder: 32,
        orderOffset: 0,
      },
      {
        id: "face-right",
        vertices: [
          { jointId: "face-frame", axisId: "top-center", side: 1 },
          { jointId: "face-frame", axisId: "top-right", side: 1 },
          { jointId: "face-frame", axisId: "bottom-right", side: 1 },
          { jointId: "face-frame", axisId: "bottom-center", side: 1 },
        ],
        rotationTarget: { type: "child", childJointId: "head" },
        groupId: "head",
        layerOrder: 32,
        orderOffset: 0,
      },
      {
        id: "shoulder-band",
        proceduralSurface: "peer-capsule",
        rotationTarget: { type: "peer", peerGroupId: "shoulder-band", referenceJointId: "left-shoulder" },
        groupId: "torso",
        layerOrder: 20,
        vertices: [],
        orderOffset: 0,
      },
      {
        id: "torso",
        proceduralSurface: "torso",
        proceduralConnection: {
          start: { type: "peer-group", peerGroupId: "shoulder-band" },
          end: { type: "joint", jointId: "waist" },
        },
        torsoExpansion: {
          length: preset.torsoExpansionLength,
          forwardAngle: preset.torsoForwardAngle,
          widthAxis: {
            mode: "centered",
            negativeDistance: preset.shoulderDistance / 2,
            positiveDistance: preset.shoulderDistance / 2,
          },
          lengthAxis: {
            mode: "directional",
            fixedSide: -1,
            negativeDistance: 0,
            positiveDistance: preset.torsoExpansionLength,
          },
        },
        rotationTarget: { type: "child", childJointId: "chest" },
        groupId: "torso",
        layerOrder: 20,
        vertices: [],
        orderOffset: 0,
      },
      {
        id: "waist-hip",
        proceduralSurface: "waist-hip",
        proceduralConnection: {
          start: { type: "joint", jointId: "waist" },
          end: { type: "peer-group", peerGroupId: "hip-band" },
        },
        rotationTarget: { type: "peer", peerGroupId: "hip-band", referenceJointId: "left-hip" },
        groupId: "torso",
        layerOrder: 19,
        vertices: [],
        orderOffset: 0,
      },
      ...createArmFaces("left", -1),
      ...createArmFaces("right", 1),
      ...createLegFaces("left", -1),
      ...createLegFaces("right", 1),
    ],
  };
  for (const joint of rig.joints) {
    joint.baseZ = joint.z;
    const parent = joint.parentJointId ? rig.joints.find((candidate) => candidate.id === joint.parentJointId) : null;
    joint.baseOffset = { x: joint.x, y: joint.y, z: joint.z - (parent?.z ?? 0) };
  }
  rig.bodyViewProfiles = createNeutralBodyViewProfiles(rig.joints);
  return rig;
}

/**
 * Limb spans are parent-child virtual capsules. They initially use the
 * existing camera-facing tube surface (`joints` display), while their shared
 * relationship and fixed origin are available to every editor feature.
 */
function createLimbCapsuleGroups(): Rig["peerGroups"] {
  return [
    { id: "neck-capsule", jointIds: ["neck-base", "head"], relationship: "parent-child" as const, originJointId: "neck-base", sourceFaceId: "neck", virtualCapsule: true, virtualCapsuleDisplay: "joints" as const, interactionMode: "capsule" as const },
    ...(["left", "right"] as const).flatMap((side) => [
    { id: `${side}-upper-arm-capsule`, jointIds: [`${side}-shoulder`, `${side}-elbow`], relationship: "parent-child" as const, originJointId: `${side}-shoulder`, sourceFaceId: `${side}-upper-arm`, virtualCapsule: true, virtualCapsuleDisplay: "joints" as const, interactionMode: "capsule" as const },
    { id: `${side}-lower-arm-capsule`, jointIds: [`${side}-elbow`, `${side}-wrist`], relationship: "parent-child" as const, originJointId: `${side}-elbow`, sourceFaceId: `${side}-lower-arm`, virtualCapsule: true, virtualCapsuleDisplay: "joints" as const, interactionMode: "capsule" as const },
    { id: `${side}-upper-leg-capsule`, jointIds: [`${side}-hip`, `${side}-knee`], relationship: "parent-child" as const, originJointId: `${side}-hip`, sourceFaceId: `${side}-upper-leg`, virtualCapsule: true, virtualCapsuleDisplay: "joints" as const, interactionMode: "capsule" as const },
    { id: `${side}-lower-leg-capsule`, jointIds: [`${side}-knee`, `${side}-ankle`], relationship: "parent-child" as const, originJointId: `${side}-knee`, sourceFaceId: `${side}-lower-leg`, virtualCapsule: true, virtualCapsuleDisplay: "joints" as const, interactionMode: "capsule" as const },
    ]),
  ];
}


function createArmFaces(
  side: "left" | "right",
  orderOffset: number,
): Rig["faces"] {
  return [
    {
      id: `${side}-upper-arm`,
      cameraFacingLimb: { startJointId: `${side}-shoulder`, endJointId: `${side}-elbow` },
      rotationTarget: { type: "child", childJointId: `${side}-elbow` },
      groupId: `${side}-arm`,
      layerOrder: side === "left" ? 20 : 30,
      vertices: [],
      orderOffset,
    },
    {
      id: `${side}-lower-arm`,
      cameraFacingLimb: { startJointId: `${side}-elbow`, endJointId: `${side}-wrist` },
      rotationTarget: { type: "child", childJointId: `${side}-wrist` },
      groupId: `${side}-arm`,
      layerOrder: side === "left" ? 20 : 30,
      vertices: [],
      orderOffset,
    },
  ];
}

function createLegFaces(
  side: "left" | "right",
  orderOffset: number,
): Rig["faces"] {
  return [
    {
      id: `${side}-upper-leg`,
      cameraFacingLimb: { startJointId: `${side}-hip`, endJointId: `${side}-knee` },
      rotationTarget: { type: "child", childJointId: `${side}-knee` },
      groupId: `${side}-leg`,
      layerOrder: side === "left" ? 20 : 30,
      vertices: [],
      orderOffset,
    },
    {
      id: `${side}-lower-leg`,
      cameraFacingLimb: { startJointId: `${side}-knee`, endJointId: `${side}-ankle` },
      rotationTarget: { type: "child", childJointId: `${side}-ankle` },
      groupId: `${side}-leg`,
      layerOrder: side === "left" ? 20 : 30,
      vertices: [],
      orderOffset,
    },
  ];
}
