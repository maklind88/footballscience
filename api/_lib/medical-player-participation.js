const { callCheckinRpc } = require("./performance-checkins.js");
const { readPerformanceRoster } = require("./performance-load-sources.js");
const { sendJson } = require("./supabase-admin.js");

const medicalPublisherRoles = new Set(["admin", "club-admin", "team-admin", "medical"]);
const participationLevels = new Set([0, 10, 25, 50, 75, 100]);
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const sourceVersionPattern = /^\d{4}-\d{2}-\d{2}T.*Z$/;
const defaultReadRoster = () => readPerformanceRoster(undefined, { squadOnly: true });

function isDay(value) {
  if (typeof value !== "string" || !dayPattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validTextId(value, max) {
  return typeof value === "string" && value === value.trim() && value.length > 0 && value.length <= max;
}

function validSourceVersion(value) {
  return typeof value === "string" && value.length <= 35 && sourceVersionPattern.test(value) && Number.isFinite(Date.parse(value));
}

function resolveShareRequest(body) {
  if (!validTextId(body?.playerId, 193) || !isDay(body.date)) return null;
  if (body.operation === "withdraw") return { recordId: null, recordUpdatedAt: null, percent: null };
  if (body.operation !== "publish" || !validTextId(body.recordId, 180) ||
      !validSourceVersion(body.recordUpdatedAt) || !participationLevels.has(body.percent)) return null;
  return { recordId: body.recordId, recordUpdatedAt: body.recordUpdatedAt, percent: body.percent };
}

async function handleMedicalParticipationShare(res, actor, body, { rpc = callCheckinRpc, readRoster = defaultReadRoster } = {}) {
  if (actor?.status !== "active" || actor.playerOnly || !medicalPublisherRoles.has(actor.role)) {
    return sendJson(res, 403, { ok: false, reason: "Medical or administrative access is required to share participation." });
  }
  const source = resolveShareRequest(body);
  if (!source) return sendJson(res, 400, { ok: false, reason: "Choose a saved participation recommendation for today." });
  if (body.operation === "publish" && !(await readRoster()).some(({ id }) => id === body.playerId)) {
    return sendJson(res, 403, { ok: false, reason: "The recipient must be on the active Squad roster." });
  }

  const state = await rpc("manage_player_medical_participation", {
    p_actor_id: actor.id,
    p_player_id: body.playerId,
    p_day: body.date,
    p_record_id: source.recordId,
    p_operation: body.operation,
    p_record_updated_at: source.recordUpdatedAt,
    p_percent: source.percent,
  });
  if (["published", "withdrawn", "not-shared"].includes(state)) return sendJson(res, 200, { ok: true, state });
  if (state === "day-changed") return sendJson(res, 409, { ok: false, reason: "Select today's date to share or withdraw participation." });
  if (state === "changed") return sendJson(res, 409, { ok: false, reason: "Refresh Medical and verify today's current saved recommendation." });
  if (state === "unavailable") return sendJson(res, 403, { ok: false, reason: "A linked player account and Medical access to the player's team are required." });
  throw new Error("Participation sharing is temporarily unavailable.");
}

module.exports = { defaultReadRoster, handleMedicalParticipationShare, isDay, participationLevels };
