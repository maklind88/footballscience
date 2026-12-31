const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { staffContext } = require("./_lib/home-staff-context.js");
const { workspaceAccess } = require("./_lib/home-training-notices.js");
const { BriefError, date, canAssign, deny } = require("./_lib/skunks.js");
const { allowed, trainingPlan, people, list, save } = require("./_lib/skunks-store.js");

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
    const actor = await getCurrentActor(req.headers?.authorization || req.headers?.Authorization, { fresh: true });
    if (!guardApiRequest(req, res, { actor, route: "/api/skunks", moduleId: "video-analysis",
      action: write ? "write" : "read", requireAuth: true }).ok) return;
    // The verified preview owner is a single account, not every admin or video editor.
    if (actor?.canPreviewWorkspaces !== true || actor.appMetadataRole !== "admin" ||
        actor.role !== "admin" || actor.status !== "active" || actor.playerOnly || actor.staffIdentityUnknown) deny();
    const query = new URL(req.url, "https://localhost").searchParams;
    if (query.get("actorId") !== actor.id || !query.get("teamId")) deny();
    let access;
    const ctx = await staffContext(actor, query.get("teamId"), {
      config: () => [], getAccess: async read => (access = await workspaceAccess(read)),
    });
    if (!ctx || !allowed(ctx.actor, access)) deny();
    ctx.privateOnly = true;
    ctx.access = access;
    if (write) {
      const maxBytes = 8192;
      const body = req.body && typeof req.body === "object" ? req.body : await parseJsonBody(req, { maxBytes });
      if (!body || typeof body.type !== "string" || Buffer.byteLength(JSON.stringify(body)) > maxBytes)
        return fail(400, "Invalid assignment.");
      return success({ item: await save(ctx, body) });
    }
    if (query.has("setup")) {
      if (!canAssign(ctx)) deny();
      const requested = query.has("date") ? date(query.get("date")) : null;
      const [staff, plan] = await Promise.all([people(ctx), trainingPlan(ctx, requested)]);
      return success({ staff, ...plan });
    }
    return success({ canAssign: canAssign(ctx), privateOnly: ctx.privateOnly, today: ctx.date, items: await list(ctx) });
  } catch (error) {
    if (error instanceof BriefError) return fail(error.status, error.message);
    return fail(503, "Skunk Room could not confirm the update. Check your connection and try again.");
  }
};
