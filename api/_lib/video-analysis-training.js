const { actorScope, buildTeamParams, normalizeUuid, patchRows, rejectForbiddenPayload, selectRows } = require("./video-analysis-database-core.js");

function field(value, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Invalid training field.");
  return value.trim();
}

const trainingBibs = new Set(["Blue", "Red", "Green", "Yellow", "Black", "White"]);
const matchPeriods = ["1st half", "2nd half", "Extra time 1", "Extra time 2"];

function normalizeGroups(rows, match = false) {
  if (!Array.isArray(rows) || rows.length > 64) throw new Error("Invalid group list.");
  const groups = rows.map(({ playerId, bib }) => {
    if (!(match ? ["Starting XI", "Bench"].includes(bib) : trainingBibs.has(bib))) throw new Error("Invalid group.");
    return { playerId: field(playerId, 160), bib };
  });
  if (match && groups.filter(g => g.bib === "Starting XI").length > 11) throw new Error("Select up to 11 starters.");
  if (new Set(groups.map(g => g.playerId)).size !== groups.length) throw new Error("Duplicate players.");
  return groups;
}

function normalizeBibChanges(rows, exercise) {
  if (!Array.isArray(rows) || rows.length > 512) throw new Error("Invalid bib changes.");
  const seen = new Set();
  return rows.map(({ atMs, playerId, bib }) => {
    if (!Number.isSafeInteger(atMs) || atMs < exercise.startMs || atMs >= exercise.endMs) {
      throw new Error("A bib change falls outside " + exercise.name + ". Check the exercise times.");
    }
    if (bib !== "" && !trainingBibs.has(bib)) throw new Error("Invalid bib color.");
    const id = field(playerId, 160);
    const key = atMs + ":" + id;
    if (seen.has(key)) throw new Error("Duplicate bib change.");
    seen.add(key);
    return { atMs, playerId: id, bib };
  }).sort((a,b) => a.atMs - b.atMs);
}

function normalizeSubs(rows, groups, durationMs) {
  if (!Array.isArray(rows) || rows.length > 80) throw new Error("Invalid substitution list.");
  const lineup = new Map(groups.map(g => [g.playerId, g.bib]));
  const subs = rows.map(({ atMs, outId, inId }) => {
    if (!Number.isSafeInteger(atMs) || atMs < 0 || atMs >= (durationMs || 86400000)) {
      throw new Error("Check substitution times against the recording.");
    }
    return { atMs, outId: field(outId, 160), inId: field(inId, 160) };
  }).sort((a,b) => a.atMs - b.atMs);
  const lastChange = new Map();
  for (const { atMs, outId, inId } of subs) {
    if (lineup.get(outId) !== "Starting XI" || lineup.get(inId) !== "Bench"
        || [outId, inId].some(id => lastChange.get(id) === atMs)) {
      throw new Error("At " + atMs / 1000 + "s, choose one player on the pitch and one unused substitute for this change.");
    }
    lineup.set(outId, "Bench");
    lineup.set(inId, "Starting XI");
    lastChange.set(outId, atMs);
    lastChange.set(inId, atMs);
  }
  return subs;
}

function normalizeSetup(input, durationMs, match = false, previous = {}) {
  if (!Array.isArray(input?.exercises) || input.exercises.length > 80) throw new Error("Invalid training plan.");
  const groups = normalizeGroups(input.groups, match);
  const exercises = input.exercises.map(({ id, name, pitch, startMs, endMs, groups: override, bibChanges }) => {
    if (match && (pitch !== "Match" || !matchPeriods.includes(name))) throw new Error("Invalid half.");
    if (!normalizeUuid(id) || !Number.isInteger(startMs) || !Number.isInteger(endMs)
        || startMs < 0 || endMs <= startMs || endMs > (durationMs || 86400000)) {
      throw new Error("Check start and end times against the recording.");
    }
    const ex = { id: normalizeUuid(id), name: field(name, 60), pitch: field(pitch, 32), startMs, endMs };
    // Older editors omit drill assignments. Only an explicit null restores inheritance.
    if (!match) {
      const saved = previous.exercises?.find(e => e.id === ex.id);
      const rows = override === undefined ? saved?.groups : override;
      if (rows != null) ex.groups = normalizeGroups(rows);
      const changes = bibChanges === undefined ? saved?.bibChanges : bibChanges;
      if (changes !== undefined) ex.bibChanges = normalizeBibChanges(changes, ex);
    }
    return ex;
  }).sort((a, b) => a.startMs - b.startMs);
  if (new Set(exercises.map(e => e.id)).size !== exercises.length) throw new Error("Duplicate exercises.");
  const ends = new Map();
  if (match && exercises.some((ex, index) => index &&
    matchPeriods.indexOf(ex.name) <= matchPeriods.indexOf(exercises[index - 1].name))) {
    throw new Error("Check the order of the halves.");
  }
  for (const ex of exercises) {
    if (match && ends.get("match") > ex.startMs) throw new Error("Halves cannot overlap.");
    const key = ex.pitch.toLowerCase();
    if (ends.get(key) > ex.startMs) throw new Error("Overlapping exercises need different pitches.");
    ends.set(key, ex.endMs);
  }
  const subs = input.substitutions === undefined ? previous.substitutions : input.substitutions;
  const cleared = !exercises.length && (input.halvesConfigured === true || previous.halvesConfigured === true);
  return match ? { groups, exercises, substitutions: normalizeSubs(subs === undefined ? [] : subs, groups, durationMs),
    ...(cleared ? { halvesConfigured:true } : {}) }
    : { groups, exercises };
}

function videoScope(scope, matchId, videoId) {
  const params = buildTeamParams(scope);
  params.set("match_id", "eq." + matchId);
  params.set("id", "eq." + videoId);
  params.set("status", "neq.archived");
  return params;
}

async function readTrainingSetup(query, scope) {
  const params = videoScope(scope, normalizeUuid(query.matchId), normalizeUuid(query.videoId));
  params.set("select", query.matchSetup === "1" ? "setup:metadata->matchSetup" : "setup:metadata->trainingSetup");
  const result = await selectRows("video_videos", params);
  return result.ok ? result.payload[0]?.setup || { revision: 0, groups: [], exercises: [] } : null;
}

async function saveTrainingSetup(body, actor) {
  rejectForbiddenPayload(body);
  const matchId = normalizeUuid(body.matchId);
  const videoId = normalizeUuid(body.videoId);
  const key = body.matchSetup === true ? "matchSetup" : "trainingSetup";
  const conflict = { ok: false, status: 409, reason: "The plan changed. Reopen this session before saving." };
  if (!matchId || !videoId) return { ok: false, status: 400, reason: "Match and video required." };
  const params = videoScope(actorScope(actor), matchId, videoId);
  const before = await selectRows("video_videos", params);
  if (!before.ok) return before;
  const video = before.payload[0];
  if (!video) return { ok: false, status: 404, reason: "Recording not found." };
  const revision = video.metadata?.[key]?.revision || 0;
  if (body.expectedRevision !== revision) return conflict;
  let setup;
  try {
    setup = { ...normalizeSetup(body.setup, video.duration_ms, key === "matchSetup", video.metadata?.[key]), revision: revision + 1 };
  } catch (error) {
    return { ok: false, status: 400, reason: error.message };
  }
  // Both the team scope and the revision must still match when the write reaches Postgres.
  params.set("metadata->" + key + "->>revision", revision ? "eq." + revision : "is.null");
  params.set("updated_at", "eq." + video.updated_at);
  const result = await patchRows("video_videos", params, { metadata: { ...video.metadata, [key]: setup } });
  if (!result.ok) return result;
  return result.payload?.length ? { ok: true, payload: { setup } } : conflict;
}

module.exports = { normalizeSetup, readTrainingSetup, saveTrainingSetup };
