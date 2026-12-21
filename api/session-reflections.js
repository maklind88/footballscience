const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { staffContext } = require("./_lib/home-staff-context.js");
const { reflect } = require("./_lib/session-reflections.js");

module.exports = async (req, res) => {
  sendCorsHeaders(res);
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const fail = (code, reason) => sendJson(res, code, { ok: false, reason });
  if (!["GET", "POST"].includes(req.method)) return fail(405, "Method not allowed.");
  try {
    const write = req.method === "POST";
    const actor = await getCurrentActor(req.headers?.authorization || req.headers?.Authorization);
    if (!guardApiRequest(req, res, { actor, route: "/api/session-reflections", moduleId: "session-planner",
      action: write ? "write" : "read", requireAuth: true }).ok) return;
    const query = new URL(req.url, "https://localhost").searchParams;
    if (query.size !== (query.has("date") ? 2 : 1) || !query.get("teamId") || (write && !query.get("date")))
      return fail(400, "Choose a team and day.");
    const ctx = await staffContext(actor, query.get("teamId"));
    if (!ctx) return fail(403, "Active staff membership required.");
    const body = write ? await parseJsonBody(req, { maxBytes: 24000 }) : undefined;
    if (write && !body) return fail(400, "Invalid reflection.");
    const result = await reflect(ctx, query.get("date"), body);
    return sendJson(res, result.status, result.payload);
  } catch (error) {
    if (error.code === "BODY_TOO_LARGE") return fail(413, "Reflection too large.");
    return fail(503, "Training reflections unavailable.");
  }
};
