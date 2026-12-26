const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { readConfig, buildSupabaseKeyHeaders, normalizePlatformUser } = require("./supabase-admin.js");
const { normalizeText, normalizeUuid, selectRows } = require("./video-analysis-database-core.js");
const { videoActor, isNccStaff, firstTeam } = require("./video-analysis-staff-library.js");

const canRead = role => hasModulePermission({ role }, "video-analysis", "read");

// Only look up accounts with an accepted membership covering this canonical team.
// The same team can have separate legacy FS Player libraries.
async function staffAccount(profile, scope) {
  const id = normalizeUuid(profile.user_id);
  if (!id || id === scope.actorId) return null;
  const { url, serviceRoleKey } = readConfig();
  const response = await fetch(url + "/auth/v1/admin/users/" + id, {
    headers: buildSupabaseKeyHeaders(serviceRoleKey), signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Staff lookup failed.");
  const body = await response.json();
  const raw = body.user || body;
  const role = raw.app_metadata?.role;
  if (raw.id !== id || !canRead(role) || raw.deleted_at || Date.parse(raw.banned_until) > Date.now()) return null;
  const user = { ...normalizePlatformUser(raw), appMetadataRole: role };
  if (user.playerOnly || user.status !== "active" || user.role !== role) return null;
  const name = normalizeText(profile.display_name || [profile.first_name, profile.last_name].filter(Boolean).join(" ")
    || [user.firstName, user.lastName].join(" "), 180);
  return { user, name };
}

async function activeStaff(team, scope, selected) {
  const members = await selectRows("platform_memberships", new URLSearchParams({
    select: "user_id,role", organization_id: "eq." + team.organizationId, status: "eq.active",
    deleted_at: "is.null", accepted_at: "not.is.null",
    or: `(and(scope.eq.team,team_id.eq.${team.id},club_id.eq.${team.clubId}),and(scope.eq.club,club_id.eq.${team.clubId},role.eq.club-admin),and(scope.eq.organization,role.eq.admin))`,
    limit: "501",
  }));
  if (!members.ok || members.payload.length > 500) throw new Error("Staff unavailable.");
  const ids = new Set(members.payload.filter(m => canRead(m.role)).map(m => normalizeUuid(m.user_id))
    .filter(id => id && id !== scope.actorId && (!selected || selected.includes(id))));
  const staff = [];
  const roster = [...ids];
  for (let i = 0; i < roster.length; i += 50) {
    const profiles = await selectRows("platform_user_profiles", new URLSearchParams({
      select: "user_id,display_name,first_name,last_name", user_id: "in.(" + roster.slice(i, i + 50).join(",") + ")",
      status: "eq.active", deleted_at: "is.null",
    }));
    if (!profiles.ok) throw new Error("Staff profiles unavailable.");
    const eligible = profiles.payload.filter(p => ids.has(p.user_id));
    for (let n = 0; n < eligible.length; n += 6) {
      const people = await Promise.all(eligible.slice(n, n + 6).map(profile => staffAccount(profile, scope)));
      staff.push(...people.filter(Boolean));
    }
  }
  return staff.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

// Only verifiedStaffTeam can establish that these historical keys cover the
// same active team. They are inbox locations, never alternative library grants.
function playlistScopes(team, scope) {
  const legacy = { organizationId: "club-north-carolina-courage", teamId: "team-north-carolina-courage" };
  const matches = key => key.organizationId === scope.organizationId && key.teamId === scope.teamId;
  if (team.legacyTeamId !== legacy.teamId || (!matches(firstTeam) && !matches(legacy))) return [scope];
  const other = matches(firstTeam) ? legacy : firstTeam;
  return [scope, { ...other, actorId: scope.actorId }];
}

async function playlistStaff(team, scope, selected) {
  const staff = await activeStaff(team, scope, selected);
  const locations = playlistScopes(team, scope);
  return staff.flatMap(({ user, name }) => {
    const assigned = videoActor(user);
    if (!assigned || !locations.some(key => assigned.clubId === key.organizationId && assigned.teamId === key.teamId)) return [];
    return [{ id: user.id, name, role: user.role }];
  });
}

// Changing a library assignment in Admin is independent of playlist delivery.
async function libraryCandidates(team, scope, selected) {
  const staff = await activeStaff(team, scope, selected);
  return staff.filter(({ user }) => isNccStaff(user));
}

module.exports = { playlistStaff, libraryCandidates, playlistScopes };
