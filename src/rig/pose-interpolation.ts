import { normalizeAngle } from "./geometry.ts";
import type { Rig } from "./types.ts";

export interface PoseKey {
  id: string;
  name: string;
  frame: number;
  rig: Rig;
}

export interface PoseClip {
  id: string;
  name: string;
  fps: number;
  keys: PoseKey[];
  playback?: PosePlaybackSettings;
}

export interface PosePlaybackSettings {
  mode: "ping-pong" | "loop";
  closingFrames: number;
}

export interface PosePlaybackPosition {
  frame: number;
  direction: 1 | -1;
}

export interface PoseSample {
  rig: Rig;
  leftKey: PoseKey;
  rightKey: PoseKey;
  amount: number;
}

/** Interpolate the shortest path between two degree values. */
export function interpolateAngle(from: number, to: number, amount: number): number {
  const delta = ((to - from + 540) % 360) - 180;
  return normalizeAngle(from + delta * amount);
}

/** Build a temporary 2D pose between compatible rig snapshots. */
export function interpolatePoseRig(start: Rig, end: Rig, amount: number): Rig {
  const t = Math.min(1, Math.max(0, amount));
  const result = structuredClone(start);
  const startById = new Map(start.joints.map((joint) => [joint.id, joint]));
  const endById = new Map(end.joints.map((joint) => [joint.id, joint]));
  const localDepthById = new Map<string, number>();

  for (const joint of result.joints) {
    const startJoint = startById.get(joint.id)!;
    const endJoint = endById.get(joint.id);
    if (!endJoint || startJoint.axes.length !== endJoint.axes.length) {
      throw new Error("보간할 두 포즈의 관절 구조가 일치하지 않습니다.");
    }
    if (startJoint.parentJointId && startJoint.parentJointId === endJoint.parentJointId) {
      const startParent = startById.get(startJoint.parentJointId)!;
      const endParent = endById.get(endJoint.parentJointId)!;
      const offset = interpolateJointOffset(
        { x: startJoint.x, y: startJoint.y, z: startJoint.z - startParent.z },
        { x: endJoint.x, y: endJoint.y, z: endJoint.z - endParent.z },
        t,
      );
      joint.x = offset.x;
      joint.y = offset.y;
      localDepthById.set(joint.id, offset.z);
    } else {
      joint.x = lerp(startJoint.x, endJoint.x, t);
      joint.y = lerp(startJoint.y, endJoint.y, t);
      joint.z = lerp(startJoint.z, endJoint.z, t);
    }
    joint.localRotation = interpolateAngle(startJoint.localRotation, endJoint.localRotation, t);
    joint.localRotationX = interpolateAngle(startJoint.localRotationX ?? 0, endJoint.localRotationX ?? 0, t);
    joint.localRotationY = interpolateAngle(startJoint.localRotationY ?? 0, endJoint.localRotationY ?? 0, t);
    joint.radius = lerp(startJoint.radius, endJoint.radius, t);
    if (startJoint.bodyRadius !== undefined && endJoint.bodyRadius !== undefined) {
      joint.bodyRadius = lerp(startJoint.bodyRadius, endJoint.bodyRadius, t);
    }
    if (startJoint.sideRadius !== undefined && endJoint.sideRadius !== undefined) {
      joint.sideRadius = lerp(startJoint.sideRadius, endJoint.sideRadius, t);
    }
    if (joint.capsuleFlatLengths) {
      for (const axis of joint.capsuleFlatAxes ?? []) {
        const startLength = startJoint.capsuleFlatLengths?.[axis];
        const endLength = endJoint.capsuleFlatLengths?.[axis];
        if (startLength !== undefined && endLength !== undefined) {
          joint.capsuleFlatLengths[axis] = lerp(startLength, endLength, t);
        }
      }
    }
    joint.bodyVisible = t < 1 ? startJoint.bodyVisible : endJoint.bodyVisible;
    joint.color = interpolateColor(resolveJointColor(start, startJoint.id), resolveJointColor(end, endJoint.id), t);
    delete joint.paletteId;

    for (const axis of joint.axes) {
      const startAxis = startJoint.axes.find((candidate) => candidate.id === axis.id);
      const endAxis = endJoint.axes.find((candidate) => candidate.id === axis.id);
      if (!startAxis || !endAxis) throw new Error("보간할 두 포즈의 축선 구조가 일치하지 않습니다.");
      axis.angle = interpolateAngle(startAxis.angle, endAxis.angle, t);
      if (startAxis.length !== undefined || endAxis.length !== undefined) {
        axis.length = lerp(startAxis.length ?? startJoint.radius, endAxis.length ?? endJoint.radius, t);
      }
    }
  }

  const resultById = new Map(result.joints.map((joint) => [joint.id, joint]));
  const resolvedDepths = new Set<string>();
  const resolveDepth = (jointId: string): number => {
    const joint = resultById.get(jointId)!;
    if (resolvedDepths.has(jointId)) return joint.z;
    const localDepth = localDepthById.get(jointId);
    if (joint.parentJointId && localDepth !== undefined) {
      joint.z = resolveDepth(joint.parentJointId) + localDepth;
    }
    resolvedDepths.add(jointId);
    return joint.z;
  };
  for (const joint of result.joints) resolveDepth(joint.id);

  result.worldRotation = {
    x: interpolateAngle(start.worldRotation?.x ?? 0, end.worldRotation?.x ?? 0, t),
    y: interpolateAngle(start.worldRotation?.y ?? 0, end.worldRotation?.y ?? 0, t),
    z: interpolateAngle(start.worldRotation?.z ?? 0, end.worldRotation?.z ?? 0, t),
  };

  result.defaultColor = interpolateColor(start.defaultColor, end.defaultColor, t);
  const endFaces = new Map(end.faces.map((face) => [face.id, face]));
  for (const face of result.faces) {
    const endFace = endFaces.get(face.id);
    if (!endFace) throw new Error("보간할 두 포즈의 면 구조가 일치하지 않습니다.");
    face.visible = t < 1 ? start.faces.find((candidate) => candidate.id === face.id)?.visible
      : endFace.visible;
    face.color = interpolateColor(resolveFaceColor(start, face.id), resolveFaceColor(end, face.id), t);
    delete face.paletteId;
  }
  const endShapes = new Map((end.artShapes ?? []).map((shape) => [shape.id, shape]));
  for (const shape of result.artShapes ?? []) {
    const endShape = endShapes.get(shape.id);
    if (!endShape || shape.kind !== endShape.kind || shape.vertices.length !== endShape.vertices.length) throw new Error("보간할 두 포즈의 도형 구조가 일치하지 않습니다.");
    shape.visible = t < 1 ? shape.visible : endShape.visible;
    for (const vertex of shape.vertices) {
      const other = endShape.vertices.find((candidate) => candidate.id === vertex.id);
      if (!other || other.source !== vertex.source) throw new Error("보간할 두 포즈의 도형 꼭짓점 구조가 일치하지 않습니다.");
      if (vertex.source === "self" && other.source === "self" || vertex.source === "root" && other.source === "root") {
        vertex.x = lerp(vertex.x, other.x, t);
        vertex.y = lerp(vertex.y, other.y, t);
      } else if ((vertex.source === "axis-point" && other.source === "axis-point") || (vertex.source === "joint-center" && other.source === "joint-center")) {
        vertex.offsetX = lerp(vertex.offsetX, other.offsetX, t);
        vertex.offsetY = lerp(vertex.offsetY, other.offsetY, t);
      }
    }
    shape.color = interpolateColor(resolveColor(start, shape.color, shape.paletteId), resolveColor(end, endShape.color, endShape.paletteId), t);
    if (shape.kind === "line" && endShape.kind === "line") {
      shape.strokeWidth = lerp(shape.strokeWidth ?? 1, endShape.strokeWidth ?? 1, t);
    }
    if (shape.kind === "circle" && endShape.kind === "circle") {
      shape.radiusX = lerp(shape.radiusX ?? 1, endShape.radiusX ?? 1, t);
      shape.radiusY = lerp(shape.radiusY ?? 1, endShape.radiusY ?? 1, t);
    }
    if (shape.kind === "sphere" && endShape.kind === "sphere") {
      shape.radius = lerp(shape.radius ?? 1, endShape.radius ?? 1, t);
    }
    delete shape.paletteId;
  }
  return result;
}

/** Apply the project's current fixed output view without replacing animated pose or world rotation. */
export function applyFixedOutputView(sampledRig: Rig, outputView: Rig): Rig {
  const result = structuredClone(sampledRig);
  result.viewYRotation = outputView.viewYRotation;
  result.perspectiveEnabled = outputView.perspectiveEnabled;
  result.projectionStrength = outputView.projectionStrength;
  result.outputPivot = structuredClone(outputView.outputPivot);
  return result;
}

export function createPoseKey(id: string, name: string, frame: number, rig: Rig): PoseKey {
  if (!id.trim() || !name.trim()) throw new Error("키프레임 ID와 이름이 필요합니다.");
  if (!Number.isInteger(frame) || frame < 0) throw new Error("키프레임 위치는 0 이상의 정수여야 합니다.");
  return { id, name, frame, rig: structuredClone(rig) };
}

export function addPoseKey(clip: PoseClip, key: PoseKey): PoseClip {
  if (clip.keys.some((candidate) => candidate.id === key.id)) throw new Error("같은 키프레임 ID가 이미 있습니다.");
  if (clip.keys.some((candidate) => candidate.frame === key.frame)) throw new Error("같은 프레임에 키프레임이 이미 있습니다.");
  if (clip.keys[0]) assertCompatibleRig(clip.keys[0].rig, key.rig);
  return { ...clip, keys: [...clip.keys, structuredClone(key)].sort((a, b) => a.frame - b.frame) };
}

/** Reorder key poses while retaining the clip's existing frame slots and segment durations. */
export function reorderPoseKey(
  clip: PoseClip,
  movedKeyId: string,
  targetKeyId: string,
  insertAfter: boolean,
): PoseClip {
  const ordered = [...clip.keys].sort((a, b) => a.frame - b.frame);
  const moved = ordered.find((key) => key.id === movedKeyId);
  if (!moved || movedKeyId === targetKeyId) return clip;
  const frames = ordered.map((key) => key.frame);
  const remaining = ordered.filter((key) => key.id !== movedKeyId);
  const targetIndex = remaining.findIndex((key) => key.id === targetKeyId);
  if (targetIndex < 0) return clip;
  remaining.splice(targetIndex + (insertAfter ? 1 : 0), 0, moved);
  return {
    ...clip,
    keys: remaining.map((key, index) => ({ ...key, frame: frames[index] })),
  };
}

export function samplePoseClip(clip: PoseClip, frame: number): PoseSample {
  if (clip.keys.length === 0) throw new Error("샘플링할 키프레임이 없습니다.");
  const keys = [...clip.keys].sort((a, b) => a.frame - b.frame);
  const currentFrame = Number.isFinite(frame) ? frame : keys[0].frame;
  if (currentFrame <= keys[0].frame) {
    return { rig: structuredClone(keys[0].rig), leftKey: keys[0], rightKey: keys[0], amount: 0 };
  }
  const last = keys[keys.length - 1];
  if (currentFrame >= last.frame) {
    return { rig: structuredClone(last.rig), leftKey: last, rightKey: last, amount: 0 };
  }
  const rightIndex = keys.findIndex((key) => key.frame >= currentFrame);
  const rightKey = keys[rightIndex];
  const leftKey = keys[rightIndex - 1];
  if (rightKey.frame === currentFrame) {
    return { rig: structuredClone(rightKey.rig), leftKey: rightKey, rightKey, amount: 0 };
  }
  const amount = (currentFrame - leftKey.frame) / (rightKey.frame - leftKey.frame);
  return { rig: interpolatePoseRig(leftKey.rig, rightKey.rig, amount), leftKey, rightKey, amount };
}

export function getPosePlaybackSettings(clip: PoseClip): PosePlaybackSettings {
  return clip.playback ?? { mode: "ping-pong", closingFrames: 6 };
}

/** Sample the ordinary timeline or the optional closing segment from the last key back to the first. */
export function samplePosePlayback(clip: PoseClip, frame: number): PoseSample {
  const keys = [...clip.keys].sort((a, b) => a.frame - b.frame);
  if (keys.length === 0) throw new Error("샘플링할 키프레임이 없습니다.");
  const settings = getPosePlaybackSettings(clip);
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (settings.mode !== "loop" || frame <= last.frame || keys.length < 2) return samplePoseClip(clip, frame);
  const amount = Math.min(1, Math.max(0, (frame - last.frame) / settings.closingFrames));
  return {
    rig: interpolatePoseRig(last.rig, first.rig, amount),
    leftKey: last,
    rightKey: first,
    amount,
  };
}

/** Advance a discrete playhead, wrapping through a closing segment or reflecting for ping-pong playback. */
export function advancePosePlayback(
  clip: PoseClip,
  frame: number,
  direction: 1 | -1,
  elapsedFrames: number,
): PosePlaybackPosition {
  const keys = [...clip.keys].sort((a, b) => a.frame - b.frame);
  if (keys.length < 2) return { frame: keys[0]?.frame ?? 0, direction: 1 };
  const firstFrame = keys[0].frame;
  const lastFrame = keys[keys.length - 1].frame;
  const span = lastFrame - firstFrame;
  const steps = Math.max(0, elapsedFrames);
  const settings = getPosePlaybackSettings(clip);

  if (settings.mode === "loop") {
    const cycleLength = span + settings.closingFrames;
    return { frame: firstFrame + positiveModulo(frame - firstFrame + steps, cycleLength), direction: 1 };
  }

  const cycleLength = span * 2;
  const pathPosition = direction === 1 ? frame - firstFrame : span + lastFrame - frame;
  const next = positiveModulo(pathPosition + steps, cycleLength);
  if (next === 0) return { frame: firstFrame, direction: 1 };
  if (next < span) return { frame: firstFrame + next, direction: 1 };
  return { frame: lastFrame - (next - span), direction: -1 };
}

/** Enumerate one complete baked playback cycle without duplicating the first frame at the end. */
export function getPosePlaybackFrames(clip: PoseClip): number[] {
  const keys = [...clip.keys].sort((a, b) => a.frame - b.frame);
  if (keys.length === 0) return [];
  if (keys.length === 1) return [keys[0].frame];
  const firstFrame = keys[0].frame;
  const lastFrame = keys[keys.length - 1].frame;
  const forward = Array.from({ length: lastFrame - firstFrame + 1 }, (_, index) => firstFrame + index);
  const settings = getPosePlaybackSettings(clip);
  if (settings.mode === "loop") {
    return [...forward, ...Array.from({ length: Math.max(0, settings.closingFrames - 1) }, (_, index) => lastFrame + index + 1)];
  }
  return [...forward, ...forward.slice(1, -1).reverse()];
}

export function interpolateColor(from: string, to: string, amount: number): string {
  const start = parseHexColor(from);
  const end = parseHexColor(to);
  const t = Math.min(1, Math.max(0, amount));
  const channels = start.map((value, index) => {
    const linear = lerp(srgbToLinear(value), srgbToLinear(end[index]), t);
    return Math.round(linearToSrgb(linear));
  });
  return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function assertCompatibleRig(start: Rig, end: Rig): void {
  if (start.joints.length !== end.joints.length || start.faces.length !== end.faces.length
    || (start.artShapes ?? []).length !== (end.artShapes ?? []).length) {
    throw new Error("키프레임의 리그 구조가 일치하지 않습니다.");
  }
  const endJoints = new Map(end.joints.map((joint) => [joint.id, joint]));
  for (const joint of start.joints) {
    const other = endJoints.get(joint.id);
    if (!other || joint.parentJointId !== other.parentJointId
      || JSON.stringify(joint.parentAnchor ?? null) !== JSON.stringify(other.parentAnchor ?? null)
      || joint.axes.length !== other.axes.length
      || joint.axes.some((axis) => !other.axes.some((candidate) => candidate.id === axis.id))) {
      throw new Error("키프레임의 관절·축 구조가 일치하지 않습니다.");
    }
  }
  const endFaceIds = new Set(end.faces.map((face) => face.id));
  if (start.faces.some((face) => !endFaceIds.has(face.id))) throw new Error("키프레임의 면 구조가 일치하지 않습니다.");
  const endShapes = new Map((end.artShapes ?? []).map((shape) => [shape.id, shape]));
  if ((start.artShapes ?? []).some((shape) => {
    const other = endShapes.get(shape.id);
    return !other || shape.kind !== other.kind
      || (shape.compositeMode ?? "paint") !== (other.compositeMode ?? "paint")
      || (shape.compositeGroupId ?? `composite-${shape.id}`) !== (other.compositeGroupId ?? `composite-${other.id}`)
      || shape.vertices.length !== other.vertices.length || shape.vertices.some((vertex) => {
      const candidate = other.vertices.find((endVertex) => endVertex.id === vertex.id);
      return !candidate || JSON.stringify(structuralVertex(vertex)) !== JSON.stringify(structuralVertex(candidate));
    });
  })) throw new Error("키프레임의 도형 구조가 일치하지 않습니다.");
  const compositeStructure = (rig: Rig) => (rig.artCompositeGroups ?? [])
    .map((group) => ({ id: group.id, parentGroupId: group.parentGroupId ?? null, compositeMode: group.compositeMode ?? "paint" }))
    .sort((first, second) => first.id.localeCompare(second.id));
  if (JSON.stringify(compositeStructure(start)) !== JSON.stringify(compositeStructure(end))) {
    throw new Error("키프레임의 도형 합성 구조가 일치하지 않습니다.");
  }
}

function structuralVertex(vertex: NonNullable<Rig["artShapes"]>[number]["vertices"][number]) {
  if (vertex.source === "self") return { source: vertex.source };
  if (vertex.source === "root") return { source: vertex.source, rootJointId: vertex.rootJointId };
  if (vertex.source === "joint-center") return { source: vertex.source, jointId: vertex.jointId };
  return { source: vertex.source, jointId: vertex.jointId, axisId: vertex.axisId, side: vertex.side };
}

function resolveJointColor(rig: Rig, jointId: string): string {
  const joint = rig.joints.find((candidate) => candidate.id === jointId)!;
  return resolveColor(rig, joint.color, joint.paletteId);
}

function resolveFaceColor(rig: Rig, faceId: string): string {
  const face = rig.faces.find((candidate) => candidate.id === faceId)!;
  return resolveColor(rig, face.color, face.paletteId);
}

function resolveColor(rig: Rig, color?: string, paletteId?: string): string {
  return color ?? rig.palette.find((entry) => entry.id === paletteId)?.color ?? rig.defaultColor;
}

function parseHexColor(value: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  if (!match) throw new Error(`보간할 수 없는 색상입니다: ${value}`);
  return [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16)) as [number, number, number];
}

function srgbToLinear(value: number): number {
  const channel = value / 255;
  return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  const channel = value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055;
  return Math.min(255, Math.max(0, channel * 255));
}

function interpolateJointOffset(
  start: { x: number; y: number; z: number },
  end: { x: number; y: number; z: number },
  amount: number,
): { x: number; y: number; z: number } {
  const startDistance = Math.hypot(start.x, start.y, start.z);
  const endDistance = Math.hypot(end.x, end.y, end.z);
  const tolerance = Math.max(1, startDistance, endDistance) * 1e-9;
  if (startDistance <= tolerance || endDistance <= tolerance) {
    return {
      x: lerp(start.x, end.x, amount),
      y: lerp(start.y, end.y, amount),
      z: lerp(start.z, end.z, amount),
    };
  }

  const from = { x: start.x / startDistance, y: start.y / startDistance, z: start.z / startDistance };
  const to = { x: end.x / endDistance, y: end.y / endDistance, z: end.z / endDistance };
  const dot = Math.min(1, Math.max(-1, from.x * to.x + from.y * to.y + from.z * to.z));
  let direction: { x: number; y: number; z: number };
  if (dot > 1 - 1e-9) {
    direction = normalizeVector({
      x: lerp(from.x, to.x, amount),
      y: lerp(from.y, to.y, amount),
      z: lerp(from.z, to.z, amount),
    });
  } else if (dot < -1 + 1e-9) {
    const perpendicular = perpendicularUnitVector(from);
    const angle = Math.PI * amount;
    direction = {
      x: from.x * Math.cos(angle) + perpendicular.x * Math.sin(angle),
      y: from.y * Math.cos(angle) + perpendicular.y * Math.sin(angle),
      z: from.z * Math.cos(angle) + perpendicular.z * Math.sin(angle),
    };
  } else {
    const angle = Math.acos(dot);
    const sine = Math.sin(angle);
    const fromWeight = Math.sin((1 - amount) * angle) / sine;
    const toWeight = Math.sin(amount * angle) / sine;
    direction = {
      x: from.x * fromWeight + to.x * toWeight,
      y: from.y * fromWeight + to.y * toWeight,
      z: from.z * fromWeight + to.z * toWeight,
    };
  }
  const distance = lerp(startDistance, endDistance, amount);
  return { x: direction.x * distance, y: direction.y * distance, z: direction.z * distance };
}

function normalizeVector(vector: { x: number; y: number; z: number }) {
  const length = Math.hypot(vector.x, vector.y, vector.z) || 1;
  return { x: vector.x / length, y: vector.y / length, z: vector.z / length };
}

function perpendicularUnitVector(vector: { x: number; y: number; z: number }) {
  const reference = Math.abs(vector.x) <= Math.abs(vector.y) && Math.abs(vector.x) <= Math.abs(vector.z)
    ? { x: 1, y: 0, z: 0 }
    : Math.abs(vector.y) <= Math.abs(vector.z)
      ? { x: 0, y: 1, z: 0 }
      : { x: 0, y: 0, z: 1 };
  return normalizeVector({
    x: vector.y * reference.z - vector.z * reference.y,
    y: vector.z * reference.x - vector.x * reference.z,
    z: vector.x * reference.y - vector.y * reference.x,
  });
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}
