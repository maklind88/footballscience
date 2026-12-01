const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { normalizePainAreas } = require("../../../api/_lib/wellness-pain-areas.cjs");
const { authorizationHeader, playerDay, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

const fields = {
  sleepQuality: "p_sleep_quality", fatigue: "p_fatigue", soreness: "p_soreness", stress: "p_stress",
};
const metrics = Object.keys(fields);
const submissionFields = new Set(["date", "painAreas", ...metrics]);
const isRating = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const invalid = "Choose a rating from 1 to 5 for each question and any pain areas from the body map.";

function isDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function submission(body) {
  if (!body || !isDay(body.date) || Object.keys(body).some((field) => !submissionFields.has(field))) return null;
  const hasPainAreas = Object.hasOwn(body, "painAreas");
  const painAreas = hasPainAreas ? normalizePainAreas(body.painAreas) : null;
  if (hasPainAreas && !painAreas) return null;
  const answers = { p_expected_day: body.date, ...(painAreas ? { p_pain_areas: painAreas } : {}) };
  if (painAreas && !metrics.some((metric) => Object.hasOwn(body, metric))) return answers;
  if (!metrics.every((metric) => isRating(body[metric]))) return null;
  return { ...answers, ...Object.fromEntries(metrics.map((metric) => [fields[metric], body[metric]])) };
}

function projectEntry(entry) {
  if (entry === null) return null;
  if (!entry || !metrics.every((metric) => isRating(entry[metric])) ||
      typeof entry.submittedAt !== "string" || !Number.isFinite(Date.parse(entry.submittedAt))) {
    throw new Error("Invalid daily Wellness response.");
  }
  const painAreas = normalizePainAreas(entry.painAreas);
  if (entry.painAreas != null && !painAreas) throw new Error("Invalid daily Wellness response.");
  return {
    ...Object.fromEntries(metrics.map((metric) => [metric, entry[metric]])), submittedAt: entry.submittedAt,
    ...(painAreas ? { painAreas } : {}),
  };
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

    const result = await rpc("access_player_daily_wellness_with_pain", {
      p_user_id: actor.id, p_player_id: playerId, ...answers,
    });
    if (result?.state === "unavailable") return rejectPlayer(res);
    if (result?.state === "day-changed") return fail(409, "A new day has started. Open today's check-in.");
    if (result?.state === "answered") return fail(409, "Today's Wellness check-in has already been submitted.");
    if (result?.state === "checkin-required") return fail(409, "Send today's Wellness check-in before adding pain areas.");
    if (result?.state === "pain-areas-answered") return fail(409, "Pain areas have already been saved for today.");
    if (result?.state === "invalid") return fail(400, invalid);
    if (!isDay(result?.date) || (write && (result.date !== answers.p_expected_day || result.entry === null))) {
      throw new Error("Invalid daily Wellness response.");
    }
    const entry = projectEntry(result.entry);
    if (answers.p_pain_areas && JSON.stringify(answers.p_pain_areas) !== JSON.stringify(entry?.painAreas)) {
      throw new Error("Pain areas not confirmed.");
    }
    return sendJson(res, 200, { ok: true, date: result.date, entry });
  }, { config });
}

module.exports = createWellnessHandler();
module.exports.createWellnessHandler = createWellnessHandler;
