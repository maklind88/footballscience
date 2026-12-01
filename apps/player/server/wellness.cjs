const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerDay, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

const fields = {
  sleepQuality: "p_sleep_quality", fatigue: "p_fatigue", soreness: "p_soreness", stress: "p_stress",
};
const metrics = Object.keys(fields);
const isRating = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const invalid = "Choose a rating from 1 to 5 for each question.";

function isDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function submission(body) {
  if (!body || Object.keys(body).length !== metrics.length + 1 || !isDay(body.date) ||
      !metrics.every((metric) => isRating(body[metric]))) return null;
  return { p_expected_day: body.date, ...Object.fromEntries(metrics.map((metric) => [fields[metric], body[metric]])) };
}

function projectEntry(entry) {
  if (entry === null) return null;
  if (!entry || !metrics.every((metric) => isRating(entry[metric])) ||
      typeof entry.submittedAt !== "string" || !Number.isFinite(Date.parse(entry.submittedAt))) {
    throw new Error("Invalid daily Wellness response.");
  }
  return { ...Object.fromEntries(metrics.map((metric) => [metric, entry[metric]])), submittedAt: entry.submittedAt };
}

function createWellnessHandler({
  config, bind = readBoundPlayer, rpc = callCheckinRpc, now = () => new Date(),
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  return playerRoute(["GET", "POST"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, { route: "/api/performance-rpe", actor, enforcePermission: false }).ok) return;
    const write = req.method === "POST";
    const fail = (code, reason) => sendJson(res, code, { ok: false, reason });
    if (demo) return write
      ? fail(403, "Practice accounts cannot submit Wellness to the team.")
      : sendJson(res, 200, { ok: true, date: playerDay(now()), entry: null, practice: true });

    const answers = write ? submission(await parseJsonBody(req, { maxBytes: 1024 })) : {};
    if (!answers) return fail(400, invalid);
    if (!(await readRoster()).some((player) => player.id === playerId)) {
      return fail(403, "Wellness is available to players on the active team roster.");
    }

    const result = await rpc("access_player_daily_wellness", { p_user_id: actor.id, p_player_id: playerId, ...answers });
    if (result?.state === "unavailable") return rejectPlayer(res);
    if (result?.state === "day-changed") return fail(409, "A new day has started. Open today's check-in.");
    if (result?.state === "answered") return fail(409, "Today's Wellness check-in has already been submitted.");
    if (result?.state === "invalid") return fail(400, invalid);
    if (!isDay(result?.date) || (write && result.entry === null)) throw new Error("Invalid daily Wellness response.");
    return sendJson(res, 200, { ok: true, date: result.date, entry: projectEntry(result.entry) });
  }, { config });
}

module.exports = createWellnessHandler();
module.exports.createWellnessHandler = createWellnessHandler;
