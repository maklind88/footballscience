const { guardApiRequest } = require("./_lib/platform-security.js");
const { getCurrentActor, parseJsonBody, sendJson } = require("./_lib/supabase-admin.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { callPlayerRequestRpc } = require("./_lib/player-account-requests.js");
const { managePlayerInvitations } = require("./_lib/player-invitations-admin.js");
const { managePlayerAppAccounts } = require("./_lib/player-app-accounts-admin.js");
const { readPerformanceRoster } = require("./_lib/performance-load-sources.js");
const { authorizationHeader, playerRoute } = require("../apps/player/server/player-access.cjs");

const route = "/api/player-account-requests";
const reviewRoles = new Set(["admin", "club-admin"]);
const forbidden = { ok: false, reason: "Club admin access is required." };
const registrationStates = new Set(["awaiting-account", "verify-email", "ready", "unavailable"]);
const notFound = { ok: false, reason: "Account request not found." };

function rosterOptions(rows) {
  return rows.filter(({ id, name }) => typeof id === "string" && typeof name === "string" &&
    name.trim() && !id.startsWith("performance-qa-")).map(({ id, name, number, shirtNumber }) => {
    const shirt = String(shirtNumber ?? number ?? "").trim();
    return { id, name: name.trim().slice(0, 160), ...(/^\d{1,3}$/.test(shirt) && { number: shirt }) };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function createPlayerAccountRequestsHandler({ config, readActor = getCurrentActor, rpc = callPlayerRequestRpc,
  readRoster = readPerformanceRoster, fetchAuth, audit } = {}) {
  return playerRoute(["GET", "PATCH", "POST"], async (req, res, target) => {
    const actor = await readActor(authorizationHeader(req));
    if (!guardApiRequest(req, res, { route, actor, requireAuth: true }).ok) return;
    if (!reviewRoles.has(actor.role) || actor.status !== "active" || !isUuid(actor.id)) {
      return sendJson(res, 403, forbidden);
    }

    const params = new URL(req.url || route, "http://localhost").searchParams;
    if (params.get("view") === "invitations" && params.size === 1) {
      return managePlayerInvitations(req, res, { actor, target, readRoster, rpc, rosterOptions });
    }
    if (params.get("view") === "accounts" && params.size === 1) {
      return managePlayerAppAccounts(req, res, { actor, target, readRoster, rpc, rosterOptions, fetchAuth, audit });
    }
    if (req.method === "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });

    if (req.method === "GET") {
      const rows = await rpc(target, "get_player_account_requests", { p_actor_id: actor.id });
      if (rows === null) return sendJson(res, 403, forbidden);
      if (!Array.isArray(rows)) throw new Error("Invalid player account requests response.");
      const requests = rows.slice(0, 50).map(({ id, firstName, lastName, email, requestedAt, registration }) =>
        ({ id, firstName, lastName, email, requestedAt,
          ...(registrationStates.has(registration) && { registration }) }));
      const response = { ok: true, requests, hasMore: rows.length > 50 };
      if (requests.some(({ registration }) => registration === "ready")) {
        try {
          response.players = rosterOptions(await readRoster());
        } catch {
          response.rosterUnavailable = true;
        }
      }
      return sendJson(res, 200, response);
    }

    const type = String(req.headers?.["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
    if (type !== "application/json") {
      return sendJson(res, 415, { ok: false, reason: "Send the request as JSON." });
    }
    const body = await parseJsonBody(req, { maxBytes: 2048 });
    if (!body || typeof body.id !== "string" || !isUuid(body.id)) {
      return sendJson(res, 400, { ok: false, reason: "Choose a valid account request." });
    }
    const fields = { p_actor_id: actor.id, p_request_id: body.id };
    if (Object.keys(body).length === 1) {
      const result = await rpc(target, "mark_player_account_request_reviewed", fields);
      if (result === "forbidden") return sendJson(res, 403, forbidden);
      if (result === "not_found") return sendJson(res, 404, notFound);
      if (result !== "reviewed") throw new Error("Invalid account request review response.");
      return sendJson(res, 200, { ok: true });
    }
    if (Object.keys(body).length !== 2 || typeof body.playerId !== "string" ||
        !body.playerId.trim() || body.playerId.length > 193) {
      return sendJson(res, 400, { ok: false, reason: "Choose a valid Squad player." });
    }

    // Confirm this admin's exact tenant scope before reading the trusted Squad source.
    const scoped = await rpc(target, "get_player_account_requests", { p_actor_id: actor.id });
    if (scoped === null) return sendJson(res, 403, forbidden);
    if (!Array.isArray(scoped)) throw new Error("Invalid account request review scope.");
    if (!rosterOptions(await readRoster()).some(({ id }) => id === body.playerId)) {
      return sendJson(res, 404, { ok: false, reason: "Choose a current Squad player." });
    }
    const result = await rpc(target, "approve_player_account_request", { ...fields, p_player_id: body.playerId });
    if (result === "forbidden") return sendJson(res, 403, forbidden);
    if (result === "not_found") return sendJson(res, 404, notFound);
    if (result === "not_ready") return sendJson(res, 409, { ok: false, reason: "The player needs to verify their email first." });
    if (result === "conflict") return sendJson(res, 409, { ok: false, reason: "That request, account or player already has a different link." });
    if (result !== "linked") throw new Error("Invalid player approval response.");
    return sendJson(res, 200, { ok: true });
  }, { config });
}

module.exports = createPlayerAccountRequestsHandler();
module.exports.createPlayerAccountRequestsHandler = createPlayerAccountRequestsHandler;
