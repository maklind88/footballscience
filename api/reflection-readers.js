const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { staffContext } = require("./_lib/home-staff-context.js");
const { isOwner, manageReaders } = require("./_lib/reflection-readers.js");

const route = "/api/reflection-readers";
const maxBytes = 24000;

function createHandler({ readActor = getCurrentActor, context = staffContext, write } = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Authorization");
    if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    if (!["GET", "POST"].includes(req.method)) return fail(405, "Method not allowed.");
    try {
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization);
      if (!guardApiRequest(req, res, { actor, route, moduleId: "admin-users", action: "admin", requireAuth: true }).ok) return;
      if (!isOwner(actor)) return fail(403, "Team owner required.");
      const query = new URL(req.url, "https://localhost").searchParams;
      if (query.size !== 1 || !query.get("teamId")) return fail(400, "Choose one team.");
      const ctx = await context(actor, query.get("teamId"));
      if (!ctx || ctx.actor?.id !== actor.id) return fail(403, "Active staff membership required.");
      let body;
      if (req.method === "POST") {
        if (req.headers?.["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json")
          return fail(415, "Send the request as JSON.");
        body = req.body && typeof req.body === "object" ? req.body : await parseJsonBody(req, { maxBytes });
        if (!body) return fail(400, "Check your selection.");
        if (Buffer.byteLength(JSON.stringify(body)) > maxBytes) return fail(413, "Selection too large.");
      }
      const result = await manageReaders(ctx, body, write);
      return sendJson(res, result.status, result.payload);
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") return fail(413, "Selection too large.");
      return fail(503, "Reader settings unavailable.");
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
