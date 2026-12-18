import { bodyMotionAt } from "./bodyMotionContract.mjs";
import { activeVideoTimeFromMatchMs } from "./mediaProductionService.js";
import { estimatedPairPositions } from "./playerPairCalibrationService.js";
import { playerPairAt, verifiedPairPositions } from "../timeline/timeline.player-pair.geometry.js";

export function bodyOverlay(frames, atMs, part, showTrail) {
  const current = bodyMotionAt(frames, atMs);
  if (!current) return { joints:null, trail:[] };
  const joints = current.filter(([id]) => part === "upper" ? id < 25 : part === "lower" ? id >= 23 : true);
  const trail = [];
  if (showTrail && joints.length) {
    const first = part === "upper" ? 11 : 23;
    for (let time = atMs; time >= atMs - 1200; time -= 60) {
      const sample = bodyMotionAt(frames, time);
      const a = sample?.find(([id]) => id === first);
      const b = sample?.find(([id]) => id === first + 1);
      if (!a || !b) break;
      trail.push([(a[1]+b[1])/2, (a[2]+b[2])/2]);
    }
  }
  return { joints:joints.length ? joints : null, trail };
}

// Never map pixels to a pitch without a valid, source-matched calibration.
export function pairReplayFrame(state, tracks, profile, angleId, video, atMs) {
  const pair = playerPairAt(tracks, atMs);
  if (!pair) return null;
  const sourceSha256 = tracks[0]?.metadata?.localSourceSha256;
  const verified = state.presentation?.spatial?.calibration;
  const exact = verifiedPairPositions(pair, verified, { atMs, sourceSha256, videoId:state.video?.id, angleId });
  const points = exact || estimatedPairPositions(pair, profile, { sourceSha256,
    sourceAtMs:activeVideoTimeFromMatchMs(state, atMs), width:video.videoWidth, height:video.videoHeight });
  if (!points) return null;
  const { pitchLengthM:length, pitchWidthM:width } = exact ? verified : profile;
  if (![length,width].every(n => Number.isFinite(n) && n > 0)) return null;
  return { length, width, estimated:!exact, positions:exact
    ? points.map(({ xM,yM }) => [xM-length/2, yM-width/2])
    : points.map(({ x,y }) => [x,y]) };
}
