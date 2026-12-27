import { bodyMotionAt } from "./bodyMotionContract.mjs";
import { activeVideoTimeFromMatchMs } from "./mediaProductionService.js";
import { estimatedTrackPositions } from "./playerPairCalibrationService.js";
import { trackingPointAt } from "./trackingGeometryService.js";
import { playerPairAt, verifiedTrackPositions } from "../timeline/timeline.player-pair.geometry.js";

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
function project(state, points, sourceSha256, profile, angleId, video, atMs, plane) {
  const verified = state.presentation?.spatial?.calibration;
  const exact = verifiedTrackPositions(points, verified, { atMs, sourceSha256, videoId:state.video?.id, angleId });
  const projected = exact || estimatedTrackPositions(points, profile, { sourceSha256,
    sourceAtMs:activeVideoTimeFromMatchMs(state, atMs), width:video.videoWidth, height:video.videoHeight });
  if (!projected) return plane?.project(points) || null;
  const { pitchLengthM:length, pitchWidthM:width } = exact ? verified : profile;
  if (![length,width].every(n => Number.isFinite(n) && n > 0)) return null;
  return { length, width, estimated:!exact, positions:exact
    ? projected.map(({ xM,yM }) => [xM-length/2, yM-width/2])
    : projected.map(({ x,y }) => [x,y]) };
}

export function pairReplayFrame(state, tracks, profile, angleId, video, atMs, plane) {
  const pair = playerPairAt(tracks, atMs);
  return pair && project(state, pair, tracks[0]?.metadata?.localSourceSha256, profile, angleId, video, atMs, plane);
}

function sameMotionSource(state, motion, angleId, atMs) {
  const track = motion?.track;
  return track && track.videoId === state.video?.id && track.metadata?.angleId === angleId && Number.isFinite(atMs);
}

// A visible pose can frame the camera image, but cannot establish identity
// or a ground point. Never feed these bounds into pitch projection.
export function bodyImageBounds(state, motion, angleId, atMs) {
  if (!sameMotionSource(state, motion, angleId, atMs)) return null;
  const joints = bodyMotionAt(motion.frames, atMs);
  if (!joints?.length) return null;
  const xs = joints.map(j => j[1]), ys = joints.map(j => j[2]);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  return { x:(left+right)/2, y:(top+bottom)/2,
    width:Math.max(.035, (right-left)*1.45), height:Math.max(.09, (bottom-top)*1.4) };
}

export function bodyReplayPoint(state, motion, angleId, atMs) {
  if (!sameMotionSource(state, motion, angleId, atMs)) return null;
  const point = trackingPointAt(motion.track, atMs, { minimumConfidence:.65, maxInterpolationGapMs:180 });
  if (!point || point.occluded || point.identityConfidence < .35 || !point.width || !point.height) return null;
  return point;
}

export function bodyReplayFrame(state, motion, profile, angleId, video, atMs, plane) {
  const point = bodyReplayPoint(state, motion, angleId, atMs);
  if (!point) return null;
  // A valid image-space crop can survive a gap in pitch calibration, never the reverse.
  const pitch = project(state, [point], motion.track.metadata.localSourceSha256, profile, angleId, video, atMs, plane);
  return { ...pitch, point, joints:bodyMotionAt(motion.frames, atMs) };
}
