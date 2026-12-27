const { DateTime } = require("luxon");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { readReportQueue } = require("./medical-wellness-inbox.cjs");
const { isWellnessDay, projectWellnessBodyHistory } = require("./wellness-body-report.cjs");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const { callCheckinRpc } = require("./performance-checkins.js");

const validPlayer = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,193}$/.test(id);

async function single(read, table, params) {
  const result = await read(table, { ...params, limit: "2" });
  if (!result.ok || !Array.isArray(result.rows)) throw Error("Reader lookup unavailable");
  return result.rows.length === 1 ? result.rows[0] : null;
}

// Never infer this permission from an admin title, email or client profile.
// Only the server-managed membership can carry a grant; recheck on every request.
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
  if (link?.module_record_id !== teamId || squad?.id !== teamId) return null;
  return { organizationId, teamId, onlyPlayer,
    teamReceipts: grant.scope === "team" && grant.receiptAccess === "team-reports-v1" };
}

async function readReceipts(rpc, scope, actor, player, date, acknowledge) {
  if (!scope.teamReceipts) return null;
  const result = await rpc("medical_reader_receipts", { p_actor: actor.id, p_team: scope.teamId,
    p_player: player, p_day: date, p_ack: acknowledge });
  if (result?.allowed !== true || !Array.isArray(result.receipts)) return null;
  return new Set(result.receipts.map(item => item.playerId + ":" + item.date));
}

function createMedicalWellnessReader({ readScope = resolvePlatformActorScope, read = fetchRows,
  today = () => DateTime.now().setZone("America/New_York").toISODate(), rpc = callCheckinRpc } = {}) {
  return async (req, res, actor, params) => {
    res.setHeader("Cache-Control", "private, no-store");
    const fail = code => sendJson(res, code, { ok: false, reason: "Player report unavailable." });
    const acknowledge = params.get("view") === "wellness-body-receipt";
    const method = acknowledge ? "POST" : "GET";
    if (req.method !== method) {
      res.setHeader("Allow", method);
      return fail(405);
    }
    try {
      const body = acknowledge ? await parseJsonBody(req, { maxBytes: 1024 }) : null;
      if (acknowledge && (params.size !== 1 || !body || Object.keys(body).length !== 3)) return fail(400);
      const teamId = acknowledge ? body.teamId : params.get("teamId");
      const player = acknowledge ? body.player : params.get("player");
      const date = acknowledge ? body.date : params.get("date");
      const detail = acknowledge || player !== null || date !== null;
      if (typeof teamId !== "string" || !isUuid(teamId) || teamId !== teamId.toLowerCase()
        || (!acknowledge && params.size !== (detail ? 4 : 2))
        || (detail && (!validPlayer(player) || typeof date !== "string" || !isWellnessDay(date)))) return fail(400);
      const scope = await readerScope(actor, teamId, readScope, read);
      if (!scope || (acknowledge && !scope.teamReceipts)) return fail(403);
      if (detail && scope.onlyPlayer && scope.onlyPlayer !== player) return fail(404);
      const day = today();
      const queue = await readReportQueue(scope, day, read, { history: true, onlyPlayer: player || scope.onlyPlayer });
      if (!detail) {
        const receipts = await readReceipts(rpc, scope, actor, null, null, false);
        if (receipts) for (const item of queue) {
          if (receipts.has(item.playerId + ":" + item.date)) item.acknowledgedByMe = true;
        }
        return sendJson(res, 200, { ok: true, today: day, queue });
      }
      // The detail must still be in the authorized roster and 30-day window.
      const matches = queue.filter(row => row.playerId === player && row.date === date);
      if (matches.length !== 1) return fail(404);
      const receipts = await readReceipts(rpc, scope, actor, player, date, acknowledge);
      const acknowledgedByMe = receipts?.has(player + ":" + date) === true;
      if (acknowledge) {
        if (!acknowledgedByMe) return fail(403);
        return sendJson(res, 200, { ok: true, playerId: player, date, acknowledgedByMe });
      }
      const row = await single(read, "performance_player_daily_wellness", {
        select: "player_id,date:day,bodyReport:body_report", organization_id: "eq." + scope.organizationId,
        team_id: "eq." + teamId, player_id: "eq." + player, day: "eq." + date, "body_report->>mode": "eq.reported",
      });
      if (row?.player_id !== player || row.date !== date || row.bodyReport?.mode !== "reported") return fail(404);
      return sendJson(res, 200, { ok: true, playerId: player, reports: projectWellnessBodyHistory([row]),
        ...(receipts && { canAcknowledge: true, acknowledgedByMe }) });
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") return fail(413);
      return fail(503);
    }
  };
}

module.exports = { createMedicalWellnessReader, handleMedicalWellnessReader: createMedicalWellnessReader(),
  medicalReaderScope: (actor, teamId) => readerScope(actor, teamId, resolvePlatformActorScope, fetchRows) };
