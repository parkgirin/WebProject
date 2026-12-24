const MAX_CACHED_FRAMES = 120;

export function planCachedPlaybackFrames(first: number, last: number): { frames: number[]; stride: number } {
  const stride = Math.max(1, Math.ceil((last - first) / (MAX_CACHED_FRAMES - 1)));
  const frames = [];
  for (let frame = first; frame < last; frame += stride) frames.push(frame);
  frames.push(last);
  return { frames, stride };
}

export function cachedPlaybackFrame(frame: number, first: number, last: number, stride: number): number {
  if (frame >= last) return last;
  return first + Math.floor((Math.max(first, frame) - first) / stride) * stride;
}
