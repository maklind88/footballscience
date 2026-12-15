const { buildSupabaseKeyHeaders, getCurrentActor, normalizePlatformUser, readConfig, sendJson } =
  require("../../../api/_lib/supabase-admin.js");
const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");

const productionRef = "bustidorxevacosqhkcz";
const stagingRef = "pokrksgempkuraueglpu";
const unavailable = "Player services are temporarily unavailable. Try again.";

const playerDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
}).format;

function playerWeek(date = new Date()) {
  const monday = new Date(`${playerDay(date)}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return monday.toISOString().slice(0, 10);
}

function playerConfig(env = process.env, config = readConfig()) {
  const expected = { production: productionRef, preview: stagingRef, development: stagingRef }[env.VERCEL_ENV];
  if (!expected || config.url !== `https://${expected}.supabase.co` || !config.anonKey || !config.serviceRoleKey) return null;
  return config;
}

function playerRoute(methods, handler, { config = playerConfig } = {}) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (!methods.includes(req.method)) {
      res.setHeader("Allow", methods.join(", "));
      return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    }
    try {
      const target = config();
      if (!target) return sendJson(res, 503, { ok: false, reason: unavailable });
      return await handler(req, res, target);
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") {
        return sendJson(res, 413, { ok: false, reason: "This request is too large." });
      }
      return sendJson(res, 503, { ok: false, reason: unavailable });
    }
  };
}

function authorizationHeader(req) {
  return req.headers?.authorization || req.headers?.Authorization || "";
}

async function readBoundPlayer(auth, { readActor = getCurrentActor, rpc = callCheckinRpc } = {}) {
  const actor = await readActor(auth);
  if (!actor) return { status: 401 };
  if (!isUuid(actor.id) || actor.role !== "guest" || actor.status !== "active" || actor.playerOnly !== true) {
    return { status: 403 };
  }
  const binding = await rpc("read_performance_player_portal", {
    p_user_id: actor.id,
    p_week: playerWeek(),
  });
  if (!binding || typeof binding.playerId !== "string" || !binding.playerId) return { status: 403 };
  if (binding.demo === true && binding.playerId !== `performance-qa-${actor.id}`) return { status: 403 };
  return { actor, playerId: binding.playerId, demo: binding.demo === true };
}

async function readPlayerScope(readRows, actorId, playerId) {
  const result = await readRows("performance_player_accounts", {
    select: "organization_id,team_id,player_id",
    user_id: `eq.${actorId}`,
    revoked_at: "is.null",
    demo_until: "is.null",
    limit: "2",
  });
  if (!result.ok) throw new Error("Player account unavailable.");
  const [link] = result.rows;
  if (result.rows.length !== 1 || link.player_id !== playerId ||
      !isUuid(link.organization_id) || !isUuid(link.team_id)) return null;
  return { organization_id: `eq.${link.organization_id}`, team_id: `eq.${link.team_id}` };
}

function rejectPlayer(res, status = 403) {
  return sendJson(res, status, {
    ok: false,
    reason: status === 401 ? "You must be signed in." : "An active Courage player account is required.",
  });
}

async function saveOwnAuthUser(config, auth, body) {
  const response = await fetch(`${config.url}/auth/v1/user`, {
    method: "PUT",
    headers: {
      ...buildSupabaseKeyHeaders(config.anonKey, { contentType: "application/json" }),
      Authorization: auth,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return {
    ok: false,
    status: response.status >= 500 ? 503 : response.status,
    reason: response.status >= 500 ? unavailable : "Your changes could not be saved. Check your details and try again.",
  };
  const user = await response.json();
  if (!user?.id) throw new Error("Missing account.");
  const { firstName, lastName, profileImageUrl } = normalizePlatformUser(user);
  return { ok: true, user: { id: user.id, firstName, lastName, profileImageUrl } };
}

module.exports = { authorizationHeader, playerConfig, playerDay, playerRoute, playerWeek, readPlayerScope, readBoundPlayer, rejectPlayer, saveOwnAuthUser };
