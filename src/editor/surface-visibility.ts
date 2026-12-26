import type { Point } from "../rig/geometry.ts";
import type { SurfaceBounds } from "../rig/surface-geometry.ts";

export interface VisibilitySurface {
  id: string;
  bounds: SurfaceBounds;
  depthAt: (point: Point) => number | null;
  /** Compositing may restrict ownership to a subset of the source geometry. */
  maskDepthAt?: (point: Point) => number | null;
  fallback?: boolean;
  regionAt?: (point: Point) => string | undefined;
}

interface MaskRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisibilityMaskRegion {
  occluderId: string;
  region?: string;
  rectangles: MaskRectangle[];
}

const MAX_GRID_SAMPLES = 450_000;
const DEPTH_EPSILON = 1e-5;

/**
 * Resolve the frontmost emitted surface on one shared screen-space grid.
 * Surfaces are supplied in back-to-front tie order. Only cells whose four
 * corners agree on the winner are used for subtraction; uncertain boundary
 * cells remain overlapping in the original painter stack.
 */
export function buildSurfaceVisibilityMasks(surfaces: readonly VisibilitySurface[]): Map<string, VisibilityMaskRegion[]> {
  const masks = new Map<string, VisibilityMaskRegion[]>();
  if (!surfaces.length) return masks;
  const minX = Math.floor(Math.min(...surfaces.map((surface) => surface.bounds.minX)));
  const minY = Math.floor(Math.min(...surfaces.map((surface) => surface.bounds.minY)));
  const maxX = Math.ceil(Math.max(...surfaces.map((surface) => surface.bounds.maxX)));
  const maxY = Math.ceil(Math.max(...surfaces.map((surface) => surface.bounds.maxY)));
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return masks;
  const step = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, maxX - minX) * Math.max(1, maxY - minY) / MAX_GRID_SAMPLES)),
    Math.ceil(Math.max(maxX - minX, maxY - minY) / 2048));
  const width = Math.ceil((maxX - minX) / step) + 1;
  const height = Math.ceil((maxY - minY) / step) + 1;
  const owners = new Int32Array(width * height).fill(-1);
  const depths = new Float64Array(width * height).fill(-Infinity);
  const pointAt = (x: number, y: number): Point => ({ x: minX + x * step, y: minY + y * step });
  const gridBounds = (surface: VisibilitySurface) => ({
    left: Math.max(0, Math.floor((surface.bounds.minX - minX) / step)),
    right: Math.min(width - 1, Math.ceil((surface.bounds.maxX - minX) / step)),
    top: Math.max(0, Math.floor((surface.bounds.minY - minY) / step)),
    bottom: Math.min(height - 1, Math.ceil((surface.bounds.maxY - minY) / step)),
  });

  const wins = (index: number, depth: number, previous: number, previousDepth: number) => {
    if (previous < 0) return true;
    const fallback = Boolean(surfaces[index].fallback);
    const previousFallback = Boolean(surfaces[previous].fallback);
    if (fallback !== previousFallback) return !fallback;
    return depth > previousDepth + DEPTH_EPSILON
      || (Math.abs(depth - previousDepth) <= DEPTH_EPSILON && index > previous);
  };
  for (const [index, surface] of surfaces.entries()) {
    const bounds = gridBounds(surface);
    for (let y = bounds.top; y <= bounds.bottom; y += 1) {
      for (let x = bounds.left; x <= bounds.right; x += 1) {
        const depth = surface.depthAt(pointAt(x, y));
        if (depth === null || !Number.isFinite(depth)) continue;
        const position = y * width + x;
        if (!wins(index, depth, owners[position], depths[position])) continue;
        owners[position] = index;
        depths[position] = depth;
      }
    }
  }

  // Ownership is complete at this point. Masks are derived from it without
  // changing the winning surface or recomputing pairwise occlusion regions.
  for (const [index, surface] of surfaces.entries()) {
    const groups = new Map<string, VisibilityMaskRegion>();
    let previousRuns = new Map<string, MaskRectangle>();
    const bounds = gridBounds(surface);
    const maskDepthAt = surface.maskDepthAt ?? surface.depthAt;
    for (let y = bounds.top; y < bounds.bottom; y += 1) {
      const currentRuns = new Map<string, MaskRectangle>();
      let run: { winner: number; region?: string; start: number } | null = null;
      const finishRun = (end: number) => {
        if (!run) return;
        const occluderId = surfaces[run.winner].id;
        const groupKey = JSON.stringify([occluderId, run.region]);
        let group = groups.get(groupKey);
        if (!group) {
          group = { occluderId, region: run.region, rectangles: [] };
          groups.set(groupKey, group);
        }
        const key = JSON.stringify([groupKey, run.start, end]);
        const previous = previousRuns.get(key);
        if (previous) {
          previous.height += step;
          currentRuns.set(key, previous);
        } else {
          const rectangle = { ...pointAt(run.start, y), width: (end - run.start) * step, height: step };
          group.rectangles.push(rectangle);
          currentRuns.set(key, rectangle);
        }
      };
      for (let x = bounds.left; x < bounds.right; x += 1) {
        const pos = y * width + x;
        let winner = owners[pos];
        let region: string | undefined;
        if (winner < 0 || winner === index
          || owners[pos + 1] !== winner || owners[pos + width] !== winner || owners[pos + width + 1] !== winner) {
          winner = -1;
        } else {
          const origin = pointAt(x, y);
          const center = { x: origin.x + step / 2, y: origin.y + step / 2 };
          const targetDepth = maskDepthAt(center);
          const winnerDepth = surfaces[winner].depthAt(center);
          if (targetDepth === null || winnerDepth === null || !wins(winner, winnerDepth, index, targetDepth)) {
            winner = -1;
          } else {
            region = surface.regionAt?.(center);
          }
        }
        if (run && (run.winner !== winner || run.region !== region)) {
          finishRun(x);
          run = null;
        }
        if (!run && winner >= 0) run = { winner, region, start: x };
      }
      finishRun(bounds.right);
      previousRuns = currentRuns;
    }
    if (groups.size) masks.set(surface.id, [...groups.values()]);
  }
  return masks;
}
