const { buildSupabaseKeyHeaders, parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

function createSessionHandler({ config, fetchAuth = fetch, bind = readBoundPlayer } = {}) {
  return playerRoute(["POST"], async (req, res, target) => {
    if (!guardApiRequest(req, res, { route: "/api/client-config", moduleId: "auth" }).ok) return;
    const body = await parseJsonBody(req, { maxBytes: 4096 });
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password.trim() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 180 || !password || password.length > 256) {
      return sendJson(res, 400, { ok: false, reason: "Enter your email and password." });
    }
    const response = await fetchAuth(`${target.url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: buildSupabaseKeyHeaders(target.anonKey, { contentType: "application/json" }),
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 429) return sendJson(res, 429, { ok: false, reason: "Too many sign-in attempts. Try again shortly." });
    if (response.status >= 500) throw new Error("Auth unavailable.");
    if (!response.ok) return sendJson(res, 401, { ok: false, reason: "Invalid login credentials." });
    const session = await response.json();
    if (typeof session?.access_token !== "string" || !session.access_token) throw new Error("Invalid Auth response.");
    const { actor } = await bind(`Bearer ${session.access_token}`);
    if (!actor || actor.id !== session.user?.id) {
      if (session.user?.app_metadata?.role === "player-portal") {
        return sendJson(res, 403, { ok: false, reason: "Your club needs to approve your player access before you can sign in." });
      }
      return rejectPlayer(res);
    }
    return sendJson(res, 200, { ok: true, session: { access_token: session.access_token } });
  }, { config });
}

module.exports = createSessionHandler();
module.exports.createSessionHandler = createSessionHandler;
