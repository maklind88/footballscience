const { projectActuals } = require("./performance-gps-actuals.js");
const { fetchRows } = require("./leaderboard-database.js");

const dayMs = 86_400_000;
const allowedRoles = new Set(["admin", "club-admin", "team-admin", "coach", "performance", "medical"]);
const metrics = ["distance", "hml", "hsr", "sprint", "gpsMinutes", "accelerations", "decelerations", "maxSpeed"];
const baselineMetrics = ["distance", "hsr", "sprint"];
const baselineDays = 28;
const minimumBaselineSessions = 3;

const isoDay = (timestamp) => new Date(timestamp).toISOString().slice(0, 10);
const utcDay = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date ?? "") ? Date.parse(`${date}T00:00:00Z`) : NaN;

function monday(date) {
  const time = utcDay(date);
  const weekday = (new Date(time).getUTCDay() + 6) % 7;
  return isoDay(time - weekday * dayMs);
}

function gpsRangeBounds(from, through, { maximumDays = 366 } = {}) {
  const start = utcDay(from);
  const finish = utcDay(through);
  if (!Number.isFinite(start) || !Number.isFinite(finish) || isoDay(start) !== from || isoDay(finish) !== through ||
      start > finish || finish - start >= maximumDays * dayMs || from < "1900-01-01" || through >= "9999-12-31") return null;
  return { from, through, end: isoDay(finish + dayMs), firstWeek: monday(from), lastWeek: monday(through) };
}

function parsePlayerGpsBaselineQuery(params) {
  const playerId = params.get("player");
  const week = params.get("week");
  const start = utcDay(week);
  if (params.size !== 3 || !playerId || playerId.length > 193 || playerId !== playerId.trim() ||
      /[\u0000-\u001f\u007f]/.test(playerId) || !Number.isFinite(start) ||
      isoDay(start) !== week || new Date(start).getUTCDay() !== 1) return null;
  const bounds = gpsRangeBounds(isoDay(start - baselineDays * dayMs), isoDay(start - dayMs));
  return bounds ? { playerId, week, bounds } : null;
}

function limitPlayerGpsBaselineQuery(query, through) {
  if (query.bounds.through <= through) return query;
  const bounds = gpsRangeBounds(isoDay(utcDay(through) - (baselineDays - 1) * dayMs), through);
  return bounds ? { ...query, bounds } : null;
}

async function readPublishedGpsSnapshots(scope, bounds, readRows = fetchRows) {
  if (!allowedRoles.has(scope.actor.role)) throw new Error("GPS access unavailable.");
  const filters = { organization_id: `eq.${scope.organizationId}`, team_id: `eq.${scope.teamId}` };
  const signal = AbortSignal.timeout(5000);
  const options = { fetchImpl: (url, init) => fetch(url, { ...init, signal }) };
  const current = await readRows("performance_gps_imports", {
    ...filters, select: "dataset_sha256", is_current: "eq.true", limit: "2",
  }, options);
  if (!current.ok || current.rows.length > 1) throw new Error("GPS import unavailable.");
  if (!current.rows.length) return null;
  const hash = current.rows[0].dataset_sha256;
  if (!/^[0-9a-f]{64}$/.test(hash ?? "")) throw new Error("GPS import unavailable.");
  const snapshots = await readRows("performance_gps_week_snapshots", {
    ...filters, dataset_sha256: `eq.${hash}`, select: "week_start,observations",
    and: `(week_start.gte.${bounds.firstWeek},week_start.lte.${bounds.lastWeek})`,
    order: "week_start.asc", limit: "55",
  }, options);
  if (!snapshots.ok || snapshots.rows.length > 54) throw new Error("GPS snapshots unavailable.");
  return snapshots.rows;
}

function summarize(rows) {
  const byMetric = new Map(metrics.map((metric) => [metric, new Map()]));
  for (const { playerId, metrics: values, sessionDurationMinutes, comparable } of rows) {
    for (const [metric, players] of byMetric) {
      const value = metric === "gpsMinutes" ? sessionDurationMinutes : values[metric];
      if (!Number.isFinite(value) || (["hsr", "sprint"].includes(metric) && !comparable.includes(metric))) continue;
      const prior = players.get(playerId) ?? 0;
      players.set(playerId, metric === "maxSpeed" ? Math.max(prior, value) : prior + value);
    }
  }
  return {
    players: new Set(rows.map(({ playerId }) => playerId)).size,
    activities: new Set(rows.map(({ activityId }) => activityId)).size,
    metrics: Object.fromEntries([...byMetric].filter(([, players]) => players.size).map(([metric, players]) => [
      metric, { average: [...players.values()].reduce((sum, value) => sum + value, 0) / players.size, players: players.size },
    ])),
  };
}

function summarizeGpsRange(snapshots, { players, activities }) {
  if (snapshots === null) return { status: "not-connected" };
  const scheduleByWeek = new Map();
  for (const activity of activities) {
    const time = utcDay(activity.date);
    if (!Number.isFinite(time) || isoDay(time) !== activity.date) continue;
    const start = monday(activity.date);
    if (!scheduleByWeek.has(start)) scheduleByWeek.set(start, new Map());
    scheduleByWeek.get(start).set(activity.id, activity.type);
  }
  const playerIds = players.map(({ id }) => id);
  const all = [];
  const training = [];
  const matches = [];
  const weeks = [];
  for (const { week_start, observations } of snapshots) {
    const schedule = scheduleByWeek.get(week_start);
    if (!schedule || !Array.isArray(observations)) continue;
    const rows = projectActuals(observations, playerIds, schedule.keys());
    if (!rows.length) continue;
    for (const row of rows) {
      all.push(row);
      const group = schedule.get(row.activityId) === "match" ? matches : training;
      group.push(row);
    }
    weeks.push({ week: week_start, ...summarize(rows) });
  }
  return {
    status: "ready",
    rosterSize: playerIds.length,
    scheduled: [...scheduleByWeek.values()].reduce((sum, schedule) => sum + schedule.size, 0),
    all: summarize(all), training: summarize(training), matches: summarize(matches), weeks,
  };
}

function summarizePlayerGpsBaseline(snapshots, activities, { playerId, bounds }) {
  const { from, through } = bounds;
  const period = { from, through, minimumSessions: minimumBaselineSessions };
  if (snapshots === null) return { status: "not-connected", ...period, metrics: {} };

  const activityWeeks = new Map();
  for (const { id, date } of activities) {
    const time = utcDay(date);
    if (date >= from && date <= through && Number.isFinite(time) && isoDay(time) === date) {
      activityWeeks.set(id, monday(date));
    }
  }
  const observations = snapshots.flatMap(({ week_start, observations }) => Array.isArray(observations)
    ? observations.filter((row) => row?.playerId === playerId && activityWeeks.get(row.activityId) === week_start)
    : []);
  const rows = projectActuals(observations, [playerId], activityWeeks.keys());
  const type = new Map(activities.map(a => [a.id, a.type]));
  const byType = Object.fromEntries(["training", "recovery", "match"].map(key =>
    [key, baselineAverages(rows.filter(row => type.get(row.activityId) === key))]));
  return { status: "ready", ...period, metrics: baselineAverages(rows), byType };
}

function baselineAverages(rows) {
  const results = {};
  for (const metric of baselineMetrics) {
    const values = rows.filter((row) => metric === "distance" || row.comparable.includes(metric))
      .map((row) => row.metrics[metric]).filter(Number.isFinite);
    const count = values.length;
    if (count) results[metric] = {
      count,
      average: count >= minimumBaselineSessions ? values.reduce((sum, value) => sum + value, 0) / count : null,
    };
  }
  return results;
}

module.exports = {
  gpsRangeBounds, readPublishedGpsSnapshots, summarizeGpsRange, parsePlayerGpsBaselineQuery, limitPlayerGpsBaselineQuery,
  summarizePlayerGpsBaseline,
};
