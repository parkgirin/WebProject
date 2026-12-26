import type { Rig } from "../rig/types.ts";
import {
  DEFAULT_FACE_CHEEKBONE_CENTER, DEFAULT_FACE_CHIN_CENTER, DEFAULT_FACE_FRONT_POINTS,
  DEFAULT_FACE_PROFILE_POINTS, DEFAULT_HEAD_SPHERE_RADIUS,
} from "../rig/head-silhouette.ts";

export type FaceFramePositions = Record<string, Partial<{ x: number; y: number; headZ: number; radius: number }>>;

export interface BasicHeadControl {
  id: string;
  label: string;
  min: number;
  max: number;
  value: number;
  defaultValue: number;
  edit: (value: number) => { positions: FaceFramePositions; skullRadius?: number };
}

/** Snapshot the current geometry so a whole slider gesture uses one reference pose. */
export function getBasicHeadControls(rig: Rig): BasicHeadControl[] {
  const head = rig.joints.find((joint) => joint.id === "head");
  const frame = rig.joints.find((joint) => joint.id === "face-frame");
  const skull = rig.artShapes?.find((shape) => shape.id === "head-base" && shape.kind === "sphere");
  if (!head || !frame || !skull) return [];
  const radius = skull.radius ?? DEFAULT_HEAD_SPHERE_RADIUS;
  const centreY = (skull.vertices[0]?.source === "joint-center" ? skull.vertices[0].offsetY : 0) - frame.y;
  const scale = radius / DEFAULT_HEAD_SPHERE_RADIUS;
  const nodes = new Map(rig.joints.filter((joint) => joint.parentJointId === frame.id).map((joint) => [joint.id, {
    x: joint.x, y: joint.y, headZ: joint.z - head.z, radius: joint.radius,
  }]));
  const jawIds = ["face-front-left-jaw", "face-front-right-jaw"];
  const cheekIds = ["face-front-left-cheek", "face-front-right-cheek"];
  const attachmentIds = ["face-front-left-skull-attach", "face-front-right-skull-attach"];
  const chinId = "face-front-chin";
  const rootId = "face-profile-nasal-root";
  const noseId = "face-profile-nose-tip";
  if (![...jawIds, ...cheekIds, ...attachmentIds, chinId, rootId, noseId].every((id) => nodes.has(id))) return [];
  const chin = nodes.get(chinId)!;
  const root = nodes.get(rootId)!;
  const nose = nodes.get(noseId)!;
  const defaultJaw = DEFAULT_FACE_FRONT_POINTS[0];
  const defaultNose = DEFAULT_FACE_PROFILE_POINTS[1];
  const mean = (ids: string[], axis: "x" | "y" | "headZ") =>
    ids.reduce((sum, id) => sum + (axis === "x" ? Math.abs(nodes.get(id)![axis]) : nodes.get(id)![axis]), 0) / ids.length;

  const move = (positions: FaceFramePositions, ids: string[], axis: "y" | "headZ", delta: number) => {
    for (const id of ids) positions[id] = { ...positions[id], [axis]: nodes.get(id)![axis] + delta };
  };
  const widen = (positions: FaceFramePositions, ids: string[], delta: number) => {
    const width = Math.max(1, mean(ids, "x") + delta);
    for (const [index, id] of ids.entries()) positions[id] = { ...positions[id], x: index === 0 ? -width : width };
  };
  const moveRoot = (positions: FaceFramePositions, axis: "y" | "headZ", delta: number) => {
    const other = axis === "y" ? root.headZ : root.y - centreY;
    const reach = Math.sqrt(Math.max(0, (radius - root.radius) ** 2 - root.x ** 2 - other ** 2));
    const origin = axis === "y" ? centreY : 0;
    positions[rootId] = { [axis]: origin + Math.max(-reach, Math.min(reach, root[axis] - origin + delta)) };
  };
  const control = (id: string, label: string, value: number, defaultValue: number, min: number, max: number,
    apply: (positions: FaceFramePositions, delta: number) => void): BasicHeadControl => ({
    id, label, value, defaultValue, min: Math.min(min, value), max: Math.max(max, value),
    edit: (next) => {
      const positions: FaceFramePositions = {};
      apply(positions, next - value);
      return { positions };
    },
  });

  return [
    control("length", "얼굴 길이", chin.y, centreY + DEFAULT_FACE_CHIN_CENTER.y * scale, centreY + 46 * scale, centreY + 62 * scale,
      (positions, delta) => {
        move(positions, [chinId], "y", delta);
        move(positions, jawIds, "y", delta * 0.7);
        move(positions, cheekIds, "y", delta * 0.25);
      }),
    control("width", "얼굴 너비", mean(cheekIds, "x"), DEFAULT_FACE_CHEEKBONE_CENTER.x * scale, 17 * scale, 31 * scale,
      (positions, delta) => {
        widen(positions, cheekIds, delta);
        widen(positions, jawIds, delta * 0.65);
        widen(positions, attachmentIds, delta * 0.5);
      }),
    {
      id: "skull-size", label: "두개골 크기", value: radius, defaultValue: DEFAULT_HEAD_SPHERE_RADIUS,
      min: Math.min(44, radius), max: Math.max(60, radius),
      edit: (next) => {
        const ratio = next / radius;
        const positions: FaceFramePositions = {};
        for (const [id, node] of nodes) positions[id] = {
          x: node.x * ratio, y: centreY + (node.y - centreY) * ratio,
          headZ: node.headZ * ratio, radius: node.radius * ratio,
        };
        return { positions, skullRadius: next };
      },
    },
    control("cheek", "광대 돌출", mean(cheekIds, "headZ"), DEFAULT_FACE_CHEEKBONE_CENTER.z * scale, 20 * scale, 40 * scale,
      (positions, delta) => move(positions, cheekIds, "headZ", delta)),
    control("jaw-width", "턱 너비", mean(jawIds, "x"), Math.abs(defaultJaw.x) * scale, 18 * scale, 34 * scale,
      (positions, delta) => widen(positions, jawIds, delta)),
    control("chin", "턱 돌출", chin.headZ, DEFAULT_FACE_CHIN_CENTER.z * scale, 28 * scale, 52 * scale,
      (positions, delta) => {
        move(positions, [chinId], "headZ", delta);
        move(positions, jawIds, "headZ", delta * 0.25);
      }),
    control("nose-height", "코 높이", nose.y, centreY + defaultNose.y * scale, centreY + 23 * scale, centreY + 42 * scale,
      (positions, delta) => {
        move(positions, [noseId], "y", delta);
        moveRoot(positions, "y", delta * 0.5);
      }),
    control("nose-depth", "코 돌출", nose.headZ, defaultNose.z * scale, 46 * scale, 70 * scale,
      (positions, delta) => move(positions, [noseId], "headZ", delta)),
    control("depth", "안면 깊이", mean(jawIds, "headZ"), defaultJaw.z * scale, -2 * scale, 17 * scale,
      (positions, delta) => {
        move(positions, [...jawIds, ...cheekIds, chinId, noseId], "headZ", delta);
        moveRoot(positions, "headZ", delta);
      }),
  ];
}
