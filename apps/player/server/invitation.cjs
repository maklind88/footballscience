const { getCurrentActor, parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { callPlayerRequestRpc, hashInviteCode } = require("../../../api/_lib/player-account-requests.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { authorizationHeader, playerRoute } = require("./player-access.cjs");
const { createPendingUser, sendSetupEmail } = require("./registration.cjs");

const liveSupabase = "https://bustidorxevacosqhkcz.supabase.co";
const setupUrl = "https://player.footballscience.xyz/?setup=1";
const unavailable = { ok: false, reason: "This invitation could not be used. Check the code or ask your club for a new one." };

function invitationFields(body) {
  if (!body || Object.keys(body).length !== 3 || typeof body.email !== "string" || typeof body.code !== "string" ||
    typeof body.password !== "string" || body.password.length < 8 || Buffer.byteLength(body.password, "utf8") > 72 ||
    body.password.trim() !== body.password) return null;
  const email = body.email.trim().toLowerCase();
  const code = body.code.replace(/[\s-]/g, "").toUpperCase();
  if (email.length > 180 || !/^[^\s\x00-\x1f\x7f@]+@[^\s\x00-\x1f\x7f@]+\.[^\s\x00-\x1f\x7f@]+$/.test(email) ||
    !/^[A-F0-9]{20}$/.test(code)) return null;
  return { p_email: email, p_code_hash: hashInviteCode(code) };
}

function createInvitationRegistrationHandler({ config, rpc = callPlayerRequestRpc, fetchAuth = fetch } = {}) {
  return playerRoute(["POST"], async (req, res, target) => {
    if (!guardApiRequest(req, res, { route: "/api/client-config", moduleId: "auth" }).ok) return;
    const body = await parseJsonBody(req, { maxBytes: 1024 });
    const fields = invitationFields(body);
    if (!fields) return sendJson(res, 400, { ok: false, reason: "Check your code, email and password. Use 8–72 characters for your password." });
    if (target.url !== liveSupabase) return sendJson(res, 503, { ok: false, reason: "Email verification is temporarily unavailable." });

    let invitation = await rpc(target, "reserve_player_invitation", fields);
    if (!invitation) return sendJson(res, 409, unavailable);
    if (!isUuid(invitation.id)) throw new Error("Invalid player invitation.");
    let created = false;
    if (invitation.action === "create") {
      created = await createPendingUser(target, {
        p_email: fields.p_email, p_first_name: invitation.firstName, p_last_name: invitation.lastName,
      }, invitation.id, fetchAuth, { invitation: true, password: body.password });
      invitation = created ? { ...invitation, action: "send-setup" } : await rpc(target, "reserve_player_invitation", fields);
    }
    if (invitation?.action !== "send-setup") return sendJson(res, 409, unavailable);
    const status = await sendSetupEmail(target, fields.p_email, setupUrl, fetchAuth);
    if (status === 429) return sendJson(res, 429, { ok: false, reason: "Wait a few minutes before requesting another link." });
    if (status !== 200) return sendJson(res, 503, { ok: false, reason: "The verification email could not be sent. Try again shortly." });
    return sendJson(res, 202, { ok: true, resend: !created });
  }, { config });
}

function createInvitationActivationHandler({ config, rpc = callPlayerRequestRpc,
  readActor = getCurrentActor, readRoster = readPerformanceRoster } = {}) {
  return playerRoute(["POST"], async (req, res, target) => {
    const actor = await readActor(authorizationHeader(req));
    if (!actor || !isUuid(actor.id) || actor.playerRegistration !== true || actor.playerOnly !== true ||
      actor.role !== "guest" || actor.status !== "active") return sendJson(res, 403, unavailable);
    if (!actor.playerInvitation) return sendJson(res, 200, { ok: true, linked: false });
    const rosterIds = (await readRoster()).map(({ id }) => id);
    const result = await rpc(target, "activate_player_invitation", { p_user_id: actor.id, p_roster_ids: rosterIds });
    if (result === "unavailable") return sendJson(res, 409, unavailable);
    if (result !== "linked") throw new Error("Invalid player invitation activation.");
    return sendJson(res, 200, { ok: true, linked: true });
  }, { config });
}

module.exports = { createInvitationRegistrationHandler, createInvitationActivationHandler };
