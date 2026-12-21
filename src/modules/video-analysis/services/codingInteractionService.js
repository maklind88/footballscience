import { getTimelineLaneValues } from "../timeline/timeline.selectors.js";
import { isOutcomeOnlyClip } from "./clipInstanceService.js";
import { tagOwner } from "../timeline/timeline.staff.js";
import { exercisesAt, inExercise, isTraining, setupFor, taggingExercise } from "./trainingSession.js";

const defaultTargetToleranceMs = 250;
export const sameMomentTagWindowMs = 2000;
const defaultSameMomentToleranceMs = sameMomentTagWindowMs;

function normalizeMs(value = 0, fallback = 0) {
  const number = Math.round(Number(value ?? fallback));
  return Number.isFinite(number) ? number : fallback;
}

function clipId(clip = {}) {
  return String(clip.id || clip.clipId || clip.clip_id || "").trim();
}

export function codingClipStartMs(clip = {}) {
  return Math.max(0, normalizeMs(clip.startMs ?? clip.start_ms, 0));
}

export function codingClipEndMs(clip = {}) {
  const startMs = codingClipStartMs(clip);
  return Math.max(startMs + 1, normalizeMs(clip.endMs ?? clip.end_ms, startMs + 1));
}

export function clipContainsPlayhead(clip = {}, playheadMs = 0, toleranceMs = defaultTargetToleranceMs) {
  if (!clipId(clip)) return false;
  const currentMs = Math.max(0, normalizeMs(playheadMs, 0));
  const tolerance = Math.max(0, normalizeMs(toleranceMs, defaultTargetToleranceMs));
  return currentMs >= codingClipStartMs(clip) - tolerance && currentMs <= codingClipEndMs(clip) + tolerance;
}

export function codingClipsFromState(state = {}, playheadMs = currentCodingPlayheadMs(state)) {
  const shown = state.timeline?.staffIds;
  if (shown?.length && state.staff?.viewerId && !shown.includes(state.staff.viewerId)) return [];
  const clips = [
    ...(Array.isArray(state.clips) ? state.clips : []),
    ...(Array.isArray(state.allClips) ? state.allClips : []),
  ];
  const seen = new Set();
  const exercise = taggingExercise(state, playheadMs);
  const unassigned = !exercise && isTraining(state) && setupFor(state).exercises.length > 0;
  if (unassigned && exercisesAt(state, playheadMs).length) return [];
  return clips.filter((clip) => {
    const id = clipId(clip);
    if (clip.metadata?.clipKind === "observation" || !inExercise(clip, exercise, state)) return false;
    if (unassigned && (clip.metadata?.trainingExercise?.id ||
      exercisesAt(state, clip.metadata?.taggedAtMs ?? codingClipStartMs(clip)).length)) return false;
    if (state.staff?.viewerId && tagOwner(clip) !== state.staff.viewerId) return false;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function matchesClipScope(clip = {}, matchId = "", videoId = "") {
  const clipMatchId = String(clip.matchId || clip.match_id || "").trim();
  const clipVideoId = String(clip.videoId || clip.video_id || "").trim();
  return (!matchId || !clipMatchId || clipMatchId === matchId)
    && (!videoId || !clipVideoId || clipVideoId === videoId);
}

function compareReusableCategoryClip(targetStartMs = 0, targetEndMs = 0) {
  return (a = {}, b = {}) => {
    const startDiff = Math.abs(codingClipStartMs(a) - targetStartMs) - Math.abs(codingClipStartMs(b) - targetStartMs);
    if (startDiff !== 0) return startDiff;
    const duration = Math.max(1, targetEndMs - targetStartMs);
    const durationA = Math.abs((codingClipEndMs(a) - codingClipStartMs(a)) - duration);
    const durationB = Math.abs((codingClipEndMs(b) - codingClipStartMs(b)) - duration);
    if (durationA !== durationB) return durationA - durationB;
    return clipId(a).localeCompare(clipId(b));
  };
}

export function findReusableSameCategoryClip(state = {}, options = {}) {
  const laneMode = String(options.laneMode || "").trim();
  const label = String(options.label || "").trim();
  if (!laneMode || !label) return null;
  const startMs = Math.max(0, normalizeMs(options.startMs, 0));
  const endMs = Math.max(startMs + 1, normalizeMs(options.endMs, startMs + 1));
  const toleranceMs = Math.max(0, normalizeMs(options.toleranceMs ?? sameMomentTagWindowMs, sameMomentTagWindowMs));
  const matchId = String(options.matchId || state.match?.id || state.matchId || state.match_id || "").trim();
  const videoId = String(options.videoId || state.video?.id || state.videoId || state.video_id || "").trim();
  const excludeIds = new Set((Array.isArray(options.excludeIds) ? options.excludeIds : [])
    .map((id) => String(id || "").trim())
    .filter(Boolean));
  return codingClipsFromState(state, options.taggedAtMs ?? startMs)
    .filter((clip) => (
      clipId(clip)
      && !excludeIds.has(clipId(clip))
      && matchesClipScope(clip, matchId, videoId)
      && getTimelineLaneValues(clip, laneMode).includes(label)
      && Math.abs(codingClipStartMs(clip) - startMs) <= toleranceMs
    ))
    .sort(compareReusableCategoryClip(startMs, endMs))[0] || null;
}

function compareSpecificClip(a = {}, b = {}) {
  const durationA = codingClipEndMs(a) - codingClipStartMs(a);
  const durationB = codingClipEndMs(b) - codingClipStartMs(b);
  if (durationA !== durationB) return durationA - durationB;
  return codingClipStartMs(b) - codingClipStartMs(a);
}

export function resolveCodingTargetClip(state = {}, playheadMs = 0, options = {}) {
  const clips = codingClipsFromState(state, playheadMs);
  const toleranceMs = options.toleranceMs ?? defaultTargetToleranceMs;
  const clipsById = new Map(clips.map((clip) => [clipId(clip), clip]));
  const priorityIds = [
    state.selectedClipId,
    state.timeline?.selectedCategory?.activeClipId,
    state.codingSession?.lastClipId,
  ].map((id) => String(id || "").trim()).filter(Boolean);

  for (const id of priorityIds) {
    const clip = clipsById.get(id);
    if (clip && clipContainsPlayhead(clip, playheadMs, toleranceMs)) return clip;
  }

  return clips
    .filter((clip) => clipContainsPlayhead(clip, playheadMs, toleranceMs))
    .sort(compareSpecificClip)[0] || null;
}

export function resolveSameMomentCodingTargetClips(state = {}, playheadMs = 0, options = {}) {
  const targetClip = resolveCodingTargetClip(state, playheadMs, options);
  if (!targetClip) return [];
  const clips = codingClipsFromState(state, playheadMs);
  const toleranceMs = options.toleranceMs ?? defaultTargetToleranceMs;
  const sameMomentToleranceMs = Math.max(
    0,
    normalizeMs(options.sameMomentToleranceMs ?? defaultSameMomentToleranceMs, defaultSameMomentToleranceMs)
  );
  const targetId = clipId(targetClip);
  const targetStartMs = codingClipStartMs(targetClip);
  return clips
    .filter((clip) => (
      clipId(clip) === targetId
      || (
        clipContainsPlayhead(clip, playheadMs, toleranceMs)
        && Math.abs(codingClipStartMs(clip) - targetStartMs) <= sameMomentToleranceMs
      )
    ))
    .sort(compareSpecificClip);
}

export function resolveOutcomeTargetClip(state = {}, playheadMs = 0) {
  if (!state.match?.id || !state.video?.id) return null;
  const selected = state.selectedClipId && state.clips?.find(clip => clip.id === state.selectedClipId);
  if (selected && state.staff?.viewerId && tagOwner(selected) !== state.staff.viewerId && clipContainsPlayhead(selected, playheadMs)) return null;
  const pendingArchive = new Set(state.timeline?.pendingArchiveClipIds || []);
  const clips = codingClipsFromState(state, playheadMs).filter(clip =>
    (clip.matchId || clip.match_id) === state.match.id
    && (clip.videoId || clip.video_id) === state.video.id
    && !pendingArchive.has(clipId(clip))
    && !isOutcomeOnlyClip(clip)
    && clip.phase !== "Outcome");
  return resolveCodingTargetClip({ ...state, clips, allClips: [] }, playheadMs);
}

export function currentCodingPlayheadMs(state = {}) {
  return Math.max(0, normalizeMs(
    state.timeline?.playheadMs
    ?? state.draft?.startMs
    ?? state.videoRef?.currentTimeMs
    ?? 0,
    0
  ));
}

export function resolveCurrentCodingTargetClip(state = {}, options = {}) {
  return resolveCodingTargetClip(state, currentCodingPlayheadMs(state), options);
}
