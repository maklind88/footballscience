const { getCurrentActor, sendCorsHeaders, sendJson, parseJsonBody } = require("./_lib/supabase-admin.js");
const { getPresenceEntries, updatePresence } = require("./_lib/presence.js");
const { isAppStateDatabaseEnabled } = require("./_lib/app-state-records-database.js");
const { staffActor, isPresenceOwner, saveSignal, readDirectory, chatEntries } = require("./_lib/staff-presence.js");
const { guardApiRequest, readStaffAuth } = require("./_lib/platform-security.js");

module.exports = async (req, res) => {
  const receivedAt = Date.now();
  sendCorsHeaders(res);
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }
  const fail = status => sendJson(res, status, { ok: false, reason: "Presence unavailable." });
  try {
    const params = new URL(req.url, "https://footballscience.xyz").searchParams;
    const directory = params.has("directory");
    const { actor, authFailureStatus } = await readStaffAuth(req, getCurrentActor, { fresh: true });
    if (!guardApiRequest(req, res, {
      route: "/api/presence", moduleId: "presence", actor, requireAuth: true, authFailureStatus,
      ...(directory && { action: "admin" }),
    }).ok) return;
    if (!staffActor(actor)) return fail(403);
    const database = isAppStateDatabaseEnabled();
    if (directory) {
      if (!isPresenceOwner(actor)) return fail(403);
      if (params.size !== 1 || params.get("directory") !== "1" || req.method !== "GET") return fail(400);
      if (!database) return fail(503);
      return sendJson(res, 200, { ok: true, ownerId: actor.id, ...await readDirectory() });
    }
    if (req.method === "GET") {
      const roster = await chatEntries(actor, database ? null : await getPresenceEntries());
      return sendJson(res, 200, { ok: true, ...roster });
    }
    if (req.method !== "POST") return fail(405);
    const body = await parseJsonBody(req, { maxBytes: 1024 });
    if (!body || !["online", "away", "offline"].includes(body.status)) return fail(400);
    if (database) {
      if (!await saveSignal(actor, body, receivedAt)) return fail(503);
      if (body.tabId) return sendJson(res, 200, { ok: true });
      return sendJson(res, 200, { ok: true, ...await chatEntries(actor) });
    }
    // Storage-only installations retain basic chat dots. Never write the
    // directory details to the legacy shared object or expose its raw entries.
    const result = await updatePresence(actor, { status: body.status });
    if (!result.ok) return fail(503);
    return sendJson(res, 200, { ok: true, ...await chatEntries(actor, result.entries) });
  } catch (error) {
    return fail(error?.code === "BODY_TOO_LARGE" ? 413 : 503);
  }
};
