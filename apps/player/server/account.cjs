const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer, saveOwnAuthUser } = require("./player-access.cjs");

function profilePatch(body) {
  if (body?.action === "password") {
    const password = typeof body.password === "string" ? body.password.trim() : "";
    return password.length >= 8 && password.length <= 128 ? { password } : null;
  }
  if (body?.action !== "name") return null;
  const firstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
  const lastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
  return firstName && lastName && firstName.length <= 80 && lastName.length <= 80
    ? { data: { firstName, lastName } } : null;
}

function createAccountHandler({ config, bind = readBoundPlayer, save = saveOwnAuthUser } = {}) {
  return playerRoute(["PATCH"], async (req, res, target) => {
    const auth = authorizationHeader(req);
    const { actor, demo, status } = await bind(auth);
    if (!actor || demo) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, { route: "/api/admin-users", actor, enforcePermission: false }).ok) return;
    const patch = profilePatch(await parseJsonBody(req, { maxBytes: 4096 }));
    if (!patch) return sendJson(res, 400, { ok: false, reason: "Check your name or password and try again." });
    const result = await save(target, auth, patch);
    if (!result.ok) return sendJson(res, result.status, { ok: false, reason: result.reason });
    return sendJson(res, 200, { ok: true, user: result.user });
  }, { config });
}

module.exports = createAccountHandler();
module.exports.createAccountHandler = createAccountHandler;
