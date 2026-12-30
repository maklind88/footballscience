const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const {
  getCurrentActor,
  sendCorsHeaders,
  sendJson,
} = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { handleIdpRequest } = require("./_lib/idp-database.js");
const { leadershipWrite } = require("./_lib/idp-leadership.js");
const { hasModulePermission } = require("../src/core/permission-matrix.cjs");

module.exports = async (req, res) => {
  sendCorsHeaders(res);

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }

  const actor = await getCurrentActor(req.headers?.authorization || req.headers?.Authorization);
  if (!actor) {
    return sendJson(res, 401, { ok: false, reason: "You must be signed in." });
  }

  const security = guardApiRequest(req, res, {
    route: "/api/idp",
    // The Performance lead needs IDP visibility, Performance write permission
    // and IDP workspace access. Each handler also checks the team assignment.
    moduleId: leadershipWrite(req, actor) && hasModulePermission(actor, "idp", "read")
      ? "performance-room" : "idp",
    actor,
  });
  if (!security.ok) {
    return;
  }
  if (!await guardStaffWorkspace(req, res, actor, "idp")) return;

  try {
    return await handleIdpRequest(req, res, actor);
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE" || error?.status === 413) {
      return sendJson(res, 413, { ok: false, reason: error.message || "Request body is too large." });
    }
    return sendJson(res, error?.status || 500, {
      ok: false,
      reason: error?.message || "IDP API failed.",
    });
  }
};
