import assert from "node:assert/strict";
import test from "node:test";
import { cachedPlaybackFrame, planCachedPlaybackFrames } from "../src/editor/playback-frame-cache.ts";

test("short clips cache every reachable frame and long clips retain both endpoints within the cache limit", () => {
  assert.deepEqual(planCachedPlaybackFrames(4, 8), { frames: [4, 5, 6, 7, 8], stride: 1 });
  const first = 7;
  const last = 1060;
  const { frames, stride } = planCachedPlaybackFrames(first, last);
  assert.ok(frames.length <= 120);
  assert.ok(stride > 1);
  assert.equal(frames[0], first);
  assert.equal(frames.at(-1), last);
  const available = new Set(frames);
  for (let frame = first; frame <= last; frame += 1) {
    const cached = cachedPlaybackFrame(frame, first, last, stride);
    assert.ok(cached <= frame && available.has(cached));
  }
});
