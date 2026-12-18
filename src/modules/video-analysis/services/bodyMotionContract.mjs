export const BODY_MOTION_CAPABILITY = "body-motion-2d-v1";
export const MOTION_FRAMES = "motion-frames-v1";
export const MOTION_FRAME_BYTES = 48 * 1024 * 1024;
export const BODY_MOTION_MAX_MS = 30_000;
const ids = new Set([0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]);

export function validBodyMotionFrames(frames, startMs, endMs) {
  return Array.isArray(frames) && frames.length <= 750 && frames.every((frame, i) => {
    if (!Number.isInteger(frame?.atMs) || frame.atMs < startMs || frame.atMs > endMs
      || (i && frame.atMs <= frames[i - 1].atMs) || !Array.isArray(frame.joints)
      || frame.joints.length < 3 || frame.joints.length > ids.size) return false;
    const seen = new Set();
    return frame.joints.every(point => {
      if (!Array.isArray(point) || point.length !== 3) return false;
      const [id, x, y] = point;
      if (!ids.has(id) || seen.has(id) || ![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) return false;
      seen.add(id);
      return true;
    });
  });
}

export function bodyMotionAt(frames, atMs) {
  if (!Number.isFinite(atMs) || !frames.length || atMs < frames[0].atMs - 90 || atMs > frames.at(-1).atMs + 90) return null;
  let low = 0, high = frames.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (frames[mid].atMs < atMs) low = mid + 1;
    else high = mid;
  }
  const next = frames[low], previous = frames[low - 1];
  // Only blend joints supported on both sides of a short interval.
  if (previous && previous.atMs < atMs && atMs < next.atMs && next.atMs - previous.atMs <= 180) {
    const ratio = (atMs - previous.atMs) / (next.atMs - previous.atMs);
    const joints = [];
    for (const [id,x,y] of previous.joints) {
      const point = next.joints.find(p => p[0] === id);
      if (point) joints.push([id, x + (point[1]-x)*ratio, y + (point[2]-y)*ratio]);
    }
    return joints.length >= 3 ? joints : null;
  }
  const nearest = previous && atMs - previous.atMs < next.atMs - atMs ? previous : next;
  return Math.abs(nearest.atMs - atMs) <= 90 ? nearest.joints : null;
}
