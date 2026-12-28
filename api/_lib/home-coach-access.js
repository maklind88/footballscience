const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { isUuid } = require("./leaderboard-contract.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");

const coaching = new Set(["admin", "club-admin", "team-admin", "coach"]);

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

module.exports = { verifyCoach };
