const { projectFeedbackEntries } = require("./idp-feedback-contract.js");
const { isUuid } = require("./leaderboard-contract.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");

const coachRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);
const accessRequired = "Active coaching access is required to read player feedback.";
const unavailable = "Player feedback is temporarily unavailable.";
const fail = (status, reason) => ({ status, payload: { ok: false, reason } });

async function handleStaffPlayerFeedback({ actor, query, body }, {
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam, rpc = callCheckinRpc,
} = {}) {
  if (actor?.status !== "active" || !isUuid(actor.id) || !coachRoles.has(actor.role) || actor.playerOnly) {
    return fail(403, accessRequired);
  }
  const playerIds = query.getAll("playerId");
  const playerId = playerIds[0]?.trim();
  const statusOnly = query.get("action") === "player-feedback-status";
  if (playerIds.length !== 1 || !playerId || playerId.length > 160 || playerId.includes("\0")
    || [...query.keys()].some((key) => key !== "action" && key !== "playerId")
    || (statusOnly && query.getAll("action").length !== 1)) {
    return fail(400, "Choose a single player.");
  }
  let seenIds = null;
  let cardVisible = false;
  if (body !== undefined) {
    cardVisible = body?.cardVisible === true;
    if (!statusOnly || !body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).length !== (cardVisible ? 2 : 1) || !Object.hasOwn(body, "seenIds")
      || !Array.isArray(body.seenIds) || body.seenIds.length < 1 || body.seenIds.length > 50
      || !body.seenIds.every((id) => typeof id === "string" && id === id.trim() && isUuid(id))) {
      return fail(400, "Provide the IDs of the feedback entries you viewed.");
    }
    seenIds = body.seenIds;
  }

  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? fail(503, unavailable) : fail(403, accessRequired);
    const scope = await resolveTeam(platform, "read");
    if (!scope) return fail(403, accessRequired);
    const scopeFields = {
      p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId, p_player_id: playerId,
    };
    if (statusOnly) {
      const operation = cardVisible ? "staff_player_idp_feedback_cards_seen" : "staff_player_idp_feedback_has_unread";
      const hasUnread = await rpc(operation, { ...scopeFields, p_seen_ids: seenIds });
      if (hasUnread === null) return fail(403, accessRequired);
      if (typeof hasUnread !== "boolean") return fail(503, unavailable);
      return { status: 200, payload: { ok: true, hasUnread } };
    }
    const rows = await rpc("read_staff_player_idp_feedback", scopeFields);
    if (rows === null) return fail(403, accessRequired);
    return { status: 200, payload: { ok: true, feedback: projectFeedbackEntries(rows) } };
  } catch (error) {
    return error?.code === "42501" ? fail(403, accessRequired) : fail(503, unavailable);
  }
}

module.exports = { handleStaffPlayerFeedback };
