const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { isUuid } = require("./leaderboard-contract.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");
const { resolvePerformanceTeam, readPerformanceRoster } = require("./performance-load-sources.js");
const { buildTeamParams, selectRows } = require("./idp-database-core.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { isWellnessDay } = require("./wellness-body-report.cjs");
const { participationNotice } = require("./home-coach-participation.js");

const coaching = new Set(["admin", "club-admin", "team-admin", "coach"]);
const idp = { organizationId: "club-ncc", teamId: "team-ncc-first" };
const unavailable = () => new Error("Coach notifications unavailable.");

// Verify the canonical team before using the IDP legacy scope. A role in another
// team and a bootstrap administrator without a staff membership are insufficient.
async function verifyCoach({ actor, platform, role, team }, resolveTeam) {
  if (!coaching.has(role) || !coaching.has(actor?.role) || actor.status !== "active" || actor.playerOnly
    || !isUuid(actor.id) || !hasModulePermission(actor, "idp", "read") || !platform?.ok
    || platform.actor?.id !== actor.id || platform.actor.status !== "active" || !coaching.has(platform.actor.role)
    || !isUuid(team?.id) || !isUuid(team.organizationId) || team.status !== "active") return false;
  const { profile } = platform.actor;
  if ((profile && profile.status !== "active") || (profile?.primaryTeamId && profile.primaryTeamId !== team.id)
    || (profile?.primaryOrganizationId && profile.primaryOrganizationId !== team.organizationId)) return false;
  const members = platform.scope?.memberships?.filter(member => member.relationship === "staff"
    && member.role === role && member.organizationId === team.organizationId && membershipCoversTeam(member, team));
  if (!members?.length) return false;
  const owner = await resolveTeam(platform, "read");
  return owner?.teamId === team.id && owner.organizationId === team.organizationId
    && owner.actor?.id === actor.id && coaching.has(owner.actor.role);
}

// Mirror FS Player's assigned-coach delivery rules. Only request identifiers
// and review dates. The database keeps the feedback text and the read receipts.
async function assigned(actor, { readProfiles = selectRows, readRoster = readPerformanceRoster }) {
  const params = buildTeamParams(idp);
  params.set("select", "player_id,primary_owner_id,idp_focuses(player_id,review_date,status)");
  params.set("primary_owner_id", "ilike." + actor.id);
  params.set("deleted_at", "is.null");
  params.set("status", "neq.archived");
  params.set("idp_focuses.organization_id", "eq." + idp.organizationId);
  params.set("idp_focuses.team_id", "eq." + idp.teamId);
  params.set("idp_focuses.deleted_at", "is.null");
  params.set("idp_focuses.completed_at", "is.null");
  params.set("limit", "81");
  const result = await readProfiles("idp_profiles", params);
  if (!result?.ok || !Array.isArray(result.payload) || result.payload.length > 80) throw unavailable();
  if (!result.payload.length) return [];
  const eligible = new Set((await readRoster(undefined, { squadOnly: true }))
    .filter(player => !["none", "archived"].includes(player.idp?.status)).map(player => player.id));
  return result.payload.filter(row => row.primary_owner_id?.toLowerCase() === actor.id.toLowerCase()
    && eligible.has(row.player_id) && row.player_id.length <= 160);
}

async function playerNotices({ actor, team, date }, deps) {
  const profiles = await assigned(actor, deps);
  if (!profiles.length) return [];
  const { activeFocusStatuses } = await import("../../src/modules/idp/domain/idp-focus-selection.mjs");
  const players = new Set(), due = new Set();
  for (const profile of profiles) {
    if (players.has(profile.player_id) || !Array.isArray(profile.idp_focuses)) throw unavailable();
    players.add(profile.player_id);
    if (profile.idp_focuses.some(focus => focus.player_id === profile.player_id
      && activeFocusStatuses.includes(focus.status) && isWellnessDay(focus.review_date)
      && focus.review_date <= date)) due.add(profile.player_id);
  }
  // The read-only status RPC accepts one player. Bound concurrency and never
  // request the squad's full message history or write seen IDs from Home.
  const ids = players.values();
  const rpc = deps.rpc ?? callCheckinRpc;
  const unread = [];
  async function check() {
    for (const playerId of ids) {
      const pending = await rpc("staff_player_idp_feedback_has_unread", {
        p_actor_id: actor.id, p_organization_id: team.organizationId,
        p_team_id: team.id, p_player_id: playerId, p_seen_ids: null,
      });
      if (typeof pending !== "boolean") throw unavailable();
      if (pending) unread.push(playerId);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, players.size) }, check));
  return [
    unread.length && { kind: "reflections", count: unread.length,
      ...(deps.includeFeedbackLinks && { playerIds: unread.sort() }) },
    due.size && { kind: "idp-reviews", count: due.size },
  ].filter(Boolean);
}

async function coachNotices(input, deps = {}) {
  if (!isWellnessDay(input.date) || !Number.isFinite(input.now)) return [];
  if (!(await verifyCoach(input, deps.resolveTeam ?? resolvePerformanceTeam))) return [];
  const [idpResult, participation] = await Promise.allSettled([
    playerNotices(input, deps), (deps.participation ?? participationNotice)(input, deps),
  ]);
  const result = [...(idpResult.value || []), participation.value].filter(Boolean);
  if (!result.length && [idpResult, participation].some(source => source.status === "rejected")) throw unavailable();
  return result;
}

module.exports = { coachNotices };
