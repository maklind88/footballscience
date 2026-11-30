const { isUuid } = require("./leaderboard-contract.js");
const { appendAuditLog } = require("./audit-log.js");
const { buildSupabaseKeyHeaders, parseJsonBody, sendJson } = require("./supabase-admin.js");

const accountRpc = "manage_player_app_accounts";
const stale = { ok: false, reason: "This account link changed or is unavailable. Refresh before trying again." };
const forbidden = { ok: false, reason: "Club admin access is required." };
const weakPassword = {
  ok: false,
  code: "weak_password",
  reason: "That password did not meet the security requirements. Choose a longer, unique password with upper- and lowercase letters, numbers and symbols.",
};
const playerAuthRoles = new Set(["player-portal", "guest"]);

function validLink({ playerId, userId, linkedAt }) {
  return typeof playerId === "string" && playerId.trim() === playerId && playerId.length > 0 &&
    playerId.length <= 193 && !/[\x00-\x1f\x7f]/.test(playerId) && isUuid(userId) && typeof linkedAt === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(linkedAt) &&
    Number.isFinite(Date.parse(linkedAt));
}

async function setPlayerPassword(target, userId, password, fetchAuth) {
  const url = `${target.url}/auth/v1/admin/users/${userId}`;
  const headers = buildSupabaseKeyHeaders(target.serviceRoleKey, { contentType: "application/json" });
  const read = await fetchAuth(url, { method: "GET", headers, signal: AbortSignal.timeout(8000) });
  if (read.status === 404) return "stale";
  if (!read.ok) throw new Error("Could not verify the player login.");
  const payload = await read.json();
  const user = payload?.user || payload;
  if (user?.id !== userId || !user.email_confirmed_at ||
      !playerAuthRoles.has(user.app_metadata?.role) ||
      (user.app_metadata.status || "active") !== "active") return "stale";

  const write = await fetchAuth(url, {
    method: "PUT", headers, body: JSON.stringify({ password }), signal: AbortSignal.timeout(8000),
  });
  if (write.ok) return "updated";
  if (write.status >= 400 && write.status < 500) {
    const error = await write.json().catch(() => null);
    if (write.headers.get("x-sb-error-code") === "weak_password" ||
        error?.error_code === "weak_password" || error?.code === "weak_password") {
      return "weak-password";
    }
  }
  throw new Error("Could not update the player login.");
}

async function managePlayerAppAccounts(req, res, { actor, target, rpc, readRoster, rosterOptions,
  fetchAuth = fetch, audit = appendAuditLog }) {
  const scope = { p_actor_id: actor.id };
  if (req.method === "GET") {
    const rows = await rpc(target, accountRpc, scope);
    if (rows === null) return sendJson(res, 403, forbidden);
    if (!Array.isArray(rows) || !rows.every((row) => row && validLink(row))) {
      throw new Error("Invalid linked player account response.");
    }
    // A missing roster must not prevent revoking a verified existing link.
    const players = rows.length ? await readRoster().then(rosterOptions).catch(() => []) : [];
    const names = new Map(players.map(({ id, name }) => [id, name]));
    const accounts = rows.map(({ playerId, userId, email, linkedAt, canSetPassword }) => ({
      playerId, userId, linkedAt, name: names.get(playerId) || "Squad player",
      email: typeof email === "string" ? email : "", canSetPassword: canSetPassword === true,
    })).sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email));
    return sendJson(res, 200, { ok: true, accounts });
  }
  if (req.method !== "PATCH") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
  const type = String(req.headers?.["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/json") return sendJson(res, 415, { ok: false, reason: "Send the request as JSON." });
  const body = await parseJsonBody(req, { maxBytes: 2048 });
  if (!body || !validLink(body)) return sendJson(res, 400, { ok: false, reason: "Choose a linked player account." });
  const { action, playerId, userId, linkedAt, password } = body;
  const setPassword = action === "set-password" && Object.keys(body).length === 5;
  const revoke = action === "revoke" && Object.keys(body).length === 4;
  if (!setPassword && !revoke) return sendJson(res, 400, { ok: false, reason: "Choose a valid account action." });
  if (setPassword && (typeof password !== "string" || password.length < 8 ||
      Buffer.byteLength(password, "utf8") > 72 || password.trim() !== password)) {
    return sendJson(res, 400, { ok: false, reason: "Choose a password with at least 8 characters, at most 72 bytes and no spaces at either end." });
  }
  const result = await rpc(target, accountRpc, {
    ...scope, p_action: revoke ? "revoke" : "password-target",
    p_player_id: playerId, p_user_id: userId, p_linked_at: linkedAt,
  });
  if (result === null) return sendJson(res, 403, forbidden);
  if (result?.status === "invalid") return sendJson(res, 400, { ok: false, reason: "Choose a valid account action." });
  if (result?.status === "stale") return sendJson(res, 409, stale);
  if (revoke ? result?.status !== "revoked" : result?.status !== "ready" || result.userId !== userId) {
    throw new Error("Invalid player account operation response.");
  }
  if (setPassword) {
    const update = await setPlayerPassword(target, result.userId, password, fetchAuth);
    if (update === "stale") return sendJson(res, 409, stale);
    if (update === "weak-password") return sendJson(res, 422, weakPassword);
  }
  await audit(actor, {
    action: revoke ? "player_app.access_revoked" : "player_app.password_changed",
    target: { id: userId }, details: { playerId },
    summary: revoke ? "Revoked Player App access" : "Changed a Player App password",
  });
  return sendJson(res, 200, { ok: true });
}

module.exports = { managePlayerAppAccounts };
