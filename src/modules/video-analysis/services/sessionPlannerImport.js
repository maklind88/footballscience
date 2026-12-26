import { bibs, isTraining, trainingDate } from "./trainingSession.js";
import { isIdpSession } from "./videoLibraryService.js";
export { trainingDate };

// Planner boards can use the squad profile's source ID. Names and shirt
// numbers are not unique, and guest players must not become squad tags.
export function rosterLookup(players, profiles) {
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
  if (!date || !state.canEdit || !isTraining(state) || isIdpSession(state.match) || !context?.getTrainingPlan) return null;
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

// UUIDv5 in the video's namespace: staff can tag the same planned block before
// anyone saves it, without generating a different exercise ID on each open.
async function plannedId(videoId, date, name, index) {
  const namespace = videoId.replaceAll("-", "");
  if (!/^[a-f0-9]{32}$/i.test(namespace)) throw new Error("Missing video ID.");
  const label = new TextEncoder().encode(JSON.stringify([date, index, name]));
  const bytes = new Uint8Array(16 + label.length);
  bytes.set(namespace.match(/../g).map(pair => parseInt(pair, 16)));
  bytes.set(label, 16);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes), 0, 16);
  digest[6] = (digest[6] & 15) | 80;
  digest[8] = (digest[8] & 63) | 128;
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-");
}

export async function plannerPreview(state, context, saved) {
  const date = trainingDate(state);
  if (!date || !state.canEdit || !isTraining(state) || isIdpSession(state.match)) return null;
  let preview = null;
  try {
    const count = context?.getTrainingPlan?.(date, true)?.count;
    if (!count) return null;
    const videoId = state.video.id;
    preview = { videoId, matchId: state.match.id, date, count };
    if (saved?.revision !== 0 || saved.exercises?.length || saved.groups?.length) return preview;
    const plan = sessionPlannerImport(state, context);
    const limit = Number(state.video.duration_ms) || Number(state.videoRef?.durationMs) || 86400000;
    if (!plan || plan.ambiguous || plan.exercises.length > 80 || plan.exercises.some(ex =>
      !Number.isSafeInteger(ex.endMs) || ex.endMs > limit || ex.name.length > 60 || ex.groups.length > 64)) return preview;
    const exercises = await Promise.all(plan.exercises.map(async (ex, i) =>
      ({ ...ex, id: await plannedId(videoId, date, ex.name, i) })));
    return { ...preview, setup: { revision: 0, groups: [], exercises } };
  } catch {
    // Missing or incomplete planner data must not block opening the recording.
    return preview;
  }
}
