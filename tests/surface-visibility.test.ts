import assert from "node:assert/strict";
import test from "node:test";
import { buildSurfaceVisibilityMasks, type VisibilitySurface } from "../src/editor/surface-visibility.ts";
import { resolveArtVisibility } from "../src/editor/art-composite-visibility.ts";

const rectangle = (id: string, minX: number, maxX: number, depth: (x: number) => number, fallback = false): VisibilitySurface => ({
  id, bounds: { minX, maxX, minY: 0, maxY: 8 }, fallback,
  depthAt: ({ x, y }) => x >= minX && x <= maxX && y >= 0 && y <= 8 ? depth(x) : null,
});

const hidden = (masks: ReturnType<typeof buildSurfaceVisibilityMasks>, id: string, x: number, y: number) =>
  (masks.get(id) ?? []).some((group) => group.rectangles.some((rect) =>
    x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height));

test("shared ownership preserves disjoint occlusion runs and never removes the winner", () => {
  const masks = buildSurfaceVisibilityMasks([
    rectangle("back", 0, 16, () => 0),
    rectangle("left", 1, 5, () => 2),
    rectangle("right", 10, 15, () => 2),
    rectangle("front", 12, 14, () => 4),
  ]);
  assert.ok(hidden(masks, "back", 2.5, 3.5));
  assert.ok(hidden(masks, "back", 10.5, 3.5));
  assert.equal(hidden(masks, "back", 11.5, 3.5), false);
  assert.equal(hidden(masks, "back", 7.5, 3.5), false);
  assert.ok(hidden(masks, "right", 12.5, 3.5));
  assert.equal(hidden(masks, "front", 12.5, 3.5), false);
});

test("crossing depths exchange ownership while ambiguous boundary cells remain covered", () => {
  const surfaces = [
    rectangle("a", 0, 12, (x) => x),
    rectangle("b", 0, 12, (x) => 12 - x),
    rectangle("helper", 0, 12, () => 999, true),
  ];
  const masks = buildSurfaceVisibilityMasks(surfaces);
  assert.ok(hidden(masks, "a", 2.5, 4.5));
  assert.ok(hidden(masks, "b", 9.5, 4.5));
  assert.ok(hidden(masks, "helper", 2.5, 4.5));
  for (let x = 0.5; x < 12; x += 1) {
    assert.ok(surfaces.some(({ id, fallback }) => !fallback && !hidden(masks, id, x, 4.5)));
  }
});

test("composite cutouts cannot claim scene ownership and overlays only claim visible group coverage", () => {
  const visibility = resolveArtVisibility([
    { id: "base", groupId: "g", mode: "paint", order: 0, covers: ({ x }) => x >= 0 && x <= 10 },
    { id: "cut", groupId: "g", mode: "cutout", order: 1, covers: ({ x }) => x >= 4 && x <= 6 },
    { id: "overlay", groupId: "g", mode: "overlay", order: 2, covers: ({ x }) => x >= 5 && x <= 12 },
  ], []);
  assert.equal(visibility.isPainted("cut"), false);
  assert.ok(visibility.ownsPoint("base", { x: 2, y: 0 }));
  assert.equal(visibility.ownsPoint("base", { x: 5, y: 0 }), false);
  assert.equal(visibility.ownsPoint("overlay", { x: 5, y: 0 }), false);
  assert.ok(visibility.ownsPoint("overlay", { x: 8, y: 0 }));
  assert.equal(visibility.ownsPoint("overlay", { x: 11, y: 0 }), false);
});
