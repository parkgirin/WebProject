import type { Point } from "../rig/geometry.ts";
import type { ArtCompositeMode } from "../rig/types.ts";

type Operand = {
  id: string;
  mode: ArtCompositeMode;
  order: number;
  ownerAt: (point: Point) => string | null;
  paintedIds: string[];
};

export interface ArtVisibilityShape {
  id: string;
  groupId: string;
  mode: ArtCompositeMode;
  order: number;
  covers: (point: Point) => boolean;
}

export interface ArtVisibilityGroup {
  id: string;
  parentGroupId?: string;
  compositeMode?: ArtCompositeMode;
  layerOrder?: number;
}

/** Apply the existing intersection/cutout/overlay group operations before
 * a shape can claim a point in the shared depth calculation. */
export function resolveArtVisibility(shapes: readonly ArtVisibilityShape[], groups: readonly ArtVisibilityGroup[]) {
  const byGroup = new Map(groups.map((group) => [group.id, group]));
  const groupIds = new Set([...shapes.map((shape) => shape.groupId), ...groups.map((group) => group.id)]);
  const compiled = new Map<string, Operand | null>();
  const compile = (id: string, visiting = new Set<string>()): Operand | null => {
    if (compiled.has(id)) return compiled.get(id)!;
    if (visiting.has(id)) return null;
    const next = new Set(visiting).add(id);
    const operands: Operand[] = shapes.filter((shape) => shape.groupId === id).map((shape) => ({
      id: shape.id, mode: shape.mode, order: shape.order, paintedIds: [shape.id],
      ownerAt: (point) => shape.covers(point) ? shape.id : null,
    }));
    for (const group of groups.filter((candidate) => candidate.parentGroupId === id)) {
      const child = compile(group.id, next);
      if (child) operands.push(child);
    }
    operands.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const baseIndex = operands.findIndex((operand) => operand.mode === "paint");
    if (baseIndex < 0) {
      compiled.set(id, null);
      return null;
    }
    const base = operands[baseIndex];
    const operations = operands.slice(baseIndex + 1);
    const result: Operand = {
      id: `group:${id}`,
      mode: byGroup.get(id)?.compositeMode ?? "paint",
      order: base.order,
      paintedIds: [...base.paintedIds, ...operations.filter(({ mode }) => mode === "overlay").flatMap((operand) => operand.paintedIds)],
      ownerAt: (point) => {
        let owner = base.ownerAt(point);
        for (const operation of operations) {
          if (!owner) break;
          const operandOwner = operation.ownerAt(point);
          if (operation.mode === "overlay") owner = operandOwner ?? owner;
          else if (operation.mode === "cutout" ? operandOwner !== null : operandOwner === null) owner = null;
        }
        return owner;
      },
    };
    compiled.set(id, result);
    return result;
  };
  const rootByShape = new Map<string, Operand>();
  for (const id of groupIds) {
    if (byGroup.get(id)?.parentGroupId) continue;
    const root = compile(id);
    if (root) for (const shapeId of root.paintedIds) rootByShape.set(shapeId, root);
  }
  return {
    isPainted: (id: string) => rootByShape.has(id),
    ownerAt: (id: string, point: Point) => rootByShape.get(id)?.ownerAt(point) ?? null,
    ownsPoint: (id: string, point: Point) => rootByShape.get(id)?.ownerAt(point) === id,
  };
}
