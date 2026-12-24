const { createHash, timingSafeEqual } = require("node:crypto");
const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { callCheckinRpc, checkinWeekEnd } = require("../../../api/_lib/performance-checkins.js");
const { readPlayerPortalSources, readRpeActivities } = require("../../../api/_lib/performance-load-sources.js");
const { assignedRating } = require("../../../api/_lib/performance-player-rpe.js");
const { localDateTime, scheduledActivityStart, scheduledRpeOpening } = require("../../../api/_lib/performance-rpe-schedule.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerConfig, playerDay, playerWeek } = require("./player-access.cjs");

const tickUrl = "https://player.footballscience.xyz/api/rpe-reminders/tick";
const secretPattern = /^[a-f0-9]{64}$/;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const lateSessionGrace = 3 * 60 * 60 * 1000;
const unavailable = "RPE reminders are temporarily unavailable.";

function validReminderSecret(value) {
  return typeof value === "string" && value.length === 64 && secretPattern.test(value);
}

function authorized(req, secret) {
  if (!secret) return false;
  const provided = Buffer.from(String(authorizationHeader(req)));
  const expected = Buffer.from(`Bearer ${secret}`);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function shiftDay(day, offset) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function validRequest(body, today) {
  const { day, playerIds } = body ?? {};
  const filter = body?.sessionKey;
  const validKey = filter === "untimed" || (typeof filter === "string" && /^[a-f0-9]{64}$/.test(filter));
  return typeof day === "string" && dayPattern.test(day) && [shiftDay(today, -1), today, shiftDay(today, 1)].includes(day) &&
    (Object.keys(body).length === 2 || (Object.keys(body).length === 3 && validKey)) &&
    Array.isArray(playerIds) && playerIds.length > 0 && playerIds.length <= 32 &&
    new Set(playerIds).size === playerIds.length &&
    playerIds.every((id) => typeof id === "string" && id === id.toLowerCase().trim() && isUuid(id));
}

async function reminderActivities(activities, day, now) {
  const { teamEvent } = await import("../../../src/modules/session-planner/session-player-sharing.mjs");
  const midnight = localDateTime(shiftDay(day, 1), "00:00");
  return activities.filter((activity) => activity.date === day).flatMap((activity) => {
    const visibility = typeof activity.visibility === "string" ? activity.visibility.trim().toLowerCase() : activity.visibility;
    const status = typeof activity.status === "string" ? activity.status.trim().toLowerCase() : activity.status;
    if (!teamEvent(activity)) return [];
    const session = { ...activity, visibility, status };
    const opensAt = scheduledRpeOpening(session);
    const startsAt = scheduledActivityStart(session);
    const sessionKey = activity.time == null || activity.time === "" ? "untimed"
      : createHash("sha256").update(JSON.stringify([day, activity.id])).digest("hex");
    const cutoff = opensAt >= midnight ? midnight + lateSessionGrace : midnight;
    return Number.isFinite(opensAt) && opensAt < cutoff && now < cutoff ? [{ id: activity.id, opensAt, sessionKey, startsAt }] : [];
  }).slice(0, 200);
}

async function readReminderState(id, week, candidates, sources, now, rpc) {
  const inactive = { id, due: false };
  const fields = { p_user_id: id, p_week: week };
  const portal = await rpc("read_performance_player_portal", fields);
  if (!portal || portal.demo || !sources.squadPlayerIds.has(portal.playerId)) return inactive;
  if (!Array.isArray(portal.rpe)) throw new Error("RPE ratings unavailable.");
  const stored = await rpc("read_performance_scheduled_rpe", {
    ...fields, p_player_id: portal.playerId, p_activity_ids: candidates.map((activity) => activity.id),
  });
  if (stored === null) return inactive;
  if (!Array.isArray(stored)) throw new Error("RPE history unavailable.");

  const answered = new Set([...portal.rpe, ...stored].filter(({ rating }) => assignedRating(rating))
    .map(({ activityId }) => activityId));
  const remaining = candidates.filter((activity) => !answered.has(activity.id));
  if (remaining.some(({ opensAt }) => opensAt <= now)) return { id, due: true };
  const nextAt = Math.min(...remaining.map(({ opensAt }) => opensAt));
  return Number.isFinite(nextAt) ? { ...inactive, nextAt } : inactive;
}

function createRpeReminderStatus({ env = process.env, config = () => playerConfig(env),
  readSources = readPlayerPortalSources, rpc = callCheckinRpc, now = () => new Date() } = {}) {
  return async function rpeReminderStatus(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const secret = env.PLAYER_RPE_REMINDER_SECRET;
    if (env.VERCEL_ENV !== "production" || !validReminderSecret(secret) || !authorized(req, secret)) {
      return sendJson(res, 401, { ok: false, reason: "RPE reminder authorization is required." });
    }
    try {
      if (!config()) return sendJson(res, 503, { ok: false, reason: unavailable });
      const body = await parseJsonBody(req, { maxBytes: 2048 });
      const instant = now();
      if (!validRequest(body, playerDay(instant))) {
        return sendJson(res, 400, { ok: false, reason: "Choose a nearby day and up to 32 distinct player accounts." });
      }
      const { day, playerIds } = body;
      const week = playerWeek(new Date(`${day}T12:00:00Z`));
      const sources = await readSources(week, checkinWeekEnd(week));
      const candidates = (await reminderActivities(sources.activities, day, Number(instant)))
        .filter(activity => !body.sessionKey || body.sessionKey === activity.sessionKey);
      const players = candidates.length
        ? await Promise.all(playerIds.map((id) => readReminderState(id, week, candidates, sources, Number(instant), rpc)))
        : playerIds.map((id) => ({ id, due: false }));
      return sendJson(res, 200, { ok: true, players });
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") {
        return sendJson(res, 413, { ok: false, reason: "This request is too large." });
      }
      return sendJson(res, 503, { ok: false, reason: unavailable });
    }
  };
}

// Send only the club day, first training time and recently opened sessions. The
// signed status request checks each session against the live schedule again.
async function checkinPlan(instant, readActivities) {
  const day = playerDay(instant);
  const yesterday = shiftDay(day, -1);
  const now = Number(instant);
  const activities = await readActivities(yesterday, shiftDay(day, 1));
  const { isTeamTraining } = await import("../../../src/modules/periodization/periodization-plan-check.mjs");
  const [previous, today] = await Promise.all([yesterday, day].map(date => reminderActivities(activities, date, now)));
  const teamTraining = new Set(activities.filter(isTeamTraining).map(item => item.id));
  const starts = today.filter(item => teamTraining.has(item.id) && Number.isFinite(item.startsAt));
  const sessions = [yesterday, day].flatMap(date =>
    (day === date ? today : previous)
      .filter(({ opensAt, sessionKey }) => sessionKey !== "untimed" && opensAt <= now && now - opensAt < 45 * 60_000)
      .map(({ sessionKey, opensAt }) => ({ day: date, sessionKey, opensAt })));
  return { day, firstTrainingAt: starts.length ? Math.min(...starts.map(item => item.startsAt)) : null, sessions };
}

function createRpeReminderDispatch({ env = process.env, fetchImpl = fetch,
  readActivities = readRpeActivities, now = () => new Date(), config = () => playerConfig(env) } = {}) {
  return async function rpeReminderDispatch(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    if (env.VERCEL_ENV !== "production" || !authorized(req, String(env.CRON_SECRET || "").trim())) {
      return sendJson(res, 401, { ok: false, reason: "RPE reminder dispatch authorization is required." });
    }
    const secret = env.PLAYER_RPE_REMINDER_SECRET;
    if (!validReminderSecret(secret)) return sendJson(res, 503, { ok: false, reason: unavailable });
    try {
      // A schedule outage must not stop video or IDP, or turn into a spurious 8 am reminder.
      const plan = config() ? await checkinPlan(now(), readActivities).catch(() => null) : null;
      const response = await fetchImpl(tickUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok && plan) return sendJson(res, 200, { ok: true });
    } catch { /* Keep runtime details and credentials out of the response. */ }
    return sendJson(res, 503, { ok: false, reason: unavailable });
  };
}

module.exports = {
  status: createRpeReminderStatus(), dispatch: createRpeReminderDispatch(), createRpeReminderStatus, createRpeReminderDispatch,
};
