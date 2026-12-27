const { DateTime } = require("luxon");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { readReportQueue } = require("./medical-wellness-inbox.cjs");
const { isWellnessDay, projectWellnessBodyHistory } = require("./wellness-body-report.cjs");
const { sendJson } = require("./supabase-admin.js");

const validPlayer = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,193}$/.test(id);

async function single(read, table, params) {
  const result = await read(table, { ...params, limit: "2" });
  if (!result.ok || !Array.isArray(result.rows)) throw Error("Reader lookup unavailable");
  return result.rows.length === 1 ? result.rows[0] : null;
}

// Never infer this permission from an admin title, email or client profile.
// Only the server-managed membership can carry a grant; recheck on every GET.
async function readerScope(actor, teamId, readScope, read) {
  if (actor?.role !== "admin" || actor.status !== "active" || !isUuid(actor.id)) return null;
  const identity = await readScope(actor);
  const user = identity.actor;
  if (!identity.ok || user?.id !== actor.id || user.status !== "active" || user.bootstrapRole !== "admin"
    || user.role !== "admin" || user.profile?.status !== "active" || user.profile.primaryTeamId !== teamId) return null;
  const teams = identity.scope.teams.filter(row => row.id === teamId);
  if (teams.length !== 1 || !isUuid(teams[0].organizationId)) return null;
  const organizationId = teams[0].organizationId;
  const memberships = identity.scope.memberships.filter(row => row.status === "active" && row.role === "admin"
    && row.scope === "organization" && row.organizationId === organizationId && row.relationship === "staff" && row.acceptedAt);
  if (memberships.length !== 1 || !isUuid(memberships[0].id)) return null;
  const org = "eq." + organizationId;
  const team = "eq." + teamId;
  const member = await single(read, "platform_memberships", {
    select: "grant:metadata->medicalInboxReader", id: "eq." + memberships[0].id, organization_id: org,
    user_id: "eq." + actor.id, scope: "eq.organization", status: "eq.active", role: "eq.admin",
    relationship: "eq.staff", accepted_at: "not.is.null", deleted_at: "is.null",
  });
  const grant = member?.grant;
  if (grant?.userId !== actor.id || grant.teamId !== teamId || grant.organizationId !== organizationId
    || grant.membershipId !== memberships[0].id || grant.access !== "reports-read-v1") return null;
  const onlyPlayer = grant.playerId;
  if (grant.scope === "player" ? !validPlayer(onlyPlayer) : grant.scope !== "team" || onlyPlayer !== undefined) return null;
  const scope = await resolvePerformanceTeam({ actor: user, scope: { teams, memberships } }, "read", read);
  if (scope?.teamId !== teamId || scope.organizationId !== organizationId || scope.actor.role !== "admin") return null;
  const [link, squad] = await Promise.all([
    single(read, "platform_tenant_links", { select: "module_record_id", organization_id: org, team_id: team,
      module_id: "eq.player-profiles", module_table: "eq.squad_teams", scope: "eq.team", status: "eq.active" }),
    single(read, "squad_teams", { select: "id", organization_id: org, id: team, status: "eq.active" }),
  ]);
  return link?.module_record_id === teamId && squad?.id === teamId ? { organizationId, teamId, onlyPlayer } : null;
}

function createMedicalWellnessReader({ readScope = resolvePlatformActorScope, read = fetchRows,
  today = () => DateTime.now().setZone("America/New_York").toISODate() } = {}) {
  return async (req, res, actor, params) => {
    res.setHeader("Cache-Control", "private, no-store");
    const fail = code => sendJson(res, code, { ok: false, reason: "Player report unavailable." });
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return fail(405);
    }
    const teamId = params.get("teamId");
    const player = params.get("player");
    const date = params.get("date");
    const detail = player !== null || date !== null;
    if (!isUuid(teamId) || teamId !== teamId.toLowerCase() || params.size !== (detail ? 4 : 2)
      || (detail && (!validPlayer(player) || !isWellnessDay(date)))) return fail(400);
    try {
      const scope = await readerScope(actor, teamId, readScope, read);
      if (!scope) return fail(403);
      if (detail && scope.onlyPlayer && scope.onlyPlayer !== player) return fail(404);
      const day = today();
      const queue = await readReportQueue(scope, day, read, { history: true, onlyPlayer: player || scope.onlyPlayer });
      if (!detail) return sendJson(res, 200, { ok: true, today: day, queue });
      // The detail must still be in the authorized roster and 30-day window.
      const matches = queue.filter(row => row.playerId === player && row.date === date);
      if (matches.length !== 1) return fail(404);
      const row = await single(read, "performance_player_daily_wellness", {
        select: "player_id,date:day,bodyReport:body_report", organization_id: "eq." + scope.organizationId,
        team_id: "eq." + teamId, player_id: "eq." + player, day: "eq." + date, "body_report->>mode": "eq.reported",
      });
      if (row?.player_id !== player || row.date !== date || row.bodyReport?.mode !== "reported") return fail(404);
      return sendJson(res, 200, { ok: true, playerId: player, reports: projectWellnessBodyHistory([row]) });
    } catch {
      return fail(503);
    }
  };
}

module.exports = { createMedicalWellnessReader, handleMedicalWellnessReader: createMedicalWellnessReader(),
  medicalReaderScope: (actor, teamId) => readerScope(actor, teamId, resolvePlatformActorScope, fetchRows) };
