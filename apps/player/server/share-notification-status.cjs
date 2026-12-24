const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerRoute } = require("./player-access.cjs");
const { relayAuth } = require("./session-relay.cjs");

const maxWindow = 60 * 60_000;
const maxPlayers = 32;

const canonicalUuid = (value) => typeof value === "string" && isUuid(value) && value.length === 36 && value === value.toLowerCase();

function validPlayerIds(playerIds) {
  return Array.isArray(playerIds) && playerIds.length > 0 && playerIds.length <= maxPlayers
    && new Set(playerIds).size === playerIds.length && playerIds.every(canonicalUuid);
}

function validRequest(body, now) {
  const { since, playerIds } = body || {};
  const start = typeof since === "string" ? Date.parse(since) : NaN;
  return Number.isFinite(start) && start <= now && now - start <= maxWindow && new Date(start).toISOString() === since
    && Object.keys(body).length === 2 && validPlayerIds(playerIds);
}

async function readNotificationLinks(playerIds, queryRows, { scoped = false } = {}) {
  const fields = "user_id,player_id,linked_at,revoked_at,demo_until";
  const links = await queryRows("performance_player_accounts", new URLSearchParams({
    select: scoped ? fields + ",organization_id,team_id" : fields,
    user_id: `in.(${playerIds.join(",")})`, revoked_at: "is.null", demo_until: "is.null",
    limit: String(maxPlayers),
  }));
  if (!links.ok || !Array.isArray(links.payload)) throw new Error("Player notification recipients unavailable.");
  const requested = new Set(playerIds);
  return links.payload.filter((link) => requested.has(link?.user_id)
    && typeof link.player_id === "string" && link.player_id.length > 0
    && link.revoked_at === null && link.demo_until === null && Number.isFinite(Date.parse(link.linked_at))
    && (!scoped || (canonicalUuid(link.organization_id) && canonicalUuid(link.team_id))));
}

function createShareNotificationStatus({ env, config, now, authorizationMessage, readShares }) {
  const readStatus = playerRoute(["POST"], async (req, res) => {
    const current = now();
    const body = await parseJsonBody(req, { maxBytes: 2048 });
    if (!validRequest(body, Number(current))) {
      return sendJson(res, 400, { ok: false, reason: "Choose a recent UTC timestamp and up to 32 distinct player accounts." });
    }
    return sendJson(res, 200, { ok: true, shares: await readShares(body, current) });
  }, { config });
  return authorizeNotificationStatus(readStatus, env, authorizationMessage);
}

function authorizeNotificationStatus(readStatus, env, authorizationMessage) {
  return (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "POST") return readStatus(req, res);
    const token = String(authorizationHeader(req)).match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (env.VERCEL_ENV !== "production" || !relayAuth(token, env.PLAYER_RPE_REMINDER_SECRET)) {
      return sendJson(res, 401, { ok: false, reason: authorizationMessage });
    }
    return readStatus(req, res);
  };
}

module.exports = { authorizeNotificationStatus, createShareNotificationStatus, readNotificationLinks, validPlayerIds };
