const { getCurrentActor, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest, enforceApiPermission } = require("./_lib/platform-security.js");
const { resolvePlatformActorScope } = require("./_lib/platform-identity.js");
const { hasModulePermission, normalizeRole } = require("../src/core/permission-matrix.cjs");
const { agendaConfig, readAgenda } = require("./_lib/schedule-agenda.js");

const route = "/api/schedule-agenda";
const access = { route, moduleId: "schedule", action: "read" };

function currentStaffTeam(actor, platform) {
  const { profile } = platform.actor || {};
  const teamId = profile?.primaryTeamId;
  const organizationId = profile?.primaryOrganizationId;
  const { teams, organizations, clubs, memberships } = platform.scope || {};
  if (!actor.id || actor.playerOnly || normalizeRole(actor.role) === "guest"
    || platform.actor?.id !== actor.id || platform.actor.status !== "active"
    || profile?.userId !== actor.id || profile.status !== "active"
    || !teamId || !organizationId) return null;
  const team = teams?.find(t => t.id === teamId && t.organizationId === organizationId && t.status === "active");
  if (!team || !organizations?.some(o => o.id === organizationId && o.status === "active")) return null;
  if (team.clubId && !clubs?.some(c => c.id === team.clubId && c.organizationId === organizationId && c.status === "active")) return null;
  const membership = memberships?.find(m => m.relationship === "staff" && m.status === "active" && m.scope === "team"
    && m.teamId === teamId && m.organizationId === organizationId && (!m.clubId || m.clubId === team.clubId)
    && normalizeRole(m.role) !== "guest" && hasModulePermission(m, "schedule", "read"));
  return membership ? { team, role: membership.role } : null;
}

function readDate(url) {
  const query = new URL(url, "https://localhost").searchParams;
  const date = query.get("date");
  if (query.size !== 1 || !/^20\d\d-\d\d-\d\d$/.test(date)) return null;
  const instant = new Date(date + "T00:00:00Z");
  return Number.isFinite(instant.valueOf()) && instant.toISOString().startsWith(date) ? date : null;
}

function createScheduleAgendaHandler({
  readActor = getCurrentActor, readScope = resolvePlatformActorScope, config = agendaConfig, list = readAgenda,
} = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      return res.end();
    }
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    if (req.method !== "GET") return fail(405, "Method not allowed.");
    try {
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization);
      if (!guardApiRequest(req, res, { ...access, actor, requireAuth: true }).ok) return;
      const date = readDate(req.url);
      if (!date) return fail(400, "A single calendar date is required.");
      const sources = config();
      const disabled = () => sendJson(res, 200, { ok: true, enabled: false });
      if (!sources.length) return disabled();

      const platform = await readScope(actor);
      if (!platform.ok) return fail(platform.status || 503, "Cannot verify team access.");
      const context = currentStaffTeam(actor, platform);
      if (!context) return fail(403, "Active team staff membership required.");
      const { team, role } = context;
      if (!enforceApiPermission(req, res, { ...access, actor: { id: actor.id, role } }).ok) return;
      const source = sources.find(s => s.organizationId === team.organizationId && s.teamId === team.id);
      if (!source) return disabled();
      const entries = await list(source, date);
      return sendJson(res, 200, { ok: true, enabled: true, date, entries,
        teamName: team.name, timeZone: source.timeZone });
    } catch {
      return fail(503, "Team agenda unavailable.");
    }
  };
}

module.exports = createScheduleAgendaHandler();
module.exports.createScheduleAgendaHandler = createScheduleAgendaHandler;
