const { createHash } = require("node:crypto");
const { fetchRows } = require("./leaderboard-database.js");
const { isUuid } = require("./leaderboard-contract.js");

const pageSize = 30;
const sources = [
  { kind: "rpe", title: "RPE submitted", table: "performance_rpe_checkins", key: "activity_id", time: "answered_at" },
  { kind: "wellness", title: "Wellness submitted", table: "performance_player_daily_wellness", key: "day", time: "submitted_at" },
];
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function validText(value, maxLength) {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function asUtcTimestamp(value) {
  const match = typeof value === "string" && timestampPattern.exec(value);
  const time = match && Date.parse(value);
  // Keep database microseconds for ordering and the next page's boundary.
  return Number.isFinite(time)
    ? `${new Date(time).toISOString().slice(0, -1)}${(match[1] || "").padEnd(6, "0").slice(3)}Z`
    : null;
}

function validKey(kind, key) {
  return kind === "wellness" ? typeof key === "string" && datePattern.test(key) : validText(key, 180);
}

function decodeCursor(token, playerId) {
  if (!token || token.length > 1600 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const fields = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    if (!Array.isArray(fields) || fields.length !== 5) return null;
    const [version, player, createdAt, kind, key] = fields;
    if (version !== 1 || player !== playerId || !createdAt || asUtcTimestamp(createdAt) !== createdAt
      || !sources.some((source) => source.kind === kind) || !validKey(kind, key)) return null;
    return { createdAt, kind, key };
  } catch {
    return null;
  }
}

function parsePerformancePlayerHistoryQuery(params) {
  const playerId = params.get("playerId");
  const token = params.get("cursor");
  const cursor = token === null ? null : decodeCursor(token, playerId);
  if ((token !== null && !cursor) || params.getAll("view").length !== 1 || params.getAll("playerId").length !== 1
    || params.getAll("cursor").length > 1 || [...params.keys()].some((key) => !["view", "playerId", "cursor"].includes(key))
    || !validText(playerId, 193) || playerId !== playerId.trim()) return null;
  return { playerId, cursor };
}

function matchesPerformancePlayerHistoryTeam(platform, team) {
  const primary = platform.scope?.primary;
  const profile = platform.actor?.profile;
  return isUuid(team.teamId) && isUuid(team.organizationId)
    && [primary?.teamId, profile?.primaryTeamId].every((id) => !id || id === team.teamId)
    && [primary?.organizationId, profile?.primaryOrganizationId].every((id) => !id || id === team.organizationId);
}

async function readSource(scope, playerId, source, cursor, readRows) {
  const { kind, title, table, key, time } = source;
  const params = {
    select: `${key},${time}`,
    organization_id: `eq.${scope.organizationId}`,
    team_id: `eq.${scope.teamId}`,
    player_id: `eq.${playerId}`,
    [time]: "not.is.null",
    order: `${time}.desc,${key}.desc`,
    limit: String(pageSize + 1),
  };
  if (cursor?.kind === kind) {
    // Keep the database's ordering of tied row keys regardless of its text collation.
    params.or = `(${time}.lt.${cursor.createdAt},and(${time}.eq.${cursor.createdAt},${key}.lt.${JSON.stringify(cursor.key)}))`;
  } else if (cursor) {
    params[time] = `${kind > cursor.kind ? "lte" : "lt"}.${cursor.createdAt}`;
  }
  const result = await readRows(table, params, {
    fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(8000) }),
  });
  if (!result.ok || !Array.isArray(result.rows)) throw new Error("Player history source unavailable.");
  return result.rows.map((row) => {
    const createdAt = asUtcTimestamp(row[time]);
    const rowKey = row[key];
    if (!createdAt || !validKey(kind, rowKey)) throw new Error("Invalid player history row.");
    const id = createHash("sha256")
      .update(JSON.stringify([scope.organizationId, scope.teamId, playerId, kind, rowKey])).digest("hex");
    return { key: rowKey, event: { id: `${kind}:${id}`, source: "player-app", kind, title, createdAt } };
  });
}

async function readPerformancePlayerHistory(scope, { playerId, cursor }, readRows = fetchRows) {
  const results = await Promise.all(sources.map((source) => readSource(scope, playerId, source, cursor, readRows)));
  const rows = results.flat().sort(({ event: first }, { event: second }) => first.createdAt === second.createdAt
    ? first.kind.localeCompare(second.kind)
    : first.createdAt < second.createdAt ? 1 : -1);
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    ok: true,
    events: page.map(({ event }) => event),
    nextCursor: rows.length > pageSize
      ? Buffer.from(JSON.stringify([1, playerId, last.event.createdAt, last.event.kind, last.key])).toString("base64url")
      : null,
  };
}

module.exports = { matchesPerformancePlayerHistoryTeam, parsePerformancePlayerHistoryQuery, readPerformancePlayerHistory };
