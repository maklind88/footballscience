const { fetchRows } = require("./leaderboard-database.js");
const { isWellnessDay } = require("./wellness-body-report.cjs");

// Both Reports and Inbox use the same authorized, active roster projection.
async function readReportRoster(scope, read, onlyPlayer) {
  const org = "eq." + scope.organizationId;
  const team = "eq." + scope.teamId;
  const source = "eq.football-player-profiles-v1";
  const result = await read("squad_roster_memberships", {
    organization_id: org, team_id: team, limit: "1000",
    ...(onlyPlayer && { "metadata->>legacyId": "eq." + onlyPlayer }),
    select: "player_id,joined_on,legacy:metadata->>legacyId,squad_players!inner(display_name,legacy:metadata->>legacyId),squad_seasons!inner(id)",
    status: "eq.active", left_on: "is.null", deleted_at: "is.null", "metadata->>projectionSource": source,
    "squad_players.organization_id": org, "squad_players.status": "eq.active", "squad_players.metadata->>projectionSource": source,
    "squad_seasons.organization_id": org, "squad_seasons.team_id": team, "squad_seasons.status": "eq.active",
  });
  if (!result.ok || !Array.isArray(result.rows) || result.rows.length >= 1000) throw Error("Incomplete roster");
  const roster = new Map();
  for (const row of result.rows) {
    if (!row.legacy || row.legacy !== row.squad_players?.legacy || !row.squad_players.display_name) continue;
    if (roster.has(row.legacy) && roster.get(row.legacy)?.player_id !== row.player_id) roster.set(row.legacy, null);
    else roster.set(row.legacy, row);
  }
  return roster;
}

// Callers must authorize the team before reading the index. Reader access is
// separate from Medical's open task queue and never includes a due date.
// Select identifiers and dates only: no player responses, notes or other tasks.
async function readReportQueue(scope, today, read = fetchRows, { history = false, onlyPlayer } = {}) {
  const first = new Date(today + "T00:00:00Z");
  first.setUTCDate(first.getUTCDate() - 29);
  const from = first.toISOString().slice(0, 10);
  const org = "eq." + scope.organizationId;
  const team = "eq." + scope.teamId;
  async function rows(table, params) {
    const result = await read(table, { organization_id: org, team_id: team, limit: "1000", ...params });
    if (!result.ok || !Array.isArray(result.rows) || result.rows.length >= 1000) throw Error("Incomplete inbox");
    return result.rows;
  }
  const [roster, days, tasks] = await Promise.all([
    readReportRoster(scope, read, onlyPlayer),
    rows("performance_player_daily_wellness", {
      ...(onlyPlayer && { player_id: "eq." + onlyPlayer }),
      select: "player_id,day", day: "gte." + from, "body_report->>mode": "eq.reported", order: "day.desc,player_id.asc",
    }),
    rows("medical_review_tasks", {
      ...(onlyPlayer && { "metadata->>legacyPlayerId": "eq." + onlyPlayer }),
      select: "player_id,due_on,status,legacy:metadata->>legacyPlayerId,day:metadata->>reportDate,state:metadata->>reviewStatus",
      "metadata->>schema": "eq.wellness-body-review-v1", "metadata->>reportDate": "gte." + from,
    }),
  ]);
  const reviews = new Map(tasks.map(row => [row.player_id + ":" + row.day, row]));
  const queue = [];
  for (const { player_id: playerId, day: date } of days) {
    if (onlyPlayer && playerId !== onlyPlayer) continue;
    const row = roster.get(playerId);
    if (!row || !isWellnessDay(date) || date < from || date > today) continue;
    const review = reviews.get(row.player_id + ":" + date);
    const complete = history && review?.status === "completed" && review.state === "reviewed";
    const open = ["open", "overdue"].includes(review?.status) && ["acknowledged", "follow-up"].includes(review?.state);
    if (review && (review.legacy !== playerId || (!complete && !open))) continue;
    const due = !history && review?.state === "follow-up" && isWellnessDay(review.due_on) ? review.due_on : null;
    queue.push({ playerId, date, playerName: row.squad_players.display_name, state: review?.state || "new",
      ...(due ? { due } : {}) });
  }
  return queue;
}

module.exports = { readReportQueue, readReportRoster };
