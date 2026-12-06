const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { fetchRows } = require("../../../api/_lib/leaderboard-database.js");
const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceActivities, readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { projectGpsTestReport } = require("../../../api/_lib/performance-gps-test-report.js");
const { projectPlayerModules } = require("../../../api/_lib/player-profile.js");
const { sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerDay, playerRoute, playerWeek, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

const noReport = { ok: true, date: null, gps: [] };
const pageSize = 24;

async function readGpsScope(readRows, actorId, playerId) {
  const result = await readRows("performance_player_accounts", {
    select: "organization_id,team_id,player_id",
    user_id: `eq.${actorId}`,
    revoked_at: "is.null",
    demo_until: "is.null",
    limit: "2",
  });
  if (!result.ok) throw new Error("Player GPS account unavailable.");
  const [link] = result.rows;
  if (result.rows.length !== 1 || link.player_id !== playerId ||
      !isUuid(link.organization_id) || !isUuid(link.team_id)) return null;
  return { organization_id: `eq.${link.organization_id}`, team_id: `eq.${link.team_id}` };
}

function indexActivities(activities) {
  const byWeek = new Map();
  for (const activity of activities) {
    const noon = new Date(`${activity.date}T12:00:00Z`);
    if (!Number.isFinite(noon.getTime()) || noon.toISOString().slice(0, 10) !== activity.date) continue;
    const week = playerWeek(noon);
    if (!byWeek.has(week)) byWeek.set(week, new Map());
    byWeek.get(week).set(activity.id, activity);
  }
  return byWeek;
}

async function findLatestGps({ readRows, rpc, scope, actor, playerId, latestWeek, schedule }) {
  const query = {
    ...scope,
    select: "week_start,published:performance_gps_imports!inner()",
    "published.is_current": "eq.true",
    observations: `cs.${JSON.stringify([{ playerId }])}`,
    order: "week_start.desc",
    limit: String(pageSize),
  };
  let cursor = latestWeek;
  let operator = "lte";
  while (true) {
    const result = await readRows("performance_gps_week_snapshots", {
      ...query, week_start: `${operator}.${cursor}`,
    });
    if (!result.ok || result.rows.length > pageSize) throw new Error("Player GPS weeks unavailable.");
    for (const { week_start: week } of result.rows) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(week ?? "") || week > cursor || (operator === "lt" && week === cursor)) {
        throw new Error("Invalid player GPS week.");
      }
      cursor = week;
      operator = "lt";
      const activities = schedule.get(week);
      if (!activities) continue;

      const data = await rpc("read_courage_player_profile_modules", { p_user_id: actor.id, p_week: week });
      if (data === null) return null;
      const projection = projectPlayerModules(data, playerId, activities);
      if (!projection) throw new Error("Player GPS report unavailable.");
      const date = projection.gps[0]?.date;
      if (date) return { ok: true, date, gps: projection.gps.filter((session) => session.date === date) };
    }
    if (result.rows.length < pageSize) return noReport;
  }
}

function createLatestGpsHandler({
  config, bind = readBoundPlayer, readRows = fetchRows, rpc = callCheckinRpc, readTestReport = callCheckinRpc,
  readRoster = readPerformanceRoster, readActivities = readPerformanceActivities, now = () => new Date(),
} = {}) {
  return playerRoute(["GET"], async (req, res, target) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "gps-latest",
    }).ok) return;
    if (demo) return sendJson(res, 200, noReport);

    const instant = now();
    const tomorrow = new Date(`${playerDay(instant)}T00:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const signal = AbortSignal.timeout(8000);
    const query = (table, params) => readRows(table, params, {
      config: target, fetchImpl: (url, init) => fetch(url, { ...init, signal }),
    });
    const [scope, players, activities] = await Promise.all([
      readGpsScope(query, actor.id, playerId),
      readRoster(),
      readActivities("1900-01-01", tomorrow.toISOString().slice(0, 10)),
    ]);
    if (!scope || !players.some(({ id }) => id === playerId)) return rejectPlayer(res);
    const schedule = indexActivities(activities);
    const [report, sample] = await Promise.all([
      schedule.size ? findLatestGps({ readRows: query, rpc, scope, actor, playerId, latestWeek: playerWeek(instant), schedule })
        : noReport,
      readTestReport("read_player_gps_test_report", { p_user_id: actor.id, p_player_id: playerId }),
    ]);
    if (!report) return rejectPlayer(res);
    const metrics = projectGpsTestReport(sample, instant);
    return sendJson(res, 200, metrics ? {
      ...report,
      testReport: {
        date: metrics.date,
        gps: [{ activityId: "gps-test-report", title: "Test session", ...metrics }],
      },
    } : report);
  }, { config });
}

module.exports = createLatestGpsHandler();
module.exports.createLatestGpsHandler = createLatestGpsHandler;
