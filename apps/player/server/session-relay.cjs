const { timingSafeEqual } = require("node:crypto");
const { buildSupabaseKeyHeaders, parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { playerRoute } = require("./player-access.cjs");

const secretPattern = /^[a-f0-9]{64}$/;
const bearer = /^[A-Za-z0-9._~-]+$/;
const denied = { ok: false, reason: "Player session relay is unavailable." };

function relayAuth(received, expected) {
  return typeof received === "string" && secretPattern.test(received) && secretPattern.test(expected || "")
    && timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

function authRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const size = Object.keys(body).length;
  if (body.action === "password" && size === 3 && typeof body.email === "string"
    && body.email.length <= 180 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)
    && typeof body.password === "string" && body.password.length > 0 && body.password.length <= 256) {
    return { path: "token?grant_type=password", payload: { email: body.email, password: body.password } };
  }
  if (body.action === "refresh_token" && size === 2 && typeof body.refresh_token === "string"
    && body.refresh_token.length <= 512 && bearer.test(body.refresh_token)) {
    return { path: "token?grant_type=refresh_token", payload: { refresh_token: body.refresh_token } };
  }
  if (body.action === "logout" && size === 2 && typeof body.access_token === "string"
    && body.access_token.length <= 3500 && bearer.test(body.access_token)) {
    return { path: "logout?scope=local", access: body.access_token };
  }
  return null;
}

function createSessionRelayHandler({ config, fetchAuth = fetch,
  secret = () => process.env.PLAYER_SESSION_RELAY_SECRET } = {}) {
  return playerRoute(["POST"], async (req, res, target) => {
    if (!relayAuth(req.headers?.["x-football-science-session-relay"], secret())) return sendJson(res, 403, denied);
    res.setHeader("X-Football-Science-Session-Relay", "1");
    const action = authRequest(await parseJsonBody(req, { maxBytes: 4096 }));
    if (!action) return sendJson(res, 400, denied);
    const response = await fetchAuth(`${target.url}/auth/v1/${action.path}`, {
      method: "POST",
      headers: {
        ...buildSupabaseKeyHeaders(target.anonKey, action.payload ? { contentType: "application/json" } : {}),
        ...(action.access && { Authorization: `Bearer ${action.access}` }),
      },
      body: action.payload ? JSON.stringify(action.payload) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return sendJson(res, response.status >= 500 ? 503 : response.status, denied);
    if (action.access) return sendJson(res, 200, { ok: true });
    const { access_token, refresh_token, expires_in, user } = await response.json();
    if (!access_token || !refresh_token || !user?.id) throw new Error("Incomplete player session.");
    const { role, status } = user.app_metadata || {};
    return sendJson(res, 200, { access_token, refresh_token, expires_in, user: { id: user.id, app_metadata: { role, status } } });
  }, { config });
}

module.exports = createSessionRelayHandler();
module.exports.createSessionRelayHandler = createSessionRelayHandler;
module.exports.relayAuth = relayAuth;
