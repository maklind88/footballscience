const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { normalizePainAreas } = require("../../../api/_lib/wellness-pain-areas.cjs");
const { normalizeWellnessBodyReport, isWellnessDay, projectWellnessBodyHistory, maxWellnessBodyBytes, normalizeBodyReportContext } =
  require("../../../api/_lib/wellness-body-report.cjs");
const { authorizationHeader, playerDay, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

const { validSleepMinutes, validSleepSource, validWellnessRevision, projectPlayerScore } = require("../../../api/_lib/wellness-player-score.cjs");

const fields = {
  sleepQuality: "p_sleep_quality", fatigue: "p_fatigue", soreness: "p_soreness", stress: "p_stress",
};
const metrics = Object.keys(fields);
const submissionFields = new Set(["date", "sleepMinutes", "sleepSource", "painAreas", "bodyReport", ...metrics]);
const editFields = new Set(["action", "date", "expectedRevision", ...metrics]);
const isRating = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const invalid = "Choose a rating from 1 to 5 for each question and any pain areas from the body map.";

function submission(body) {
  const editing = body?.action === "editRatings";
  const allowed = editing ? editFields : submissionFields;
  if (!body || !isWellnessDay(body.date) || Object.keys(body).some((field) => !allowed.has(field))) return null;
  if (editing && !validWellnessRevision(body.expectedRevision)) return null;
  const hasPainAreas = Object.hasOwn(body, "painAreas");
  const painAreas = hasPainAreas ? normalizePainAreas(body.painAreas) : null;
  const hasBodyReport = Object.hasOwn(body, "bodyReport");
  const bodyReport = hasBodyReport ? normalizeWellnessBodyReport(body.bodyReport) : null;
  if ((hasPainAreas && !painAreas) || (hasBodyReport && !bodyReport) || (hasPainAreas && hasBodyReport)) return null;
  const hasSleep = Object.hasOwn(body, "sleepMinutes");
  if (hasSleep && !validSleepMinutes(body.sleepMinutes)) return null;
  const hasSource = Object.hasOwn(body, "sleepSource");
  if (hasSource && (!hasSleep || !validSleepSource(body.sleepSource))) return null;
  const answers = { p_expected_day: body.date,
    // Preserve the original PostgreSQL precision for optimistic concurrency.
    ...(editing ? { p_expected_revision: body.expectedRevision } : {}),
    ...(hasSource ? { p_sleep_source: body.sleepSource } : {}),
    ...(hasSleep ? { p_sleep_minutes: body.sleepMinutes } : {}),
    ...(painAreas ? { p_pain_areas: painAreas } : {}),
    ...(bodyReport ? { p_body_report: bodyReport } : {}),
  };
  if (!hasSleep && (painAreas || bodyReport) && !metrics.some((metric) => Object.hasOwn(body, metric))) return answers;
  if (!metrics.every((metric) => isRating(body[metric]))) return null;
  return { ...answers, ...Object.fromEntries(metrics.map((metric) => [fields[metric], body[metric]])) };
}

function editWindow(entry, date, now) {
  const submitted = Date.parse(entry.submittedAt);
  const until = new Date(submitted + 30 * 60_000);
  if (now < submitted || now >= until || playerDay(submitted) !== date || playerDay(now) !== date) return {};
  // The daily endpoint rolls over at Eastern midnight (a whole UTC hour in EST and EDT).
  if (playerDay(until) !== date) until.setUTCMinutes(0, 0, 0);
  return { editUntil: until.toISOString(), serverNow: now.toISOString() };
}

function projectEntry(entry) {
  if (entry === null) return null;
  if (!entry || !metrics.every((metric) => isRating(entry[metric])) ||
      typeof entry.submittedAt !== "string" || !Number.isFinite(Date.parse(entry.submittedAt))) {
    throw new Error("Invalid daily Wellness response.");
  }
  const painAreas = normalizePainAreas(entry.painAreas);
  if (entry.painAreas != null && !painAreas) throw new Error("Invalid daily Wellness response.");
  const bodyReport = normalizeWellnessBodyReport(entry.bodyReport);
  if (entry.bodyReport != null && !bodyReport) throw new Error("Invalid daily Wellness body report.");
  return {
    ...Object.fromEntries(metrics.map((metric) => [metric, entry[metric]])), submittedAt: entry.submittedAt,
    ...projectPlayerScore(entry),
    ...(painAreas ? { painAreas } : {}),
    ...(bodyReport ? { bodyReport } : {}),
  };
}

async function configuredBodyReportContext({ actor, playerId, rpc }) {
  try {
    const published = await rpc("read_player_wellness_policy_context", {
      p_user_id: actor.id, p_player_id: playerId,
    });
    if (published && typeof published === "object") return published;
  } catch { /* Review settings are optional and cannot interrupt a check-in. */ }
  return JSON.parse(process.env.PLAYER_WELLNESS_BODY_REPORT_CONTEXT || "{}");
}

function createWellnessHandler({
  config, bind = readBoundPlayer, rpc = callCheckinRpc, now = () => new Date(),
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
  bodyReportEnabled = () => process.env.PLAYER_WELLNESS_BODY_REPORT_ENABLED === "true",
  readBodyReportContext = configuredBodyReportContext,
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

    const enabled = bodyReportEnabled() === true;
    const answers = write ? submission(await parseJsonBody(req, { maxBytes: enabled ? maxWellnessBodyBytes : 1024 })) : {};
    if (!answers) return fail(400, invalid);
    if (answers.p_body_report && !enabled) return fail(403, "Body reporting is unavailable for this account.");
    if (!(await readRoster()).some((player) => player.id === playerId)) {
      return fail(403, "Wellness is available to players on the active team roster.");
    }

    const editing = answers.p_expected_revision !== undefined;
    const operation = editing ? "edit_player_daily_wellness_ratings" :
      answers.p_sleep_source ? "submit_player_device_wellness" : "access_player_daily_wellness_with_sleep";
    const result = await rpc(operation, {
      ...(enabled || editing ? { p_body_enabled: enabled } : {}),
      p_user_id: actor.id, p_player_id: playerId, ...answers,
    });
    if (result?.state === "unavailable") return rejectPlayer(res);
    if (result?.state === "day-changed") return fail(409, "A new day has started. Open today's check-in.");
    if (result?.state === "edit-expired") return fail(409, "The 30-minute window to edit this check-in has closed.");
    if (result?.state === "edit-conflict") return fail(409, "Your ratings have changed. Refresh Wellness before editing again.");
    if (editing && result?.state === "checkin-required") return fail(409, "Submit today's check-in before editing your ratings.");
    if (result?.state === "answered") return fail(409, "Today's Wellness check-in has already been submitted.");
    if (result?.state === "checkin-required") return fail(409, answers.p_body_report
      ? "Send today's Wellness check-in before adding a body report."
      : "Send today's Wellness check-in before adding pain areas.");
    if (result?.state === "pain-areas-answered") return fail(409, "Pain areas have already been saved for today.");
    if (result?.state === "body-report-answered") return fail(409, "A body report has already been saved for today.");
    if (result?.state === "invalid-previous") return fail(409, "Refresh your body report history before linking a previous report.");
    if (result?.state === "invalid") return fail(400, invalid);
    if (!isWellnessDay(result?.date) || (write && (result.date !== answers.p_expected_day || result.entry === null))) {
      throw new Error("Invalid daily Wellness response.");
    }
    const entry = projectEntry(result.entry);
    if (editing && (!metrics.every((metric) => entry[metric] === answers[fields[metric]]) ||
        entry.wellnessScore !== metrics.reduce((sum, metric) => sum + entry[metric], 0) / metrics.length)) {
      throw new Error("Wellness ratings not confirmed.");
    }
    if (answers.p_sleep_minutes !== undefined && entry?.sleepMinutes !== answers.p_sleep_minutes) {
      throw new Error("Sleep duration not confirmed.");
    }
    if (answers.p_sleep_source && entry?.sleepSource !== answers.p_sleep_source) {
      throw new Error("Sleep source not confirmed.");
    }
    if (answers.p_pain_areas && JSON.stringify(answers.p_pain_areas) !== JSON.stringify(entry?.painAreas)) {
      throw new Error("Pain areas not confirmed.");
    }
    if (answers.p_body_report && JSON.stringify(answers.p_body_report) !== JSON.stringify(entry?.bodyReport)) {
      throw new Error("Wellness body report not confirmed.");
    }
    const history = enabled ? projectWellnessBodyHistory(result.history ?? []) : [];
    const response = { ok: true, date: result.date, entry, ...(history.length ? { history } : {}) };
    if (enabled) {
      response.bodyReportEnabled = true;
      try {
        const context = normalizeBodyReportContext(await readBodyReportContext({ actor, playerId, rpc }));
        if (Object.keys(context).length) response.bodyReportContext = context;
      } catch { /* An unavailable prompts configuration must not hide a saved report. */ }
    }
    if (entry) Object.assign(entry, editWindow(entry, result.date, now()));
    return sendJson(res, 200, response);
  }, { config });
}

module.exports = createWellnessHandler();
module.exports.createWellnessHandler = createWellnessHandler;
