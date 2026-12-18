const { hasModulePermission, normalizeRole } = require("../../src/core/permission-matrix.cjs");

function currentStaffTeam(actor, platform, sources = []) {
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
  if (membership) return { team, role: membership.role };
  // The paired publisher can be the organization's staff admin without a second
  // team membership. This does not grant access to other organization admins.
  const paired = sources.some(s => s.type === "approved" && s.publisherId === actor.id
    && s.teamId === teamId && s.organizationId === organizationId);
  if (!paired || !team.clubId || profile.primaryClubId !== team.clubId
    || actor.role !== "admin" || platform.actor.bootstrapRole !== "admin") return null;
  const owner = memberships?.some(m => m.organizationId === organizationId && m.scope === "organization"
    && !m.teamId && !m.clubId && m.status === "active" && m.role === "admin" && m.relationship === "staff");
  return owner ? { team, role: "admin" } : null;
}

module.exports = { currentStaffTeam };
