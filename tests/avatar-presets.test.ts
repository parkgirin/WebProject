import assert from "node:assert/strict";
import test from "node:test";

import { applyAvatarProportionPreset, AVATAR_PROPORTION_PRESETS, DEFAULT_AVATAR_PRESET_ID, getAvatarProportionPreset } from "../src/presets/avatar-presets.ts";
import { createDefaultRig } from "../src/rig/default-rig.ts";
import { DEFAULT_HEAD_SPHERE_RADIUS } from "../src/rig/head-silhouette.ts";
import { captureBodyRelativePose } from "../src/rig/body-relative-pose.ts";
import { getJointParentWorldTransform, getJointWorldTransform } from "../src/rig/geometry.ts";
import { RigState, validateRig } from "../src/rig/rig-state.ts";

const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const DEFAULT_ROOT_Y = 320;
const distance = (state: RigState, firstId: string, secondId: string) => {
  const first = getJointWorldTransform(state.rig, firstId);
  const second = getJointWorldTransform(state.rig, secondId);
  return Math.hypot(second.x - first.x, second.y - first.y);
};
const connectionAngle = (state: RigState, childId: string) => {
  const parent = getJointParentWorldTransform(state.rig, childId)!;
  const child = getJointWorldTransform(state.rig, childId);
  return Math.atan2(child.y - parent.y, child.x - parent.x);
};

test("render batches defer preset-like mutations to one listener notification", () => {
  const state = new RigState(createDefaultRig());
  let notifications = 0;
  state.subscribe(() => { notifications += 1; });

  state.beginHistoryTransaction();
  state.beginRenderBatch();
  state.setJointRadius("waist", 28);
  state.setJointRadius("left-shoulder", 26);
  state.setJointBaseZ("chest", 14);
  state.endHistoryTransaction();

  assert.equal(notifications, 0);
  assert.equal(state.endRenderBatch(), true);
  assert.equal(notifications, 1);
  assert.equal(state.canUndo, true);
});

test("all seven avatar presets apply their app dimensions to a valid rig", () => {
  assert.equal(AVATAR_PROPORTION_PRESETS.length, 7);
  assert.equal(new Set(AVATAR_PROPORTION_PRESETS.map((preset) => preset.id)).size, 7);
  for (const preset of AVATAR_PROPORTION_PRESETS) {
    const state = new RigState(createDefaultRig());
    applyAvatarProportionPreset(state, preset.id);
    close(state.getPeerGroupDistance("shoulder-band")!, preset.shoulderDistance);
    close(state.getPeerGroupDistance("hip-band")!, preset.hipDistance);
    const torsoExpansion = state.rig.faces.find((face) => face.proceduralSurface === "torso")?.torsoExpansion;
    close(torsoExpansion?.length ?? -1, preset.torsoExpansionLength);
    close(torsoExpansion?.forwardAngle ?? -1, preset.torsoForwardAngle);
    assert.deepEqual(torsoExpansion?.widthAxis, {
      mode: "centered", negativeDistance: preset.shoulderDistance / 2,
      positiveDistance: preset.shoulderDistance / 2,
    });
    assert.deepEqual(torsoExpansion?.lengthAxis, {
      mode: "directional", fixedSide: -1, negativeDistance: 0, positiveDistance: preset.torsoExpansionLength,
    });
    const waist = state.getJoint("waist");
    close(waist.radius, preset.armRadius);
    close(waist.radius + (waist.capsuleFlatLengths?.x ?? 0) / 2, preset.waistRadius);
    const leftShoulderJoint = state.getJoint("left-shoulder");
    close(leftShoulderJoint.radius, preset.armRadius);
    close(leftShoulderJoint.capsuleFlatLengths?.x ?? 0, preset.shoulderFlatLength);
    assert.equal(leftShoulderJoint.capsuleFlatAlignment, "peer-outward");
    close(state.getJoint("left-hip").radius, preset.hipRadius);
    close(state.getJoint("left-knee").radius, preset.kneeRadius);
    close(state.getJoint("left-wrist").radius, preset.wristRadius);
    close(state.getJoint("left-ankle").radius, preset.ankleRadius);
    close(state.getJoint("chest").z, preset.depthProfile.chest);
    close(state.getJoint("waist").z, preset.depthProfile.waist);
    close(state.getJoint("pelvis-pivot").z, preset.depthProfile.pelvis);
    close(state.getJoint("left-hip").z, preset.depthProfile.hip);
    close(state.getJoint("left-knee").z, preset.depthProfile.knee);
    close(state.getJoint("left-ankle").z, preset.depthProfile.ankle);
    close(getJointWorldTransform(state.rig, "scene-root").y, DEFAULT_ROOT_Y);
    close(distance(state, "waist", "chest"), preset.chestDistance);
    close(distance(state, "chest", "head"), preset.headDistance);
    close(Math.hypot(state.getJoint("left-elbow").x, state.getJoint("left-elbow").y), preset.armSegmentLength);
    close(distance(state, "left-hip", "left-knee"), preset.upperLegLength);
    close(distance(state, "left-knee", "left-ankle"), preset.lowerLegLength);
    const headShape = state.rig.artShapes?.find((shape) => shape.id === "head-base");
    assert.equal(headShape?.kind, "sphere");
    close(headShape?.radius ?? 0, DEFAULT_HEAD_SPHERE_RADIUS);
    const leftShoulder = getJointWorldTransform(state.rig, "left-shoulder");
    const leftElbow = getJointWorldTransform(state.rig, "left-elbow");
    const leftWrist = getJointWorldTransform(state.rig, "left-wrist");
    const rightShoulder = getJointWorldTransform(state.rig, "right-shoulder");
    const rightElbow = getJointWorldTransform(state.rig, "right-elbow");
    const rightWrist = getJointWorldTransform(state.rig, "right-wrist");
    close(leftShoulder.y, leftElbow.y); close(leftElbow.y, leftWrist.y);
    close(rightShoulder.y, rightElbow.y); close(rightElbow.y, rightWrist.y);
    assert.ok(leftWrist.x < leftElbow.x && leftElbow.x < leftShoulder.x);
    assert.ok(rightShoulder.x < rightElbow.x && rightElbow.x < rightWrist.x);
    assert.deepEqual(validateRig(state.rig), []);
  }
});

test("female presets use a tube-disabled derived capsule instead of breast art shapes", () => {
  const state = new RigState(createDefaultRig());
  applyAvatarProportionPreset(state, "female");
  const breastBand = state.rig.peerGroups.find((group) => group.id === "shoulder-band")?.derivedCapsules
    ?.find((section) => section.id === "breast-band");
  assert.equal(breastBand?.tubeVisible, false);
  close(breastBand?.radius ?? 0, getAvatarProportionPreset("female")!.breasts!.radius);
  assert.equal(state.rig.artShapes?.some((shape) => shape.id.startsWith("avatar-preset-breast-")), false);
});

test("legacy breast capsules are rebased from the shoulder frame to their chest parent", () => {
  const source = new RigState(createDefaultRig());
  applyAvatarProportionPreset(source, "female");
  const legacy = structuredClone(source.rig);
  const shoulderBand = legacy.peerGroups.find((group) => group.id === "shoulder-band")!;
  const chestBand = shoulderBand.derivedCapsules!.find((section) => section.id === "chest-band")!;
  const breastBand = shoulderBand.derivedCapsules!.find((section) => section.id === "breast-band")!;
  // This is the persisted format written before breast-band had an explicit
  // chest parent: its offset is in the shoulder-band frame.
  breastBand.parentSectionId = undefined;
  breastBand.offset = { x: 7, y: 46, z: 19 };

  const restored = new RigState(legacy);
  const migrated = restored.rig.peerGroups.find((group) => group.id === "shoulder-band")!.derivedCapsules!
    .find((section) => section.id === "breast-band")!;
  assert.equal(migrated.parentSectionId, "chest-band");
  close(migrated.offset.x, 7 - chestBand.offset.x);
  close(migrated.offset.y, 46 - chestBand.offset.y);
  close(migrated.offset.z, 19 - chestBand.offset.z);
});

test("avatar preset preserves pose and colors and undoes as one operation", () => {
  const state = new RigState(createDefaultRig());
  state.rotateChildAroundParent("left-elbow", 35);
  state.setFaceColor("torso", "#123456");
  const before = structuredClone(state.rig);
  const beforeAngle = connectionAngle(state, "left-elbow");

  applyAvatarProportionPreset(state, "child-neutral");

  close(connectionAngle(state, "left-elbow"), beforeAngle);
  close(Math.hypot(state.getJoint("left-elbow").x, state.getJoint("left-elbow").y), 69);
  assert.equal(state.getFace("torso").color, "#123456");

  state.undo();
  assert.deepEqual(state.rig, before);
});

test("avatar preset replaces base depth while preserving authored 3D pose offsets and root placement", () => {
  const state = new RigState(createDefaultRig());
  state.moveJoint("scene-root", 340, 280);
  state.setJointAxisRotation("left-knee", "x", 25);
  state.setJointZ("left-knee", 24);
  const rotation = state.getJoint("left-knee").localRotationX;
  const beforePose = captureBodyRelativePose(state.rig).joints.find((joint) => joint.jointId === "left-knee")!;

  applyAvatarProportionPreset(state, "female");

  close(state.getJoint("left-knee").baseZ!, 3);
  close(state.getJoint("left-knee").localRotationX!, rotation!);
  assertSameRelativeJointPose(
    captureBodyRelativePose(state.rig).joints.find((joint) => joint.jointId === "left-knee")!,
    beforePose,
  );
  close(getJointWorldTransform(state.rig, "scene-root").x, 340);
  close(getJointWorldTransform(state.rig, "scene-root").y, 280);

  applyAvatarProportionPreset(state, "child-neutral");
  close(state.getJoint("left-knee").baseZ!, 1);
  assertSameRelativeJointPose(
    captureBodyRelativePose(state.rig).joints.find((joint) => joint.jointId === "left-knee")!,
    beforePose,
  );
});

test("avatar body round-trips do not accumulate deformation in a 3D pose", () => {
  const state = new RigState(createDefaultRig());
  state.setJointAxisRotation("right-elbow", "y", -64);
  state.setJointAxisRotation("left-knee", "x", 31);
  state.setJointAxisRotation("waist", "z", 18);

  applyAvatarProportionPreset(state, "female");
  const firstFemale = structuredClone(state.rig);
  for (let index = 0; index < 4; index += 1) {
    applyAvatarProportionPreset(state, "child-neutral");
    applyAvatarProportionPreset(state, "female");
  }

  for (const expected of firstFemale.joints) {
    const actual = state.getJoint(expected.id);
    close(actual.x, expected.x);
    close(actual.y, expected.y);
    close(actual.z, expected.z);
    close(actual.baseOffset!.x, expected.baseOffset!.x);
    close(actual.baseOffset!.y, expected.baseOffset!.y);
    close(actual.baseOffset!.z, expected.baseOffset!.z);
  }
});

function assertSameRelativeJointPose(
  actual: ReturnType<typeof captureBodyRelativePose>["joints"][number],
  expected: ReturnType<typeof captureBodyRelativePose>["joints"][number],
): void {
  close(actual.lengthScale, expected.lengthScale);
  actual.directionInRestFrame.forEach((value, index) => close(value, expected.directionInRestFrame[index]));
}

test("avatar preset round-trips preserve a posed neck length percentage", () => {
  const state = new RigState(createDefaultRig());
  state.setJointDistancePercent("head", 150);

  applyAvatarProportionPreset(state, "child-neutral");
  close(state.getJointDistancePercent("head"), 150);

  applyAvatarProportionPreset(state, "straight-neutral");
  close(state.getJointDistancePercent("head"), 150);
});

test("legacy rigs infer their previous body depth before preserving a pose offset", () => {
  const state = new RigState(createDefaultRig());
  for (const joint of state.rig.joints) delete joint.baseZ;
  state.setJointZ("right-knee", 18);

  applyAvatarProportionPreset(state, "female");

  close(state.getJoint("right-knee").baseZ!, 3);
  close(state.getJoint("right-knee").z, 21);
});

test("trapezoid female keeps a larger hip joint than its knee", () => {
  const state = new RigState(createDefaultRig());
  applyAvatarProportionPreset(state, "female-trapezoid");
  close(state.getJoint("left-hip").radius, 38.4);
  close(state.getJoint("left-knee").radius, 27);
  close(state.getPeerGroupDistance("hip-band")!, 79.2);
});

test("standard and slim male keep their previous outer arm span while the slim waist remains narrower", () => {
  const standard = AVATAR_PROPORTION_PRESETS.find((preset) => preset.id === "male-standard")!;
  const slim = AVATAR_PROPORTION_PRESETS.find((preset) => preset.id === "male-slim")!;
  close(standard.shoulderDistance / 2 + standard.shoulderFlatLength, 85.5);
  close(slim.shoulderDistance / 2 + slim.shoulderFlatLength, 84.75);
  assert.ok(slim.shoulderDistance < standard.shoulderDistance);
  assert.ok(slim.waistRadius < standard.waistRadius);
  assert.equal(slim.waistRadius, 39);
});

test("straight neutral preserves its outer arm pivots while moving shoulder anchors inward", () => {
  const preset = AVATAR_PROPORTION_PRESETS.find((candidate) => candidate.id === "neutral-straight")!;
  assert.equal(preset.shoulderDistance, 64);
  assert.equal(preset.shoulderDistance / 2 + preset.shoulderFlatLength, 96);
  assert.equal(preset.waistRadius, 62);
  assert.equal(preset.armRadius, preset.hipRadius);
  assert.equal(preset.hipRadius, preset.kneeRadius);
  assert.equal(preset.wristRadius, preset.armRadius);
  assert.equal(preset.ankleRadius, preset.kneeRadius);
  assert.equal(preset.shoulderFlatLength, 64);
  const straightOuterHalfWidth = preset.shoulderDistance / 2 + preset.armRadius;
  const torsoOuterHalfWidth = preset.chestBandDistance / 2 + preset.chestBandRadius;
  assert.equal(preset.waistRadius, torsoOuterHalfWidth);
  assert.equal(preset.hipDistance / 2 + preset.hipRadius, torsoOuterHalfWidth);
  assert.equal(straightOuterHalfWidth, torsoOuterHalfWidth);
  assert.equal(preset.hipDistance - preset.hipRadius * 2, 4);
  assert.equal(preset.shoulderDistance / 2 + preset.shoulderFlatLength - preset.armRadius - torsoOuterHalfWidth, 4);
  assert.deepEqual(preset.depthProfile, { chest: 0, waist: 0, pelvis: 0, hip: 0, knee: 0, ankle: 0 });
});

test("non-straight presets taper the leg and place its knee ahead of the hip", () => {
  for (const preset of AVATAR_PROPORTION_PRESETS) {
    if (preset.id === "neutral-straight") continue;
    assert.ok(preset.kneeRadius < preset.hipRadius, `${preset.id} should taper below the hip`);
    assert.ok(preset.depthProfile.knee > preset.depthProfile.hip, `${preset.id} knee should move forward from the hip`);
    assert.ok(preset.depthProfile.ankle >= preset.depthProfile.hip, `${preset.id} ankle should not remain behind the hip`);
    assert.ok(preset.depthProfile.ankle > preset.depthProfile.knee, `${preset.id} ankle should return behind the knee`);
    assert.ok(preset.wristRadius > preset.armRadius, `${preset.id} wrist should represent a hand`);
    assert.ok(preset.ankleRadius > preset.kneeRadius, `${preset.id} ankle should represent a foot`);
  }
});

test("shoulder capsules keep the previous outer arm pivots while their torso anchors move inward", () => {
  for (const preset of AVATAR_PROPORTION_PRESETS) {
    const previousOuterPivot = ({
      large: 96,
      "male-standard": 85.5,
      "male-slim": 84.75,
      female: 75.75,
      "female-trapezoid": 76.5,
      "neutral-straight": 96,
      "child-neutral": 63,
    } as const)[preset.id];
    close(preset.shoulderDistance / 2 + preset.shoulderFlatLength, previousOuterPivot);
  }
});

test("new rigs are constructed directly with the straight neutral preset", () => {
  assert.equal(DEFAULT_AVATAR_PRESET_ID, "neutral-straight");
  const preset = getAvatarProportionPreset(DEFAULT_AVATAR_PRESET_ID)!;
  const state = new RigState(createDefaultRig());
  close(state.getPeerGroupDistance("shoulder-band")!, preset.shoulderDistance);
  close(state.getPeerGroupDistance("hip-band")!, preset.hipDistance);
  const waist = state.getJoint("waist");
  close(waist.radius, preset.armRadius);
  close(waist.radius + (waist.capsuleFlatLengths?.x ?? 0) / 2, preset.waistRadius);
  const shoulder = state.getJoint("left-shoulder");
  close(shoulder.radius, preset.armRadius);
  close(shoulder.capsuleFlatLengths?.x ?? 0, preset.shoulderFlatLength);
  assert.equal(shoulder.capsuleFlatAlignment, "peer-outward");
  close(state.getJoint("left-hip").radius, preset.hipRadius);
  close(getJointWorldTransform(state.rig, "scene-root").y, preset.rootY);
  close(distance(state, "waist", "chest"), preset.chestDistance);
  close(distance(state, "chest", "head"), preset.headDistance);
  assert.equal(state.canUndo, false);
});

test("applying a built-in avatar removes body-preset-only art shapes", () => {
  const state = new RigState(createDefaultRig());
  state.rig.artShapes!.push({
    id: "body-preset-test-foot",
    kind: "sphere",
    vertices: [{ id: "center", source: "joint-center", jointId: "left-ankle", offsetX: 0, offsetY: 0 }],
    radius: 32,
    groupId: "left-leg",
    layerOrder: 15,
    compositeMode: "paint",
  });

  applyAvatarProportionPreset(state, "neutral-straight");

  assert.equal(state.rig.artShapes?.some((shape) => shape.id.startsWith("body-preset-")), false);
  assert.ok(state.rig.artShapes?.some((shape) => shape.id === "head-base"));
});
