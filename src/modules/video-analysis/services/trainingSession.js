import { activeMediaAngle } from "./mediaProductionService.js";
import { inferEventType } from "./videoLibraryService.js";

export const bibs = ["Blue", "Red", "Green"];
export const matchGroups = ["Starting XI", "Bench"];

export function isMatch(state) {
  return !!(state.match?.id && state.video?.id && !isTraining(state));
}

export function isTraining(state) {
  const m = state.match || {};
  const type = m.event_type || m.eventType || m.metadata?.eventType || m.metadata?.event_type;
  return !!(m.id && state.video?.id && inferEventType(type, m) === "training");
}

export function setupFor(state) {
  const saved = state.video?.metadata?.[isMatch(state) ? "matchSetup" : "trainingSetup"];
  return saved || { revision: 0, groups: [], exercises: [] };
}

export function playerSelection(state) {
  const selection = state.playerSelection;
  if (selection?.videoId !== state.video?.id || !selection) return { ids: [], bib: "", multi: false };
  return selection;
}

export function sessionGroups(state, ms = state.timeline?.playheadMs ?? 0) {
  const setup = setupFor(state);
  if (isTraining(state)) return exerciseAt(state, ms)?.groups ?? setup.groups;
  if (!setup.substitutions?.length) return setup.groups;
  const lineup = new Map(setup.groups.map(g => [g.playerId, g.bib]));
  for (const sub of setup.substitutions) {
    if (sub.atMs > ms) break;
    lineup.set(sub.outId, "Bench");
    lineup.set(sub.inId, "Starting XI");
  }
  return [...lineup].map(([playerId, bib]) => ({ playerId, bib }));
}

export function groupFor(state, id) {
  const groups = sessionGroups(state);
  return groups.find(row => row.playerId === id)?.bib || (isMatch(state) && groups.length ? "Bench" : "");
}

export function sessionBoundary(state, ms) {
  const previous = state.timeline?.playheadMs ?? 0;
  const setup = setupFor(state);
  if (setup.substitutions?.some(s => (s.atMs <= ms) !== (s.atMs <= previous))) return true;
  return !!setup.exercises.length && isTraining(state) && exerciseAt(state, ms)?.id !== exerciseAt(state, previous)?.id;
}

export function moveSessionClock(state, ms) {
  const next = sessionBoundary(state, ms)
    ? selectPlayers(state, { ids: [], bib: isMatch(state) ? playerSelection(state).bib : "" }) : state;
  return { ...next, timeline: { ...next.timeline, playheadMs: ms } };
}

export function selectedExercise(state) {
  const id = playerSelection(state).exerciseId;
  return id ? setupFor(state).exercises.find(ex => ex.id === id) : null;
}

export function inExercise(clip, ex, state) {
  if (!ex) return true;
  if (isMatch(state)) {
    const at = clip.metadata?.taggedAtMs ?? clip.startMs ?? clip.start_ms;
    return at >= ex.startMs && at < ex.endMs;
  }
  const reference = clip.metadata?.trainingExercise;
  if (reference?.id) return reference.id === ex.id;
  const at = clip.startMs ?? clip.start_ms;
  return at >= ex.startMs && at < ex.endMs &&
    !setupFor(state).exercises.some(other => other.id !== ex.id && at >= other.startMs && at < other.endMs);
}

export function exerciseAt(state, ms) {
  const matches = setupFor(state).exercises.filter(ex => ms >= ex.startMs && ms < ex.endMs);
  const selected = selectedExercise(state);
  // Time alone cannot tell two concurrent pitches apart.
  return matches.find(ex => ex.id === selected?.id) || (matches.length === 1 ? matches[0] : null);
}

export function withSessionContext(state, clip) {
  if (clip.id || !clip.videoId || clip.videoId !== state.video?.id || clip.matchId !== state.match?.id) return clip;
  const angle = activeMediaAngle(state);
  const exercise = exerciseAt(state, clip.metadata?.taggedAtMs ?? clip.startMs);
  const metadata = { ...clip.metadata };
  if (angle && !state.mediaProduction?.portable?.playback?.active) {
    metadata.cameraAngleId = angle.id;
    metadata.cameraRole = angle.role;
  }
  if (exercise && !metadata.observationOf) {
    if (isMatch(state)) metadata.matchHalf = exercise.name;
    else metadata.trainingExercise = { id: exercise.id, pitch: exercise.pitch, name: exercise.name };
  }
  return { ...clip, metadata };
}

export function selectPlayers(state, patch) {
  return { ...state, playerSelection: { ...playerSelection(state), videoId: state.video?.id, ...patch } };
}

export function updateSetup(state, videoId, setup) {
  if (!setup || !videoId || state.video?.id !== videoId || setup.revision <= setupFor(state).revision) return state;
  const key = isMatch(state) ? "matchSetup" : "trainingSetup";
  const update = video => video?.id === videoId ? { ...video, metadata: { ...video.metadata, [key]: setup } } : video;
  const matches = state.library?.matches?.map(m => m.id !== state.match?.id ? m : {
    ...m, latest_video: update(m.latest_video), latestVideo: update(m.latestVideo),
  });
  return selectPlayers({ ...state, video: update(state.video), library: matches ? { ...state.library, matches } : state.library },
    { ids: [], bib: "" });
}
