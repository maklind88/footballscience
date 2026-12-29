const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const {
  getCurrentActor,
  sendCorsHeaders,
  sendJson,
} = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { handleVideoAnalysisRequest } = require("./_lib/video-analysis-database.js");
const { videoActor } = require("./_lib/video-analysis-staff-library.js");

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
    route: "/api/video-analysis",
    moduleId: "video-analysis",
    actor,
  });
  if (!security.ok) {
    return;
  }
  if (!await guardStaffWorkspace(req, res, actor, "analysis-room")) return;

  try {
    const staff = videoActor(actor);
    if (!staff) return sendJson(res, 403, { ok: false, reason: "Check your FS Player team assignment." });
    return await handleVideoAnalysisRequest(req, res, staff);
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE" || error?.status === 413) {
      return sendJson(res, 413, { ok: false, reason: error.message || "Request body is too large." });
    }
    return sendJson(res, error?.status || 500, {
      ok: false,
      reason: error?.message || "Video Analysis API failed.",
    });
  }
};
