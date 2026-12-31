const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { staffContext } = require("./_lib/home-staff-context.js");
const { workspaceAccess } = require("./_lib/home-training-notices.js");
const { BriefError, date, canAssign, deny } = require("./_lib/skunks.js");
const { allowed, exercises, people, list, save } = require("./_lib/skunks-store.js");

module.exports = async (req, res) => {
  sendCorsHeaders(res);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Authorization");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
  const success = payload => sendJson(res, 200, { ok: true, ...payload });
  if (!["GET", "POST"].includes(req.method)) return fail(405, "Method not allowed.");
  try {
    const write = req.method === "POST";
    const actor = await getCurrentActor(req.headers?.authorization || req.headers?.Authorization);
    if (!guardApiRequest(req, res, { actor, route: "/api/skunks", moduleId: "video-analysis",
      action: write ? "write" : "read", requireAuth: true }).ok) return;
    const query = new URL(req.url, "https://localhost").searchParams;
    if (query.get("actorId") !== actor.id || !query.get("teamId")) deny();
    let access;
    const ctx = await staffContext(actor, query.get("teamId"), {
      config: () => [], getAccess: async read => (access = await workspaceAccess(read)),
    });
    if (!ctx || !allowed(ctx.actor, access)) deny();
    ctx.access = access;
    if (write) {
      const maxBytes = 8192;
      const body = req.body && typeof req.body === "object" ? req.body : await parseJsonBody(req, { maxBytes });
      if (!body || typeof body.type !== "string" || Buffer.byteLength(JSON.stringify(body)) > maxBytes)
        return fail(400, "Ogiltigt uppdrag.");
      return success({ item: await save(ctx, body) });
    }
    if (query.has("setup")) {
      if (!canAssign(ctx)) deny();
      const [staff, blocks] = await Promise.all([people(ctx), exercises(ctx, date(query.get("date")))]);
      return success({ staff, blocks });
    }
    return success({ canAssign: canAssign(ctx), today: ctx.date, items: await list(ctx) });
  } catch (error) {
    if (error instanceof BriefError) return fail(error.status, error.message);
    return fail(503, "Skunks kunde inte bekräfta uppgifterna. Kontrollera anslutningen och försök igen.");
  }
};
