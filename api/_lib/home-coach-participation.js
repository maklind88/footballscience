const { DateTime } = require("luxon");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");

const roles = new Set(["coach", "admin", "club-admin", "team-admin", "performance"]);

// Call only after resolving the requesting staff member and the canonical team.
// Use Medical's shared projections. A new body map is never an availability change.
async function participationNotice({ team, role, date, now }, { readRows = fetchRows } = {}) {
  if (!roles.has(role) || !hasModulePermission({ role }, "player-profiles", "read")
    || !isUuid(team?.id) || !isUuid(team.organizationId) || !Number.isFinite(now)) return null;
  const local = DateTime.fromMillis(now, { zone: "America/New_York" });
  if (!local.isValid || local.toISODate() !== date) return null;
  const start = local.startOf("day");
  const scope = { organization_id: "eq." + team.organizationId, team_id: "eq." + team.id };
  async function read(table, params) {
    const result = await readRows(table, { ...scope, ...params, limit: "501" });
    if (!result?.ok || !Array.isArray(result.rows) || result.rows.length > 500) {
      throw new Error("Availability updates unavailable.");
    }
    return result.rows;
  }
  const shared = {
    select: "player_id,updated_at,share_with_coach", share_with_coach: "eq.true",
    updated_at: "gte." + start.toUTC().toISO(),
  };
  const [recommendations, plans] = await Promise.all([
    read("medical_coach_availability", { ...shared, recommendation_date: "gte." + date }),
    read("medical_coach_availability_plans", { ...shared, ends_on: "gte." + date }),
  ]);
  const changed = [...recommendations, ...plans].filter(row => row?.share_with_coach === true
    && isUuid(row.player_id) && Date.parse(row.updated_at) >= start.toMillis() && Date.parse(row.updated_at) <= now);
  if (!changed.length) return null;
  const members = await read("squad_roster_memberships", {
    select: "player_id,squad_players!inner(id),squad_seasons!inner(id)",
    status: "eq.active", deleted_at: "is.null", left_on: "is.null",
    "squad_players.organization_id": scope.organization_id, "squad_players.status": "eq.active",
    "squad_seasons.organization_id": scope.organization_id, "squad_seasons.team_id": scope.team_id,
    "squad_seasons.status": "eq.active",
  });
  const active = new Set(members.map(row => row.player_id));
  const updates = changed.filter(row => active.has(row.player_id));
  if (!updates.length) return null;
  const latest = Math.max(...updates.map(row => Date.parse(row.updated_at)));
  return {
    kind: role === "performance" ? "participation" : "availability",
    count: new Set(updates.map(row => row.player_id)).size, date,
    time: DateTime.fromMillis(latest, { zone: local.zone }).toFormat("HH:mm"), revision: String(latest),
  };
}

module.exports = { participationNotice };
