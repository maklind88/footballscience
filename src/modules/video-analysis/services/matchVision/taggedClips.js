import { activeMediaAngle } from "../mediaProductionService.js";
import { matchTimeToAngleTime } from "../multiAngleSyncService.js";
import { tagOwner } from "../../timeline/timeline.staff.js";

// Only time windows leave the store. Keep personal tags private, independently
// of temporary filters, review selections or a cropped timeline viewport.
export function taggedClips(state, duration) {
  const angle = activeMediaAngle(state);
  const spans = [];
  const viewer = state.staff?.viewerId;
  for (const clip of state.clips || []) {
    if (!clip.id || clip.archived || clip.archived_at || clip.deleted_at) continue;
    if (clip.matchId && clip.matchId !== state.match?.id) continue;
    if (clip.videoId && clip.videoId !== state.video?.id) continue;
    if (!clip.videoId && !clip.matchId) continue;
    if (clip.visibility === "private" && viewer && tagOwner(clip) !== viewer) continue;
    if (![clip.startMs, clip.endMs].every(Number.isFinite) || clip.startMs < 0 || clip.endMs <= clip.startMs) continue;
    const start = Math.max(0, matchTimeToAngleTime(clip.startMs, angle));
    const end = Math.min(duration, matchTimeToAngleTime(clip.endMs, angle));
    if (end > start) spans.push([start, end]);
  }
  const ranges = [];
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    const last = ranges.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
  }
  return { count: spans.length, ranges };
}

// Companion's existing short-lived grant is scoped to this original and origin.
// Do not fetch arbitrary URLs or fall back to a whole-file download.
export function folderSource(ref) {
  if (!ref.folderPlayback || !Number.isSafeInteger(ref.fileSizeBytes) || ref.fileSizeBytes < 1 ||
      !/^http:\/\/127\.0\.0\.1:47831\/folder\/[0-9a-f-]{36}\/video\?access=[A-Za-z0-9_-]{43}$/.test(ref.objectUrl)) return;
  return { url: ref.objectUrl, size: ref.fileSizeBytes };
}
