import { bibs, isTraining } from "./trainingSession.js";

export function trainingDate(state) {
  const match = state.match || {};
  const date = match.schedule_day_key || match.scheduleDayKey || match.metadata?.scheduleDayKey ||
    match.metadata?.schedule_day_key || match.match_date || match.matchDate || "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

// Planner boards can use the squad profile's source ID. Names and shirt
// numbers are not unique, and guest players must not become squad tags.
function rosterLookup(players, profiles) {
  const squad = new Set(players.map(player => player.id));
  const aliases = new Map();
  for (const profile of profiles) {
    const id = String(profile.id || profile.playerId || profile.player_id || "").trim();
    if (!squad.has(id)) continue;
    for (const value of [profile.playerId, profile.medicalPlayerId, profile.sourceId]) {
      const key = String(value ?? "").trim();
      if (key) aliases.set(key, aliases.has(key) && aliases.get(key) !== id ? null : id);
    }
  }
  return key => squad.has(key) ? key : aliases.get(key);
}

export function sessionPlannerImport(state, context) {
  const date = trainingDate(state);
  if (!date || !state.canEdit || !isTraining(state) || !context?.getTrainingPlan) return null;
  const plan = context.getTrainingPlan(date);
  if (!plan?.blocks?.length) return null;
  const resolve = rosterLookup(state.players || [], context.getPlayerProfilesState?.()?.players || []);
  const palette = new Map(plan.palette.filter(item => bibs.includes(item.label))
    .map(item => [item.value.toLowerCase(), item.label]));
  let skipped = 0;
  let cursor = 0;
  const exercises = [];
  for (const block of plan.blocks) {
    const title = String(block.title || "").trim();
    const minutes = Number(block.minutes);
    const colors = Object.entries(block.playerBoardColors || {});
    if (!title && !colors.length && !(minutes > 0)) continue;
    const startMs = cursor;
    cursor = cursor !== null && Number.isInteger(minutes) && minutes > 0 ? cursor + minutes * 60000 : null;
    const assignments = new Map();
    for (const [key, color] of colors) {
      const playerId = resolve(key);
      const bib = palette.get(String(color).toLowerCase());
      if (!playerId || !bib) { skipped++; continue; }
      if (assignments.has(playerId) && assignments.get(playerId) !== bib) {
        assignments.set(playerId, null);
        skipped++;
      } else assignments.set(playerId, bib);
    }
    exercises.push({
      name: title || block.label || "Exercise " + (exercises.length + 1),
      pitch: "Pitch 1", startMs, endMs: cursor,
      groups: [...assignments].filter(([,bib]) => bib).map(([playerId,bib]) => ({ playerId, bib })),
    });
  }
  if (!exercises.length) return null;
  const candidates = (state.library?.scheduleCandidates || []).filter(event =>
    event.eventType === "training" && (event.scheduleDayKey || event.matchDate) === date);
  return { date, exercises, skipped, ambiguous: plan.trainingCount > 1 || candidates.length > 1 };
}

export function plannerPreview(state, context) {
  const date = trainingDate(state);
  if (!date || !state.canEdit || !isTraining(state)) return null;
  try {
    const preview = context?.getTrainingPlan?.(date, true);
    return preview?.count ? { videoId: state.video.id, date, count: preview.count } : null;
  } catch {
    // A missing planner must not prevent the coaching staff from opening a video.
    return null;
  }
}
