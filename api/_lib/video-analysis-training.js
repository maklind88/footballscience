const { actorScope, buildTeamParams, normalizeUuid, patchRows, rejectForbiddenPayload, selectRows } = require("./video-analysis-database-core.js");

function field(value, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Invalid training field.");
  return value.trim();
}

function normalizeSetup(input, durationMs) {
  if (!Array.isArray(input?.exercises) || input.exercises.length > 80
    || !Array.isArray(input.groups) || input.groups.length > 64) throw new Error("Invalid training plan.");
  const groups = input.groups.map(({ playerId, bib }) => {
    if (!["Blue", "Red", "Green"].includes(bib)) throw new Error("Invalid group.");
    return { playerId: field(playerId, 160), bib };
  });
  const exercises = input.exercises.map(({ id, name, pitch, startMs, endMs }) => {
    if (!normalizeUuid(id) || !Number.isInteger(startMs) || !Number.isInteger(endMs)
        || startMs < 0 || endMs <= startMs || endMs > (durationMs || 86400000)) {
      throw new Error("Check exercise start and end times against the recording.");
    }
    return { id: normalizeUuid(id), name: field(name, 60), pitch: field(pitch, 32), startMs, endMs };
  }).sort((a, b) => a.startMs - b.startMs);
  if (new Set(groups.map(g => g.playerId)).size !== groups.length
    || new Set(exercises.map(e => e.id)).size !== exercises.length) throw new Error("Duplicate players or exercises.");
  const ends = new Map();
  for (const ex of exercises) {
    const key = ex.pitch.toLowerCase();
    if (ends.get(key) > ex.startMs) throw new Error("Overlapping exercises need different pitches.");
    ends.set(key, ex.endMs);
  }
  return { groups, exercises };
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
  params.set("select", "setup:metadata->trainingSetup");
  const result = await selectRows("video_videos", params);
  return result.ok ? result.payload[0]?.setup || { revision: 0, groups: [], exercises: [] } : null;
}

async function saveTrainingSetup(body, actor) {
  rejectForbiddenPayload(body);
  const matchId = normalizeUuid(body.matchId);
  const videoId = normalizeUuid(body.videoId);
  const conflict = { ok: false, status: 409, reason: "The training plan changed. Reopen this session before saving." };
  if (!matchId || !videoId) return { ok: false, status: 400, reason: "Match and video required." };
  const params = videoScope(actorScope(actor), matchId, videoId);
  const before = await selectRows("video_videos", params);
  if (!before.ok) return before;
  const video = before.payload[0];
  if (!video) return { ok: false, status: 404, reason: "Recording not found." };
  const revision = video.metadata?.trainingSetup?.revision || 0;
  if (body.expectedRevision !== revision) return conflict;
  let setup;
  try {
    setup = { ...normalizeSetup(body.setup, video.duration_ms), revision: revision + 1 };
  } catch (error) {
    return { ok: false, status: 400, reason: error.message };
  }
  // Both the team scope and the revision must still match when the write reaches Postgres.
  params.set("metadata->trainingSetup->>revision", revision ? "eq." + revision : "is.null");
  params.set("updated_at", "eq." + video.updated_at);
  const result = await patchRows("video_videos", params, { metadata: { ...video.metadata, trainingSetup: setup } });
  if (!result.ok) return result;
  return result.payload?.length ? { ok: true, payload: { setup } } : conflict;
}

module.exports = { normalizeSetup, readTrainingSetup, saveTrainingSetup };
