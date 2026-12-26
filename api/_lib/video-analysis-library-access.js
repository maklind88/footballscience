const { appendAuditLog } = require("./audit-log.js");
const { parseJsonBody, sendJson, updateFsPlayerLibrary } = require("./supabase-admin.js");
const { actorScope, normalizeUuid } = require("./video-analysis-database-core.js");
const { verifiedStaffTeam } = require("./video-analysis-bench.js");
const { libraryCandidates } = require("./video-analysis-playlist-staff.js");
const { firstTeam, isNccStaff, staffLibraryChange } = require("./video-analysis-staff-library.js");

function member({ user, name }) {
  return { id: user.id, name, role: user.role, hasAccess: user.fsPlayerLibrary === "ncc-first" };
}

async function handleLibraryAccess(req, res, actor) {
  res.setHeader("Cache-Control", "private, no-store");
  const fail = (code, reason) => sendJson(res, code, { ok: false, reason });
  const denied = () => fail(403, "Library administrator access required.");
  if (!actor) return fail(401, "Sign in to manage library access.");
  if (!["GET", "PATCH"].includes(req.method)) return fail(405, "Method not allowed.");
  const scope = actorScope(actor);
  if (actor.role !== "admin" || actor.appMetadataRole !== "admin" || actor.playerOnly ||
      actor.status !== "active" || actor.clubId !== firstTeam.organizationId || actor.teamId !== firstTeam.teamId) return denied();

  const input = req.method === "PATCH" ? await parseJsonBody(req, { maxBytes: 1024 }) : null;
  if (req.method === "PATCH" && (!normalizeUuid(input?.id) || input.id === actor.id ||
      input.actorId !== actor.id || typeof input.grant !== "boolean" ||
      Object.keys(input).some(key => !["id", "grant", "actorId"].includes(key)))) {
    return fail(400, "Check the selected staff member and reload library access.");
  }
  try {
    const team = await verifiedStaffTeam(actor, scope, true);
    if (!team) return denied();
    const staff = await libraryCandidates(team, scope, input ? [input.id] : undefined);
    if (!input) return sendJson(res, 200, { ok: true, staff: staff.map(member), actorId: actor.id });
    const candidate = staff.find(({ user }) => user.id === input.id);
    if (!candidate) return fail(403, "This staff member is not eligible for this library.");
    const before = member(candidate);
    if (before.hasAccess === input.grant) return sendJson(res, 200, { ok: true, member: before });

    const choice = input.grant ? "ncc-first" : "default";
    const change = await staffLibraryChange(actor, candidate.user, { fsPlayerLibrary: choice });
    if (!change.ok || change.assignment !== choice) return denied();
    const updated = await updateFsPlayerLibrary(input.id, change.assignment);
    if (!updated || !isNccStaff(updated) || updated.role !== before.role || updated.status !== "active") {
      return fail(409, "Access could not be confirmed. Refresh the staff list.");
    }
    await appendAuditLog(actor, {
      action: "user.updated", target: updated,
      summary: input.grant ? "Granted FS Player library access" : "Removed FS Player library access",
      details: { changedFields: ["fsPlayerLibrary"], before: { fsPlayerLibrary: candidate.user.fsPlayerLibrary || "default" },
        after: { fsPlayerLibrary: choice } },
    });
    return sendJson(res, 200, { ok: true, member: member({ ...candidate, user: updated }) });
  } catch {
    return fail(503, "Library access could not be verified. Refresh the staff list.");
  }
}

module.exports = { handleLibraryAccess };
