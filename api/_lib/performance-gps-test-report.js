const { enforceApiPermission } = require("./platform-security.js");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");

const route = "/api/performance-load-plan";
const publisherRoles = new Set(["admin", "club-admin", "team-admin", "performance"]);
const unavailable = "The GPS test report is temporarily unavailable.";
const forbidden = "Publishing GPS test reports requires Performance or admin access.";
const invalid = "Choose a valid date and enter distance, high-speed running and top speed.";
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

function projectGpsTestReport(value, now = new Date()) {
  const { date, distance, hsr, maxSpeed } = value ?? {};
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date < "1900-01-01" || date > today.format(now)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  if (![distance, hsr, maxSpeed].every(Number.isFinite) ||
      distance < 0 || distance > 1_000_000 || hsr < 0 || hsr > distance ||
      maxSpeed < 0 || maxSpeed > 100) return null;
  return { date, distance, hsr, maxSpeed };
}

async function handleGpsTestReport(req, res, { actor, params, readScope, resolveTeam, rpc }) {
  const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
  const write = req.method === "POST";
  if (!write && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return fail(405, "Method not allowed.");
  }
  if (params.size !== 1) return fail(400, "Invalid report request.");
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? fail(503, unavailable) : fail(403, forbidden);
    const scope = await resolveTeam(platform, "write");
    if (!scope?.canEdit || !publisherRoles.has(scope.actor.role)) return fail(403, forbidden);
    if (!enforceApiPermission(req, res, { route, actor: scope.actor, requireAuth: true }).ok) return;

    const fields = {
      p_actor_id: scope.actor.id,
      p_organization_id: scope.organizationId,
      p_team_id: scope.teamId,
    };
    if (write) {
      const body = await parseJsonBody(req, { maxBytes: 1024 });
      const report = projectGpsTestReport(body);
      if (!report || Object.keys(body).length !== 4) return fail(400, invalid);
      Object.assign(fields, {
        p_date: report.date, p_distance: report.distance, p_hsr: report.hsr, p_max_speed: report.maxSpeed,
      });
    }
    const result = await rpc("access_performance_gps_test_report", fields);
    if (result === null) return fail(403, forbidden);
    if (typeof result?.eligible !== "boolean") return fail(503, unavailable);
    if (write && !result.eligible) return fail(409, "There is no active test player linked to this team.");
    const report = projectGpsTestReport(result.report);
    if (result.report !== null && !report) return fail(503, unavailable);
    return sendJson(res, 200, { ok: true, eligible: result.eligible, report });
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") return fail(413, "The GPS test report is too large.");
    if (error?.code === "42501") return fail(403, forbidden);
    if (error?.code === "22023" || error instanceof SyntaxError) return fail(400, invalid);
    return fail(503, unavailable);
  }
}

module.exports = { handleGpsTestReport, projectGpsTestReport };
