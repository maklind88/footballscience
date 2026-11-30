const { getCurrentActor, parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { authorizationHeader, playerRoute, saveOwnAuthUser } = require("./player-access.cjs");

function createAccountSetupHandler({ config, readActor = getCurrentActor, saveUser = saveOwnAuthUser } = {}) {
  return playerRoute(["PATCH"], async (req, res, target) => {
    const auth = authorizationHeader(req);
    const actor = await readActor(auth);
    if (!actor || !isUuid(actor.id) || actor.playerRegistration !== true ||
        actor.playerOnly !== true || actor.role !== "guest" || actor.status !== "active") {
      return sendJson(res, 403, { ok: false, reason: "Open a valid Player Portal setup link." });
    }
    const body = await parseJsonBody(req, { maxBytes: 2048 });
    const password = typeof body?.password === "string" ? body.password : "";
    if (!body || Object.keys(body).length !== 1 || password.length < 8 ||
        password.length > 72 || Buffer.byteLength(password, "utf8") > 72 || password.trim() !== password) {
      return sendJson(res, 400, { ok: false, reason: "Choose a password with 8–72 characters and no spaces at either end." });
    }

    const result = await saveUser(target, auth, { password });
    if (!result.ok) return sendJson(res, result.status, { ok: false, reason: result.reason });
    if (result.user?.id !== actor.id) throw new Error("Unexpected player setup identity.");
    return sendJson(res, 200, { ok: true });
  }, { config });
}

module.exports = createAccountSetupHandler();
module.exports.createAccountSetupHandler = createAccountSetupHandler;
