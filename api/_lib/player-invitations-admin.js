const { randomBytes } = require("node:crypto");
const { isUuid } = require("./leaderboard-contract.js");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const { hashInviteCode } = require("./player-account-requests.js");

const forbidden = { ok: false, reason: "Club admin access is required." };

async function managePlayerInvitations(req, res, { actor, target, readRoster, rpc, rosterOptions }) {
  const scope = { p_actor_id: actor.id };
  const invitations = await rpc(target, "manage_player_invitations", scope);
  if (invitations === null) return sendJson(res, 403, forbidden);
  if (!Array.isArray(invitations)) throw new Error("Invalid player invitations.");
  if (req.method === "GET") {
    return sendJson(res, 200, { ok: true, invitations, players: rosterOptions(await readRoster()) });
  }
  const type = String(req.headers?.["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/json") return sendJson(res, 415, { ok: false, reason: "Send the invitation as JSON." });
  const body = await parseJsonBody(req, { maxBytes: 1024 });
  if (req.method === "PATCH" && body && Object.keys(body).length === 1 && isUuid(body.revokeId)) {
    const result = await rpc(target, "manage_player_invitations", { ...scope, p_revoke_id: body.revokeId });
    if (result === null) return sendJson(res, 403, forbidden);
    if (result.status !== "revoked") return sendJson(res, 404, { ok: false, reason: "This invitation is no longer active." });
    return sendJson(res, 200, { ok: true });
  }
  if (req.method !== "POST" || !body || Object.keys(body).length !== 1 || typeof body.playerId !== "string" ||
    !body.playerId.trim() || body.playerId.length > 193) {
    return sendJson(res, 400, { ok: false, reason: "Choose a valid Squad player." });
  }

  const player = rosterOptions(await readRoster()).find(({ id }) => id === body.playerId);
  if (!player) return sendJson(res, 404, { ok: false, reason: "Choose a current Squad player." });
  const [firstName, ...lastParts] = player.name.replace(/[\x00-\x1f\x7f]/g, " ").trim().split(/\s+/);
  const code = randomBytes(10).toString("hex").toUpperCase();
  const result = await rpc(target, "manage_player_invitations", {
    ...scope, p_player_id: player.id, p_first_name: firstName.slice(0, 80),
    p_last_name: (lastParts.join(" ") || "Player").slice(0, 80).trim(), p_code_hash: hashInviteCode(code),
  });
  if (result === null) return sendJson(res, 403, forbidden);
  if (result.status === "open") return sendJson(res, 409, { ok: false, reason: "This player already has an active invitation." });
  if (result.status === "linked") return sendJson(res, 409, { ok: false, reason: "This player already has a connected account." });
  if (result.status !== "created" || !isUuid(result.id)) throw new Error("Invalid player invitation response.");
  return sendJson(res, 201, {
    ok: true, id: result.id, code: code.match(/.{5}/g).join("-"), expiresAt: result.expiresAt,
  });
}

module.exports = { managePlayerInvitations };
