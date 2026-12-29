const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { staffContext } = require("./_lib/home-staff-context.js");
const { reflect } = require("./_lib/session-reflections.js");
const { readCoaches } = require("./_lib/coach-reflection-view.js");
const { sendCoachReminder } = require("./_lib/coach-response-overview.js");

module.exports = async (req, res) => {
  sendCorsHeaders(res);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Authorization");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const fail = (code, reason) => sendJson(res, code, { ok: false, reason });
  if (!["GET", "POST"].includes(req.method)) return fail(405, "Method not allowed.");
  try {
    const write = req.method === "POST";
    const actor = await getCurrentActor(req.headers?.authorization || req.headers?.Authorization);
    if (!guardApiRequest(req, res, { actor, route: "/api/session-reflections", moduleId: "session-planner",
      action: write ? "write" : "read", requireAuth: true }).ok) return;
    const query = new URL(req.url, "https://localhost").searchParams;
    const coaches = query.get("view") === "coaches";
    const range = !write && coaches && (query.has("from") || query.has("to"))
      ? { from: query.get("from"), to: query.get("to") } : null;
    if (query.size !== 1 + Number(query.has("date")) + Number(coaches) + (range ? 2 : 0) || !query.get("teamId")
      || ((write || query.has("date")) && !query.get("date")))
      return fail(400, "Choose a team and day.");
    const ctx = await staffContext(actor, query.get("teamId"));
    if (!ctx) return fail(403, "Active staff membership required.");
    if (!ctx.canView("session-planner") || (write && !ctx.canEdit("session-planner"))) return fail(403, "Sessions access required.");
    if (coaches && !write) {
      const result = await readCoaches(ctx, query.get("date"), { range });
      return sendJson(res, result.status, result.payload);
    }
    let body;
    if (write) {
      const maxBytes = 24000;
      body = req.body && typeof req.body === "object" ? req.body : await parseJsonBody(req, { maxBytes });
      if (!body) return fail(400, "Invalid reflection.");
      if (Buffer.byteLength(JSON.stringify(body)) > maxBytes) return fail(413, "Reflection too large.");
    }
    const result = coaches ? await sendCoachReminder(ctx, query.get("date"), body)
      : await reflect(ctx, query.get("date"), body);
    return sendJson(res, result.status, result.payload);
  } catch (error) {
    if (error.code === "BODY_TOO_LARGE") return fail(413, "Reflection too large.");
    return fail(503, "Training reflections unavailable.");
  }
};
