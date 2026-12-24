const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { localDateTime } = require("../../../api/_lib/performance-rpe-schedule.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { dbRequest, paramsPath } = require("../../../api/_lib/video-analysis-database-core.js");
const { playerConfig, playerDay, playerRoute } = require("./player-access.cjs");
const { authorizeNotificationStatus, readNotificationLinks, validPlayerIds } = require("./share-notification-status.cjs");

// Preserve malformed responses. Normalising one to [] would tell every player to check in.
const readRows = (table, params) => dbRequest(paramsPath(table, params));
const unavailable = "Wellness reminders unavailable.";

async function pendingAccounts(links, day, queryRows) {
  const { organization_id, team_id } = links[0];
  const ids = new Set(links.map(({ player_id }) => player_id));
  // The daily table has a unique row per club, team, player and day. No answers are needed.
  const result = await queryRows("performance_player_daily_wellness", new URLSearchParams({
    select: "organization_id,team_id,player_id,day",
    organization_id: `eq.${organization_id}`, team_id: `eq.${team_id}`, day: `eq.${day}`,
    player_id: `in.(${[...ids].map(id => JSON.stringify(id)).join(",")})`,
    limit: String(ids.size),
  }));
  if (result?.ok !== true || !Array.isArray(result.payload)) throw new Error(unavailable);
  for (const row of result.payload) {
    if (row?.organization_id !== organization_id || row.team_id !== team_id || row.day !== day ||
        !ids.delete(row.player_id)) throw new Error(unavailable);
  }
  return links.filter(link => ids.has(link.player_id)).map(link => link.user_id);
}

async function readPending({ day, playerIds }, { queryRows, readRoster, rpc }) {
  const links = await readNotificationLinks(playerIds, queryRows, { scoped: true });
  if (!links.length) return new Set();
  if (new Set(links.map(link => link.user_id)).size !== links.length) throw new Error(unavailable);
  const squad = new Set((await readRoster()).map(({ id }) => id));
  const eligible = await Promise.all(links.filter(link => squad.has(link.player_id)).map(async link => {
    // The portal checks active account, team and organisation. Null skips dated check-in data.
    const account = await rpc("read_performance_player_portal", { p_user_id: link.user_id, p_week: null });
    return account?.playerId === link.player_id && account.demo === false ? link : null;
  }));
  const teams = new Map();
  for (const link of eligible.filter(Boolean)) {
    const key = `${link.organization_id}:${link.team_id}`;
    if (!teams.has(key)) teams.set(key, []);
    teams.get(key).push(link);
  }
  const pending = await Promise.all([...teams.values()].map(group => pendingAccounts(group, day, queryRows)));
  return new Set(pending.flat());
}

function createWellnessReminderStatus({ env = process.env, config = () => playerConfig(env), queryRows = readRows,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }), rpc = callCheckinRpc, now = () => new Date() } = {}) {
  const readStatus = playerRoute(["POST"], async (req, res) => {
    const body = await parseJsonBody(req, { maxBytes: 2048 });
    const instant = now();
    const today = playerDay(instant);
    const tomorrow = new Date(Date.parse(today + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
    if (![today, tomorrow].includes(body?.day) || Object.keys(body).length !== 2 || !validPlayerIds(body.playerIds)) {
      return sendJson(res, 400, { ok: false, reason: "Choose the current club day and up to 32 distinct player accounts." });
    }
    if (body.day === tomorrow) {
      // A travelling player's morning can precede the opening of the club's check-in.
      res.setHeader("Retry-After", String(Math.ceil((localDateTime(tomorrow, "00:00") - Number(instant)) / 1000)));
      return sendJson(res, 409, { ok: false, reason: "This club day has not started." });
    }
    const pending = await readPending(body, { queryRows, readRoster, rpc });
    if (playerDay(now()) !== today) return sendJson(res, 400, { ok: false, reason: "The club day has changed." });
    return sendJson(res, 200, { ok: true, players: body.playerIds.map(id => ({ id, due: pending.has(id) })) });
  }, { config });
  return authorizeNotificationStatus(readStatus, env, "Wellness reminder authorization is required.");
}

module.exports = { createWellnessReminderStatus, status: createWellnessReminderStatus() };
