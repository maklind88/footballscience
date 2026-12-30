const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const { getCurrentActor, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest, enforceApiPermission } = require("./_lib/platform-security.js");
const { resolvePlatformActorScope } = require("./_lib/platform-identity.js");
const { currentStaffTeam } = require("./_lib/schedule-agenda-staff.js");
const { readApprovedAgenda } = require("./_lib/schedule-agenda-snapshot.js");
const { agendaConfig, readAgenda } = require("./_lib/schedule-agenda.js");

const route = "/api/schedule-agenda";
const access = { route, moduleId: "schedule", action: "read" };

function readDate(url) {
  const query = new URL(url, "https://localhost").searchParams;
  const date = query.get("date");
  if (query.size !== 1 || !/^20\d\d-\d\d-\d\d$/.test(date)) return null;
  const instant = new Date(date + "T00:00:00Z");
  return Number.isFinite(instant.valueOf()) && instant.toISOString().startsWith(date) ? date : null;
}

function createScheduleAgendaHandler({
  readActor = getCurrentActor, readScope = resolvePlatformActorScope, config = agendaConfig, list = readAgenda,
  readApproved = readApprovedAgenda, readAccess,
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
      const context = currentStaffTeam(actor, platform, sources);
      if (!context) return fail(403, "Active team staff membership required.");
      const { team, role } = context;
      if (!enforceApiPermission(req, res, { ...access, actor: { id: actor.id, role } }).ok) return;
      if (!await guardStaffWorkspace(req, res, actor, "schedule", { readAccess })) return;
      const source = sources.find(s => s.organizationId === team.organizationId && s.teamId === team.id);
      if (!source) return disabled();
      // Older clients cannot label an out-of-date programme.
      const delayedDisplay = req.headers?.["x-agenda-display"] === "delayed-v1";
      const result = source.type === "approved"
        ? await readApproved(source, date, { delayedDisplay }) : { entries: await list(source, date) };
      return sendJson(res, 200, { ok: true, enabled: true, date, ...result,
        teamName: team.name, timeZone: source.timeZone });
    } catch {
      return fail(503, "Team agenda unavailable.");
    }
  };
}

module.exports = createScheduleAgendaHandler();
module.exports.createScheduleAgendaHandler = createScheduleAgendaHandler;
