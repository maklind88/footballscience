const { randomBytes } = require("node:crypto");
const { buildSupabaseKeyHeaders, parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { callPlayerRequestRpc } = require("../../../api/_lib/player-account-requests.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { requestFields } = require("./account-request.cjs");
const { playerRoute } = require("./player-access.cjs");

const accepted = { ok: true };
const unavailable = { ok: false, reason: "Could not send your setup link. Try again shortly." };
const liveSupabaseUrl = "https://bustidorxevacosqhkcz.supabase.co";
const liveSetupUrl = "https://player.footballscience.xyz/?setup=1";

async function createPendingUser(config, fields, id, fetchAuth, { invitation = false, password } = {}) {
  const response = await fetchAuth(`${config.url}/auth/v1/admin/users`, {
    method: "POST",
    headers: buildSupabaseKeyHeaders(config.serviceRoleKey, { contentType: "application/json" }),
    body: JSON.stringify({
      email: fields.p_email,
      password: password ?? `Aa1!${randomBytes(32).toString("base64url")}`,
      email_confirm: false,
      app_metadata: {
        role: "player-portal", status: "active", player_request_id: id,
        ...(invitation && { player_invitation: true }),
      },
      user_metadata: {
        username: `player-${id}`,
        firstName: fields.p_first_name, lastName: fields.p_last_name, title: "Player",
      },
    }),
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (["email_exists", "user_already_exists"].includes(data?.code ?? data?.error_code)) return false;
    throw new Error("Could not create pending player identity.");
  }
  const user = data?.user || data;
  if (!isUuid(user?.id) || user.email?.toLowerCase() !== fields.p_email ||
      user.app_metadata?.role !== "player-portal" || user.app_metadata?.player_request_id !== id ||
      (invitation && user.app_metadata?.player_invitation !== true)) {
    throw new Error("Unexpected player identity.");
  }
  return true;
}

async function sendSetupEmail(config, email, redirectTo, fetchAuth) {
  const url = new URL("/auth/v1/recover", config.url);
  url.searchParams.set("redirect_to", redirectTo);
  const response = await fetchAuth(url.href, {
    method: "POST",
    headers: buildSupabaseKeyHeaders(config.anonKey, { contentType: "application/json" }),
    body: JSON.stringify({ email }),
    signal: AbortSignal.timeout(12000),
  });
  return response.status;
}

function createPlayerRegistrationHandler({ config, rpc = callPlayerRequestRpc, fetchAuth = fetch } = {}) {
  return playerRoute(["POST"], async (req, res, target) => {
    if (!guardApiRequest(req, res, { route: "/api/client-config", moduleId: "auth" }).ok) return;
    const fields = requestFields(await parseJsonBody(req, { maxBytes: 2048 }));
    if (!fields) return sendJson(res, 400, { ok: false, reason: "Enter your first name, last name and email." });
    if (target.url !== liveSupabaseUrl) return sendJson(res, 503, unavailable);

    let registration = await rpc(target, "prepare_player_registration", fields);
    if (registration?.action === "none") return sendJson(res, 202, accepted);
    if (!isUuid(registration?.id)) return sendJson(res, 503, unavailable);
    if (registration.action === "create") {
      if (await createPendingUser(target, fields, registration.id, fetchAuth)) {
        registration = { id: registration.id, action: "send-setup" };
      } else {
        registration = await rpc(target, "prepare_player_registration", fields);
      }
    }
    if (registration?.action === "none") return sendJson(res, 202, accepted);
    if (registration?.action !== "send-setup" || !isUuid(registration.id)) return sendJson(res, 503, unavailable);
    const mailStatus = await sendSetupEmail(target, fields.p_email, liveSetupUrl, fetchAuth);
    if (mailStatus === 429) return sendJson(res, 429, { ok: false, reason: "Please wait before requesting another setup link." });
    if (mailStatus !== 200) return sendJson(res, 503, unavailable);
    return sendJson(res, 202, accepted);
  }, { config });
}

module.exports = createPlayerRegistrationHandler();
module.exports.createPlayerRegistrationHandler = createPlayerRegistrationHandler;
module.exports.createPendingUser = createPendingUser;
module.exports.sendSetupEmail = sendSetupEmail;
