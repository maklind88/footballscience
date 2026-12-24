import { activeMediaAngle } from "./mediaProductionService.js";
import { inferEventType } from "./videoLibraryService.js";
import { matchSetupFor } from "./matchPeriods.js";

export const bibs = ["Blue", "Red", "Green", "Yellow", "Black", "White"];
export const matchGroups = ["Starting XI", "Bench"];
export const pitchRequired = "Choose an exercise before tagging.";

export function isMatch(state) {
  return !!(state.match?.id && state.video?.id && !isTraining(state));
}

export function isTraining(state) {
  const m = state.match || {};
  const type = m.event_type || m.eventType || m.metadata?.eventType || m.metadata?.event_type;
  return !!(m.id && state.video?.id && inferEventType(type, m) === "training");
}

export function trainingDate(state) {
  const match = state.match || {};
  const date = match.schedule_day_key || match.scheduleDayKey || match.metadata?.scheduleDayKey ||
    match.metadata?.schedule_day_key || match.match_date || match.matchDate || "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

export function plannedStarters(state) {
  const planned = state.plannedLineup;
  if (!planned || !state.canEdit || !isMatch(state) || planned.matchId !== state.match.id ||
    planned.videoId !== state.video.id || planned.date !== trainingDate(state)) return [];
  return planned.groups;
}

export function setupFor(state) {
  if (isMatch(state)) {
    const setup = matchSetupFor(state, state.video.metadata?.matchSetup);
    if (setup.groups.length || setup.substitutions?.length) return setup;
    const groups = plannedStarters(state);
    return groups.length ? { ...setup, groups, plannedPreview: true } : setup;
  }
  const saved = state.video?.metadata?.trainingSetup;
  const plan = state.plannerPreview;
  if (!saved?.revision && !saved?.exercises?.length && !saved?.groups?.length && plan?.setup &&
      state.canEdit && isTraining(state) && plan.videoId === state.video.id &&
      plan.matchId === state.match.id && plan.date === trainingDate(state)) return plan.setup;
  return saved || { revision: 0, groups: [], exercises: [] };
}

export function playerSelection(state) {
  const selection = state.playerSelection;
  const current = selection && selection.videoId === state.video?.id ? selection : { ids: [], multi: false };
  if (current.bib != null) return current;
  // Preselect the filter, never eleven tag recipients. An explicit All players stays selected.
  const complete = isMatch(state) && setupFor(state).groups.filter(row => row.bib === "Starting XI").length === 11;
  return { ...current, bib: complete ? "Starting XI" : "" };
}

export function trainingGroupKey(state, ms = state.timeline?.playheadMs ?? 0) {
  const exercise = exerciseAt(state, ms);
  const last = exercise?.bibChanges?.findLast(change => change.atMs <= ms);
  return JSON.stringify([exercise?.id, last?.atMs]);
}

function groupKey(state) {
  return JSON.stringify([state.staff?.viewerId, state.video.id, setupFor(state).revision, trainingGroupKey(state)]);
}

// In-memory only. Reuse a confirmed group on its own drill, never a partial roster.
export function lastTrainingGroup(state) {
  const groups = playerSelection(state).lastGroups;
  if (!groups || !isTraining(state) || needsPitch(state, state.timeline?.playheadMs ?? 0)) return null;
  const ids = groups[groupKey(state)];
  if (!ids) return null;
  const squad = new Set(state.players.map(p => p.id));
  return ids.every(id => squad.has(id)) ? ids : null;
}

export function afterPlayerTag(state, ids, confirmed) {
  const selection = playerSelection(state);
  // A previous tag can finish while the coach prepares another selection.
  if (selection.ids !== ids) return state.playerSelection;
  const next = { ...selection, ids: [] };
  if (confirmed && isTraining(state) && ids.length > 1) {
    next.lastGroups = { ...selection.lastGroups, [groupKey(state)]: [...ids] };
  }
  return next;
}

export function groupsAt(exercise, defaults, ms) {
  const rows = exercise?.groups ?? defaults;
  if (!exercise?.bibChanges?.length) return rows;
  const active = new Map(rows.map(row => [row.playerId, row.bib]));
  for (const { atMs, playerId, bib } of exercise.bibChanges) {
    if (atMs > ms) break;
    if (bib) active.set(playerId, bib);
    else active.delete(playerId);
  }
  return [...active].map(([playerId, bib]) => ({ playerId, bib }));
}

export function sessionGroups(state, ms = state.timeline?.playheadMs ?? 0) {
  const setup = setupFor(state);
  if (isTraining(state)) {
    const current = exerciseAt(state, ms);
    if (!current && setup.exercises.length && !exercisesAt(state, ms).length) return [];
    return groupsAt(current, setup.groups, ms);
  }
  if (!setup.substitutions?.length) return setup.groups;
  const lineup = new Map(setup.groups.map(g => [g.playerId, g.bib]));
  for (const sub of setup.substitutions) {
    if (sub.atMs > ms) break;
    lineup.set(sub.outId, "Bench");
    lineup.set(sub.inId, "Starting XI");
  }
  return [...lineup].map(([playerId, bib]) => ({ playerId, bib }));
}

export function groupFor(state, id, groups = sessionGroups(state)) {
  return groups.find(row => row.playerId === id)?.bib || (isMatch(state) && groups.length ? "Bench" : "");
}

export function sessionBoundary(state, ms) {
  const previous = state.timeline?.playheadMs ?? 0;
  const setup = setupFor(state);
  if (setup.substitutions?.some(s => (s.atMs <= ms) !== (s.atMs <= previous))) return true;
  // An overlap can start or end while the selected pitch stays the same.
  return !!setup.exercises.length && isTraining(state) && setup.exercises.some(ex =>
    (ms >= ex.startMs && ms < ex.endMs) !== (previous >= ex.startMs && previous < ex.endMs) ||
    (ms >= ex.startMs && ms < ex.endMs && ex.bibChanges?.some(c => (ms >= c.atMs) !== (previous >= c.atMs))));
}

export function moveSessionClock(state, ms) {
  let next = state;
  if (sessionBoundary(state, ms)) {
    if (isMatch(state)) next = selectPlayers(state, { ids: [] });
    else {
      const current = exerciseAt(state, ms);
      const changed = !current || trainingGroupKey(state, ms) !== trainingGroupKey(state);
      const parallel = exercisesAt(state, ms).length > 1;
      next = selectPlayers(state, {
        ...(changed ? { ids: [], bib: "" } : {}),
        exerciseId: parallel && current ? current.id : "",
      });
      if (!parallel && next.error === pitchRequired) next.error = "";
    }
  }
  return { ...next, timeline: { ...next.timeline, playheadMs: ms } };
}

export function selectedExercise(state) {
  const id = playerSelection(state).exerciseId;
  return id ? setupFor(state).exercises.find(ex => ex.id === id) : null;
}

// Coding follows the clock; a timeline visibility filter is only an explicit choice.
export function taggingExercise(state, ms = state.timeline?.playheadMs ?? 0) {
  return isTraining(state) ? exerciseAt(state, ms) : selectedExercise(state);
}

export function inExercise(clip, ex, state) {
  if (!ex) return true;
  if (isMatch(state)) {
    const at = clip.metadata?.taggedAtMs ?? clip.startMs ?? clip.start_ms;
    return at >= ex.startMs && at < ex.endMs;
  }
  const reference = clip.metadata?.trainingExercise;
  if (reference?.id) return reference.id === ex.id;
  const at = clip.metadata?.taggedAtMs ?? clip.startMs ?? clip.start_ms;
  return at >= ex.startMs && at < ex.endMs &&
    !setupFor(state).exercises.some(other => other.id !== ex.id && at >= other.startMs && at < other.endMs);
}

export function overlapsExercise(ex, list) {
  return list.some(other => other !== ex && other.startMs < ex.endMs && ex.startMs < other.endMs);
}

// Successive exercises share a lane, even if older sessions used different pitch names.
export function exerciseLanes(exercises) {
  const lanes = [];
  for (const ex of [...exercises].sort((a, b) => a.startMs - b.startMs)) {
    const lane = lanes.find(row => row.at(-1).endMs <= ex.startMs);
    if (lane) lane.push(ex);
    else lanes.push([ex]);
  }
  return lanes;
}

export function exercisesAt(state, ms) {
  return setupFor(state).exercises.filter(ex => ms >= ex.startMs && ms < ex.endMs);
}

export function exerciseAt(state, ms) {
  const matches = exercisesAt(state, ms);
  const selected = selectedExercise(state);
  // Time alone cannot tell two concurrent pitches apart.
  return matches.find(ex => ex.id === selected?.id) || (matches.length === 1 ? matches[0] : null);
}

export function needsPitch(state, ms) {
  return isTraining(state) && exercisesAt(state, ms).length > 1 && !exerciseAt(state, ms);
}

export function withSessionContext(state, clip) {
  if (clip.id || !clip.videoId || clip.videoId !== state.video?.id || clip.matchId !== state.match?.id) return clip;
  const angle = activeMediaAngle(state);
  const at = clip.metadata?.taggedAtMs ?? clip.startMs;
  if (!clip.metadata?.observationOf && needsPitch(state, at)) {
    throw new Error(pitchRequired);
  }
  const exercise = exerciseAt(state, at);
  const metadata = { ...clip.metadata };
  if (angle && !state.mediaProduction?.portable?.playback?.active) {
    metadata.cameraAngleId = angle.id;
    metadata.cameraRole = angle.role;
  }
  if (exercise && !metadata.observationOf) {
    if (isMatch(state)) metadata.matchHalf = exercise.name;
    else {
      metadata.trainingExercise = { id: exercise.id, pitch: exercise.pitch, name: exercise.name };
      const ids = new Set((clip.players || []).map(p => p.playerId || p.player_id));
      if (ids.size) metadata.trainingExercise.groups = sessionGroups(state, at).filter(g => ids.has(g.playerId));
    }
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
  // Suggested halves receive their permanent IDs on the first timing edit.
  const selected = selectedExercise(state);
  const kept = selected && setup.exercises.find(ex => ex.id === selected.id ||
    (key === "matchSetup" && ex.name === selected.name));
  return selectPlayers({ ...state, video: update(state.video), library: matches ? { ...state.library, matches } : state.library },
    { ids: [], bib: key === "matchSetup" ? undefined : "", lastGroups: null, exerciseId: kept?.id || "" });
}
