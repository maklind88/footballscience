const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const {
  getCurrentActor,
  sendCorsHeaders,
  sendJson,
} = require("./_lib/supabase-admin.js");
const { handleMedicalWellnessPolicy, handleMedicalWellnessInbox } = require("./_lib/medical-wellness-policy.cjs");
const { handleMedicalWellnessReader } = require("./_lib/medical-wellness-reader.cjs");
const { handleMedicalDatabaseRequest } = require("./_lib/medical-database.js");
const { guardApiRequest } = require("./_lib/platform-security.js");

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
    route: "/api/medical",
    moduleId: "medical-team",
    actor,
  });
  if (!security.ok) {
    return;
  }
  if (!await guardStaffWorkspace(req, res, actor, "medical-team")) return;

  try {
    const params = new URL(req.url || "/api/medical", "https://footballscience.xyz").searchParams;
    if (params.get("view") === "wellness-body-checkins") {
      return await require("./_lib/medical-checkins.cjs").handleCheckins(req, res, actor, params);
    }
    if (params.get("view") === "rehab-schedule") return await require("./_lib/medical-rehab.cjs").staff(req, res, actor, params);
    if (["wellness-body-reader", "wellness-body-receipt"].includes(params.get("view"))) {
      return await handleMedicalWellnessReader(req, res, actor, params);
    }
    if (params.get("view") === "wellness-body-inbox") return await handleMedicalWellnessInbox(req, res, actor, params);
    if (params.get("view") === "wellness-body-policy") return await handleMedicalWellnessPolicy(req, res, actor, params);
    return await handleMedicalDatabaseRequest(req, res, actor);
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE" || error?.status === 413) {
      return sendJson(res, 413, { ok: false, reason: error.message || "Request body is too large." });
    }
    return sendJson(res, error?.status || 500, {
      ok: false,
      reason: error?.message || "Medical database API failed.",
    });
  }
};
