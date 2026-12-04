import type { RigState } from "../rig/rig-state.ts";
import { captureBodyRelativePose, restoreBodyRelativePose } from "../rig/body-relative-pose.ts";

export type AvatarPresetId =
  | "large"
  | "male-standard"
  | "male-slim"
  | "female"
  | "female-trapezoid"
  | "neutral-straight"
  | "child-neutral";

/** New documents are constructed directly from this preset. */
export const DEFAULT_AVATAR_PRESET_ID: AvatarPresetId = "neutral-straight";

export interface AvatarProportionPreset {
  id: AvatarPresetId;
  name: string;
  description: string;
  rootY: number;
  shoulderDistance: number;
  shoulderFlatLength: number;
  waistRadius: number;
  hipDistance: number;
  armRadius: number;
  wristRadius: number;
  hipRadius: number;
  kneeRadius: number;
  ankleRadius: number;
  /** Virtual capsule joining the shoulder band to the waist section. */
  chestBandDistance: number;
  chestBandRadius: number;
  chestBandOffset: number;
  chestBandDepth: number;
  breasts?: { radius: number; verticalOffset: number; depthOffset: number };
  chestDistance: number;
  torsoExpansionLength: number;
  torsoForwardAngle: number;
  headDistance: number;
  armSegmentLength: number;
  upperLegLength: number;
  lowerLegLength: number;
  /** Absolute joint depths used to preserve this body type's side silhouette. */
  depthProfile: {
    chest: number;
    waist: number;
    pelvis: number;
    hip: number;
    knee: number;
    ankle: number;
  };
}

const ADULT_LENGTHS = {
  rootY: 320,
  chestDistance: 96,
  torsoExpansionLength: 48,
  torsoForwardAngle: 7,
  headDistance: 84,
  armSegmentLength: 96,
  upperLegLength: 120,
  lowerLegLength: 150,
} as const;

export const AVATAR_PROPORTION_PRESETS: readonly AvatarProportionPreset[] = [
  { id: "large", name: "남성 · 큰 체격", description: "넓어진 어깨와 큰 체격", ...ADULT_LENGTHS,
    shoulderDistance: 150, shoulderFlatLength: 21, waistRadius: 48, hipDistance: 62.4, armRadius: 24, wristRadius: 27, hipRadius: 30, kneeRadius: 27, ankleRadius: 30, chestBandDistance: 90, chestBandRadius: 28, chestBandOffset: 48, chestBandDepth: 3,
    torsoExpansionLength: 54, torsoForwardAngle: 12,
    depthProfile: { chest: 0, waist: 5, pelvis: -7, hip: -12, knee: 3, ankle: 5 } },
  { id: "male-standard", name: "남성 · 표준", description: "표준 균형형", ...ADULT_LENGTHS,
    shoulderDistance: 136, shoulderFlatLength: 17.5, waistRadius: 42, hipDistance: 63, armRadius: 21, wristRadius: 24, hipRadius: 28.5, kneeRadius: 25.5, ankleRadius: 28, chestBandDistance: 78, chestBandRadius: 24, chestBandOffset: 48, chestBandDepth: 2,
    depthProfile: { chest: 0, waist: 4, pelvis: -6, hip: -10, knee: 2, ankle: 4 } },
  { id: "male-slim", name: "남성 · 슬림", description: "기본 여성체와 같은 인물의 남성형", ...ADULT_LENGTHS,
    shoulderDistance: 134, shoulderFlatLength: 17.75, waistRadius: 39, hipDistance: 66, armRadius: 19.5, wristRadius: 22, hipRadius: 28.5, kneeRadius: 24.5, ankleRadius: 27, chestBandDistance: 76, chestBandRadius: 22, chestBandOffset: 48, chestBandDepth: 2,
    torsoExpansionLength: 45, torsoForwardAngle: 6,
    depthProfile: { chest: 0, waist: 5, pelvis: -5, hip: -9, knee: 3, ankle: 5 } },
  { id: "female", name: "여성 · 표준", description: "슬림 남성체와 같은 인물의 여성형", ...ADULT_LENGTHS,
    shoulderDistance: 112, shoulderFlatLength: 19.75, waistRadius: 36, hipDistance: 72, armRadius: 19.5, wristRadius: 22, hipRadius: 31, kneeRadius: 24, ankleRadius: 27, chestBandDistance: 66, chestBandRadius: 21, chestBandOffset: 48, chestBandDepth: 3, breasts: { radius: 22, verticalOffset: -18, depthOffset: 14 },
    torsoExpansionLength: 45, torsoForwardAngle: 6,
    depthProfile: { chest: 0, waist: 6, pelvis: -8, hip: -14, knee: 3, ankle: 5 } },
  { id: "female-trapezoid", name: "여성 · 하체 넓음", description: "고관절에서 무릎까지 점진 축소", ...ADULT_LENGTHS,
    shoulderDistance: 120, shoulderFlatLength: 16.5, waistRadius: 36, hipDistance: 79.2, armRadius: 21, wristRadius: 24, hipRadius: 38.4, kneeRadius: 27, ankleRadius: 30, chestBandDistance: 68, chestBandRadius: 22, chestBandOffset: 48, chestBandDepth: 3, breasts: { radius: 24, verticalOffset: -18, depthOffset: 15 },
    torsoExpansionLength: 45, torsoForwardAngle: 7,
    depthProfile: { chest: 0, waist: 6, pelvis: -10, hip: -18, knee: 4, ankle: 6 } },
  { id: "neutral-straight", name: "중성 · 직선형", description: "굴곡이 적은 기본 픽토그램형", ...ADULT_LENGTHS,
    shoulderDistance: 64, shoulderFlatLength: 64, waistRadius: 62, hipDistance: 64, armRadius: 30, wristRadius: 30, hipRadius: 30, kneeRadius: 30, ankleRadius: 30, chestBandDistance: 64, chestBandRadius: 30, chestBandOffset: 48, chestBandDepth: 0,
    torsoExpansionLength: 48, torsoForwardAngle: 4,
    depthProfile: { chest: 0, waist: 0, pelvis: 0, hip: 0, knee: 0, ankle: 0 } },
  { id: "child-neutral", name: "중성 · 아동", description: "성별 구분 없는 4등신", rootY: 422,
    shoulderDistance: 96, shoulderFlatLength: 15, waistRadius: 42, hipDistance: 50.4, armRadius: 18, wristRadius: 20, hipRadius: 24, kneeRadius: 21, ankleRadius: 23, chestBandDistance: 56, chestBandRadius: 19, chestBandOffset: 42, chestBandDepth: 1,
    chestDistance: 84, torsoExpansionLength: 39, torsoForwardAngle: 4, headDistance: 78, armSegmentLength: 69, upperLegLength: 78, lowerLegLength: 96,
    depthProfile: { chest: 0, waist: 2, pelvis: -3, hip: -5, knee: 1, ankle: 3 } },
];

export function getAvatarProportionPreset(id: string): AvatarProportionPreset | null {
  return AVATAR_PROPORTION_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Apply dimensions while preserving the current connection directions, rotations, pivot offsets, and colors. */
export function applyAvatarProportionPreset(state: RigState, presetId: AvatarPresetId): void {
  const preset = getAvatarProportionPreset(presetId);
  if (!preset) return;
  const preservedPose = captureBodyRelativePose(state.rig);
  const previousDepthProfile = inferCurrentAvatarPreset(state).depthProfile;
  state.beginHistoryTransaction();
  try {
    state.rig.artShapes = (state.rig.artShapes ?? []).filter((shape) => !shape.id.startsWith("body-preset-") && !shape.id.startsWith("avatar-preset-"));
    setDistance(state, "pelvis-pivot", "scene-root", 60);
    setDistance(state, "waist", "pelvis-pivot", 60);
    // rootY is an initial document placement, not a body dimension. Applying a
    // body type to an authored pose must not move the character in the scene.
    setDistance(state, "chest", "waist", preset.chestDistance);
    setDistance(state, "head", "chest", preset.headDistance);
    state.setPeerGroupDistance("shoulder-band", preset.shoulderDistance);
    state.setPeerGroupDistance("hip-band", preset.hipDistance);
    const torsoFace = state.rig.faces.find((face) => face.proceduralSurface === "torso");
    if (torsoFace) torsoFace.torsoExpansion = {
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
    };
    const shoulderBand = state.rig.peerGroups.find((group) => group.id === "shoulder-band");
    if (shoulderBand) {
      const chestBand = { id: "chest-band", offset: { x: 0, y: preset.chestBandOffset, z: preset.chestBandDepth }, negativeDistance: preset.chestBandDistance / 2, positiveDistance: preset.chestBandDistance / 2, radius: preset.chestBandRadius };
      shoulderBand.derivedCapsules = [
        chestBand,
        ...(preset.breasts ? [{
          id: "breast-band",
          parentSectionId: "chest-band",
          offset: { x: 0, y: preset.breasts.verticalOffset, z: preset.breasts.depthOffset },
          negativeDistance: chestBand.negativeDistance,
          positiveDistance: chestBand.positiveDistance,
          radius: preset.breasts.radius,
          tubeVisible: false,
        }] : []),
      ];
    }

    for (const side of ["left", "right"] as const) {
      setDistance(state, `${side}-elbow`, `${side}-shoulder`, preset.armSegmentLength);
      setDistance(state, `${side}-wrist`, `${side}-elbow`, preset.armSegmentLength);
      setDistance(state, `${side}-knee`, `${side}-hip`, preset.upperLegLength);
      setDistance(state, `${side}-ankle`, `${side}-knee`, preset.lowerLegLength);
    }

    state.setJointRadius("head", 18);
    state.setJointRadius("chest", 18);
    // The waist joint radius is the capsule's side-visible thickness. Preserve
    // the authored front half-width by assigning the remaining span to X.
    state.setJointRadius("waist", preset.armRadius);
    for (const axis of ["x", "y", "z"] as const) state.setJointSurfaceScale("waist", axis, 1);
    state.setJointCapsuleFlatAxis("waist", "x", true);
    state.setJointCapsuleFlatLength("waist", "x", Math.max(0, (preset.waistRadius - preset.armRadius) * 2));
    for (const side of ["left", "right"] as const) {
      for (const part of ["shoulder", "elbow"] as const) {
        state.setJointRadius(`${side}-${part}`, preset.armRadius);
      }
      state.setJointRadius(`${side}-wrist`, preset.wristRadius);
      state.setJointCapsuleFlatAxis(`${side}-shoulder`, "x", true);
      state.setJointCapsuleFlatLength(`${side}-shoulder`, "x", preset.shoulderFlatLength);
      state.setJointRadius(`${side}-hip`, preset.hipRadius);
      state.setJointRadius(`${side}-knee`, preset.kneeRadius);
      state.setJointRadius(`${side}-ankle`, preset.ankleRadius);
    }
    applyDepthProfile(state, preset, previousDepthProfile);
    restoreBodyRelativePose(state, preservedPose);
  } finally {
    state.endHistoryTransaction();
  }
}

function applyDepthProfile(
  state: RigState,
  preset: AvatarProportionPreset,
  previous: AvatarProportionPreset["depthProfile"],
): void {
  const depth = preset.depthProfile;
  const assignments: Array<[string, number]> = [
    ["scene-root", 0],
    ["pelvis-pivot", depth.pelvis],
    ["waist", depth.waist],
    ["chest", depth.chest],
    ["head", depth.chest],
    ["left-shoulder", depth.chest], ["right-shoulder", depth.chest],
    ["left-elbow", depth.chest], ["right-elbow", depth.chest],
    ["left-wrist", depth.chest], ["right-wrist", depth.chest],
    ["left-hip", depth.hip], ["right-hip", depth.hip],
    ["left-knee", depth.knee], ["right-knee", depth.knee],
    ["left-ankle", depth.ankle], ["right-ankle", depth.ankle],
  ];
  for (const [jointId, z] of assignments) {
    state.setJointBaseZ(jointId, z, depthForJoint(previous, jointId));
  }
}

function depthForJoint(depth: AvatarProportionPreset["depthProfile"], jointId: string): number {
  if (jointId === "scene-root") return 0;
  if (jointId === "pelvis-pivot") return depth.pelvis;
  if (jointId === "waist") return depth.waist;
  if (jointId === "left-hip" || jointId === "right-hip") return depth.hip;
  if (jointId === "left-knee" || jointId === "right-knee") return depth.knee;
  if (jointId === "left-ankle" || jointId === "right-ankle") return depth.ankle;
  return depth.chest;
}

/** Identify the legacy body baseline before baseZ became part of saved rigs. */
function inferCurrentAvatarPreset(state: RigState): AvatarProportionPreset {
  const value = (jointId: string) => state.getJoint(jointId).baseDistance
    ?? Math.hypot(state.getJoint(jointId).x, state.getJoint(jointId).y);
  const measurements = {
    chest: value("chest"), head: value("head"), arm: value("left-elbow"),
    upperLeg: value("left-knee"), lowerLeg: value("left-ankle"),
    armRadius: state.getJoint("left-elbow").radius,
    hipRadius: state.getJoint("left-hip").radius,
  };
  const score = (candidate: AvatarProportionPreset) => [
    [measurements.chest, candidate.chestDistance], [measurements.head, candidate.headDistance],
    [measurements.arm, candidate.armSegmentLength], [measurements.upperLeg, candidate.upperLegLength],
    [measurements.lowerLeg, candidate.lowerLegLength], [measurements.armRadius, candidate.armRadius],
    [measurements.hipRadius, candidate.hipRadius],
  ].reduce((sum, [actual, expected]) => sum + Math.abs(actual - expected) / Math.max(1, expected), 0);
  return AVATAR_PROPORTION_PRESETS.reduce((best, candidate) => score(candidate) < score(best) ? candidate : best);
}

function setDistance(state: RigState, movingId: string, anchorId: string, distance: number): void {
  state.setJointBaseDistance(movingId, distance);
}
