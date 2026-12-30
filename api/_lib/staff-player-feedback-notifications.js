const { isUuid } = require("./leaderboard-contract.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { isHead } = require("./idp-leadership.js");

const coachRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);
const unavailable = { ok: false, status: 503, reason: "Player feedback notifications are temporarily unavailable." };
const forbidden = { ok: false, status: 403, reason: "An active coaching account and an authorized device are required." };

async function playerFeedbackPreference(actor, subscriptionId, enabled, {
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam, rpc = callCheckinRpc,
} = {}) {
  if (actor?.status !== "active" || !isUuid(actor.id) || actor.playerOnly || (!coachRoles.has(actor.role) && actor.role !== "performance")) return forbidden;
  if (!isUuid(subscriptionId)) return { ok: false, status: 400, reason: "Choose a valid device." };
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? unavailable : forbidden;
    const scope = await resolveTeam(platform, "read");
    if (!scope) return forbidden;
    if (actor.role === "performance" && !await isHead(actor,scope,rpc)) return forbidden;
    const value = await rpc("staff_player_feedback_push_preference", {
      p_user_id: actor.id,
      p_organization_id: scope.organizationId,
      p_team_id: scope.teamId,
      p_subscription_id: subscriptionId,
      p_enabled: enabled,
    });
    if (typeof value === "boolean") return { ok: true, enabled: value };
    return value === null ? forbidden : unavailable;
  } catch {
    return unavailable;
  }
}

function getStaffPlayerFeedbackOptIn(actor, { subscriptionId } = {}, dependencies) {
  return playerFeedbackPreference(actor, subscriptionId, null, dependencies);
}

function setStaffPlayerFeedbackOptIn(actor, { subscriptionId, enabled } = {}, dependencies) {
  if (typeof enabled !== "boolean") return { ok: false, status: 400, reason: "Choose whether to enable feedback notifications." };
  return playerFeedbackPreference(actor, subscriptionId, enabled, dependencies);
}

function feedbackPayload(id) {
  return {
    schema: "footballscience-staff-push-v1",
    kind: "player-feedback",
    title: "Football Science",
    body: "New player feedback in Staff.",
    tag: `footballscience-staff-feedback-${id}`,
    url: "/?workspace=idp",
  };
}

function failedOutcome(error) {
  const status = Number(error?.statusCode || error?.status);
  return status >= 400 && status < 500 && status !== 408 && status !== 429 ? "failed" : "retry";
}

/**
 * The trusted caller supplies its validated Web Push transport. Each outcome
 * settles only the claimed lease. The stable topic and tag reduce duplicates
 * if the provider accepts a delivery whose settlement is lost.
 */
async function dispatchStaffPlayerFeedback({ sendNotification, rpc = callCheckinRpc, limit = 20 } = {}) {
  if (typeof sendNotification !== "function" || !Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new Error("A trusted Staff push sender and a bounded batch are required.");
  }

  const claims = await rpc("claim_staff_player_feedback_push", { p_limit: limit });
  if (!Array.isArray(claims) || claims.length > limit) throw new Error("Unexpected Staff push claims.");
  const outcomes = await Promise.all(claims.map(async (claim) => {
    const { id, lease_token: leaseToken } = claim || {};
    if (!isUuid(id) || !isUuid(leaseToken)) return "unsettled";
    const lease = { p_delivery_id: id, p_lease_token: leaseToken };
    let outcome = "retry";
    try {
      const target = await rpc("read_staff_player_feedback_push_target", lease);
      if (target === null) {
        outcome = "skipped";
      } else if (typeof target?.endpoint !== "string" || !target.endpoint.startsWith("https://")
          || typeof target.keys?.p256dh !== "string" || typeof target.keys?.auth !== "string") {
        outcome = "failed";
      } else {
        await sendNotification(target, feedbackPayload(id), { topic: id.replaceAll("-", ""), ttl: 86400 });
        outcome = "sent";
      }
    } catch (error) {
      outcome = failedOutcome(error);
    }
    try {
      const settled = await rpc("finish_staff_player_feedback_push", { ...lease, p_outcome: outcome });
      return settled === true ? outcome : "unsettled";
    } catch {
      return "unsettled";
    }
  }));

  return Object.fromEntries(["sent", "skipped", "retry", "failed", "unsettled"].map(outcome => [
    outcome, outcomes.filter(value => value === outcome).length,
  ]));
}

module.exports = {
  dispatchStaffPlayerFeedback,
  getStaffPlayerFeedbackOptIn,
  setStaffPlayerFeedbackOptIn,
};
