const { guardApiRequest } = require("./_lib/platform-security.js");
const { getCurrentActor, parseJsonBody, sendJson } = require("./_lib/supabase-admin.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { callPlayerRequestRpc } = require("./_lib/player-account-requests.js");
const { authorizationHeader, playerRoute } = require("../apps/player/server/player-access.cjs");

const route = "/api/player-account-requests";
const reviewRoles = new Set(["admin", "club-admin"]);
const forbidden = { ok: false, reason: "Club admin access is required." };

function createPlayerAccountRequestsHandler({ config, readActor = getCurrentActor, rpc = callPlayerRequestRpc } = {}) {
  return playerRoute(["GET", "PATCH"], async (req, res, target) => {
    const actor = await readActor(authorizationHeader(req));
    if (!guardApiRequest(req, res, { route, actor, requireAuth: true }).ok) return;
    if (!reviewRoles.has(actor.role) || actor.status !== "active" || !isUuid(actor.id)) {
      return sendJson(res, 403, forbidden);
    }

    if (req.method === "GET") {
      const rows = await rpc(target, "get_player_account_requests", { p_actor_id: actor.id });
      if (rows === null) return sendJson(res, 403, forbidden);
      if (!Array.isArray(rows)) throw new Error("Invalid player account requests response.");
      const requests = rows.slice(0, 50).map(({ id, firstName, lastName, email, requestedAt }) =>
        ({ id, firstName, lastName, email, requestedAt }));
      return sendJson(res, 200, { ok: true, requests, hasMore: rows.length > 50 });
    }

    const type = String(req.headers?.["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
    if (type !== "application/json") {
      return sendJson(res, 415, { ok: false, reason: "Send the request as JSON." });
    }
    const body = await parseJsonBody(req, { maxBytes: 2048 });
    if (!body || Object.keys(body).length !== 1 || typeof body.id !== "string" || !isUuid(body.id)) {
      return sendJson(res, 400, { ok: false, reason: "Choose a valid account request." });
    }
    const result = await rpc(target, "mark_player_account_request_reviewed", { p_actor_id: actor.id, p_request_id: body.id });
    if (result === "forbidden") return sendJson(res, 403, forbidden);
    if (result === "not_found") return sendJson(res, 404, { ok: false, reason: "Account request not found." });
    if (result !== "reviewed") throw new Error("Invalid account request review response.");
    return sendJson(res, 200, { ok: true });
  }, { config });
}

module.exports = createPlayerAccountRequestsHandler();
module.exports.createPlayerAccountRequestsHandler = createPlayerAccountRequestsHandler;
