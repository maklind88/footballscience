const { hasModulePermission, normalizeRole } = require("../../src/core/permission-matrix.cjs");

function currentStaffTeam(actor, platform) {
  const { profile } = platform.actor || {};
  const teamId = profile?.primaryTeamId;
  const organizationId = profile?.primaryOrganizationId;
  const { teams, organizations, clubs, memberships } = platform.scope || {};
  if (!actor.id || actor.playerOnly || normalizeRole(actor.role) === "guest"
    || platform.actor?.id !== actor.id || platform.actor.status !== "active"
    || profile?.userId !== actor.id || profile.status !== "active"
    || !teamId || !organizationId) return null;
  const team = teams?.find(t => t.id === teamId && t.organizationId === organizationId && t.status === "active");
  if (!team || !organizations?.some(o => o.id === organizationId && o.status === "active")) return null;
  if (team.clubId && !clubs?.some(c => c.id === team.clubId && c.organizationId === organizationId && c.status === "active")) return null;
  const membership = memberships?.find(m => m.relationship === "staff" && m.status === "active" && m.scope === "team"
    && m.teamId === teamId && m.organizationId === organizationId && (!m.clubId || m.clubId === team.clubId)
    && normalizeRole(m.role) !== "guest" && hasModulePermission(m, "schedule", "read"));
  return membership ? { team, role: membership.role } : null;
}

module.exports = { currentStaffTeam };
