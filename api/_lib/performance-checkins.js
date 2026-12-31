const { buildSupabaseKeyHeaders, readConfig } = require("./supabase-admin.js");
const { canRateScheduledActivity } = require("./performance-rpe-schedule.js");
const { normalizePerformancePainAreas, performancePainAreaLabels } = require("./wellness-pain-areas.cjs");

const { staffSleep } = require("./player-phone-sleep.cjs");
const { projectPlayerScore } = require("./wellness-player-score.cjs");

const playerWellnessFields = ["sleepQuality", "stress", "fatigue", "soreness"];
const playerWellnessRatings = new Set(["1 / 5", "2 / 5", "3 / 5", "4 / 5", "5 / 5"]);
const wellFields = ["sleepDuration", ...playerWellnessFields];
const adminRoles = new Set(["admin", "club-admin", "team-admin"]);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const playerKey = (id) => `player:${id}`;

async function callCheckinRpc(name, fields, { signal } = {}) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) throw new Error("Check-ins unavailable.");
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: buildSupabaseKeyHeaders(serviceRoleKey, { contentType: "application/json" }),
    body: JSON.stringify(fields),
    signal: signal ?? AbortSignal.timeout(8000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error("Check-ins unavailable.");
    error.code = data?.code;
    throw error;
  }
  return data;
}

const result = (status, payload) => ({ status, payload });
const fail = (status, reason) => result(status, { ok: false, reason });

function scopeFields({ actor, organizationId, teamId }) {
  return { p_actor_id: actor.id, p_organization_id: organizationId, p_team_id: teamId };
}

function getSquadPlayers(sources) {
  return sources.players.filter(({ id }) => sources.subjectKeys.has(playerKey(id))).map(({ id, name }) => ({
    id, name: typeof name === "string" ? name.slice(0, 160) : "Player",
  }));
}

function projectWellness(rows, playerIds, dates, { includePlayerResponses = false } = {}) {
  return rows.flatMap((row) => {
    const { playerId, date, score, source } = row;
    if (!playerIds.has(playerId) || !dates.has(date)) return [];
    if (source === "player") {
      if (!includePlayerResponses || score !== null
        || !playerWellnessFields.every((key) => playerWellnessRatings.has(row[key]))) return [];
      return [{ playerId, date, score, source, ...projectPlayerScore(row),
        ...Object.fromEntries(playerWellnessFields.map((key) => [key, row[key]])) }];
    }
    if (!Number.isFinite(score) || score < 0 || score > 100) return [];
    return [{ playerId, date, score,
      ...Object.fromEntries(wellFields.filter((key) => typeof row[key] === "string").map((key) => [key, row[key].slice(0, 40)])) }];
  });
}

async function withReportedPainAreas(wellness, scope, week, playerId, dates, rpc) {
  if (!playerId || !wellness.some(({ source }) => source === "player")) return wellness;
  const reports = await rpc("read_performance_player_checkin_pain_areas", {
    ...scopeFields(scope), p_week: week, p_player_id: playerId,
  });
  if (!Array.isArray(reports)) throw new Error("Reported pain areas unavailable.");
  const labelsByDate = new Map();
  for (const report of reports) {
    if (!dates.has(report?.date)) continue;
    const areas = normalizePerformancePainAreas(report.painAreas);
    if (areas) labelsByDate.set(report.date, areas.map((area) => performancePainAreaLabels[area]));
  }
  return wellness.map((entry) => {
    const painAreaLabels = labelsByDate.get(entry.date);
    return entry.source === "player" && painAreaLabels ? { ...entry, painAreaLabels } : entry;
  });
}

function projectRpe(rows, playerIds, activities) {
  const unique = new Map();
  for (const { playerId, activityId, date, rating, answeredAt } of rows) {
    if (!playerIds.has(playerId) || !activities.has(activityId) || activities.get(activityId).date !== date) continue;
    const key = JSON.stringify([playerId,activityId]);
    // A conflicting summary must not contribute to any average or reopen a submitted assignment.
    unique.set(key, unique.has(key) ? { playerId, activityId, date, rating:null, review:true } :
      { playerId, activityId, date, rating:Number.isInteger(rating) && rating >= 0 && rating <= 10 ? rating : null, answeredAt });
  }
  return [...unique.values()];
}

function nextDay(date, offset = 1) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
}

function checkinWeekEnd(week) {
  if (typeof week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return "";
  const date = new Date(`${week}T00:00:00Z`);
  return date.getUTCDay() === 1 && date.toISOString().slice(0, 10) === week ? nextDay(week, 7) : "";
}

const courageClock = new Intl.DateTimeFormat("en", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function currentCourageActivity(activity, now) {
  const fields = courageClock.formatToParts(now);
  const parts = Object.fromEntries(fields.map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  return activity.date < today || (activity.date === today
    && (!/^\d{2}:\d{2}$/.test(activity.time ?? "") || activity.time <= `${parts.hour}:${parts.minute}`));
}

async function openRpe(scope, week, sources, body, rpc, now) {
  const activity = sources.activities.find(({ id }) => id === body?.activityId);
  const playerIds = body?.playerIds;
  if (body?.action !== "open-rpe" || !activity || !sources.activityIds.has(activity.id) ||
      !Array.isArray(playerIds) || playerIds.length < 1 || playerIds.length > 100 ||
      new Set(playerIds).size !== playerIds.length ||
      playerIds.some((id) => typeof id !== "string" || !sources.subjectKeys.has(playerKey(id)))) {
    return fail(400, "Choose a saved activity and eligible Squad players.");
  }
  const currentTime = now();
  if (!currentCourageActivity(activity, currentTime)) return fail(400, "Wait until the activity has taken place.");
  if (canRateScheduledActivity(activity, currentTime)) return fail(409, "RPE is already available in the player app.");
  const opened = await rpc("open_performance_rpe", {
    ...scopeFields(scope), p_activity_id: activity.id, p_activity_date: activity.date, p_player_ids: playerIds,
  });
  if (!Array.isArray(opened)) throw new Error("RPE assignment unavailable.");
  return result(200, { ok: true, week, opened: opened.filter((id) => playerIds.includes(id)) });
}

async function manageAccount(scope, week, sources, body, rpc) {
  if (!adminRoles.has(scope.actor.role)) return fail(403, "A team administrator can manage player accounts.");
  if (typeof body.playerId !== "string" || !sources.subjectKeys.has(playerKey(body.playerId))) {
    return fail(404, "Choose a current Squad player.");
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const revoke = body.action === "unlink-account";
  if (!revoke && (email.length > 254 || !emailPattern.test(email))) return fail(400, "Enter the player's verified account email.");
  const state = await rpc("manage_performance_player_account", {
    ...scopeFields(scope), p_player_id: body.playerId, p_email: revoke ? null : email,
  });
  if (state === "conflict") return fail(409, "That account or player already has a different link.");
  if (state === "unavailable") return fail(404, "No eligible account found. Ask an administrator to check the account and verified email.");
  if (state !== "linked" && state !== "revoked") throw new Error("Account link unavailable.");
  return result(200, { ok: true, week, linked: state === "linked" });
}

async function handleStaffCheckins({ scope, week, sources, body, write, playerId = null, rpeOnly = false, includeWellnessSummary = false },
  { rpc = callCheckinRpc, now = () => new Date() } = {}) {
  if (!scope.canEdit) return fail(403, "Individual check-ins require Performance staff access.");
  try {
    if (write) {
      if (["link-account", "unlink-account"].includes(body?.action)) return await manageAccount(scope, week, sources, body, rpc);
      return await openRpe(scope, week, sources, body, rpc, now);
    }
    const players = getSquadPlayers(sources);
    if (playerId !== null && !players.some(({ id }) => id === playerId)) return fail(404, "This Squad player is unavailable.");
    const selected = new Set(players.filter(({ id }) => !playerId || id === playerId).map(({ id }) => id));
    const currentTime = now();
    const activities = new Map(sources.activities.map((activity) => {
      const { id, date, title } = activity;
      return [id, { id, date, title: typeof title === "string" ? title.slice(0, 160) : "Activity",
        canOpen: !rpeOnly && currentCourageActivity(activity, currentTime),
        ...(!rpeOnly && canRateScheduledActivity(activity, currentTime) ? { autoRpe: true } : {}),
      }];
    }));
    const dates = new Set(Array.from({ length: 7 }, (_, index) =>
      nextDay(week, index)));
    const operation = includeWellnessSummary && !rpeOnly
      ? "read_performance_player_checkins_with_sleep" : "read_performance_player_checkins";
    const payload = await rpc(operation, {
      ...scopeFields(scope), p_week: week, p_player_ids: [...selected], p_activity_ids: [...activities.keys()],
    });
    if (!["wellness", "rpe", "linkedPlayerIds"].every((key) => Array.isArray(payload?.[key]))) throw new Error("Check-ins unavailable.");
    const rpe = projectRpe(payload.rpe, selected, activities);
    if (rpeOnly) return result(200, {
      ok: true, week, canManageAccounts: false, linkedPlayerIds: [], players, activities: [...activities.values()], wellness: [], rpe,
    });
    const wellness = projectWellness(payload.wellness, selected, dates, { includePlayerResponses: true });
    return result(200, { ok: true, week, canManageAccounts: adminRoles.has(scope.actor.role),
      linkedPlayerIds: payload.linkedPlayerIds.filter((id) => selected.has(id)), players, activities: [...activities.values()],
      ...(includeWellnessSummary && payload.deviceSleep ? {
        deviceSleep: staffSleep(payload.deviceSleep, selected, dates, payload.linkedPlayerIds),
      } : {}),
      wellness: await withReportedPainAreas(wellness, scope, week, playerId, dates, rpc),
      rpe,
    });
  } catch (error) {
    return error?.code === "42501" ? fail(403, "Your Performance access has changed.")
      : fail(503, "Player check-ins are temporarily unavailable.");
  }
}

module.exports = { callCheckinRpc, checkinWeekEnd, currentCourageActivity, handleStaffCheckins, projectWellness };
