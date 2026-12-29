const { DateTime } = require("luxon");
const { isUuid } = require("./leaderboard-contract.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { readAppStateRecord } = require("./app-state-records-database.js");
const { resolvePerformanceTeam, readPerformanceRoster } = require("./performance-load-sources.js");
const { currentStaffTeam } = require("./schedule-agenda-staff.js");
const { agendaConfig } = require("./schedule-agenda.js");
const { readApprovedWindow } = require("./schedule-agenda-snapshot.js");
const { workspaceAccess } = require("./home-training-notices.js");
const { accessAllowed, ruleAllowed } = require("./workspace-people.js");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");

// Team selection is a hint. The live staff membership, not the requested ID or UI role, grants access.
async function staffContext(actor, requested, {
  readScope = resolvePlatformActorScope, now = Date.now, config = agendaConfig, loadAgenda = readApprovedWindow,
  read = readAppStateRecord, resolve = resolvePerformanceTeam, getAccess = workspaceAccess, readRoster = readPerformanceRoster,
} = {}) {
  if (actor?.playerOnly || !isUuid(actor?.id) || actor.status !== "active" || !requested ||
    !hasModulePermission(actor, "home", "write")) return null;
  const platform = await readScope(actor, { requestedTeamId: requested, includeLegacyTeamId: true });
  if (!platform.ok && platform.status >= 500) throw new Error("Team unavailable");
  const { actor: identity, scope } = platform;
  if (!platform.ok || identity?.id !== actor.id || identity.status !== "active" ||
    (identity.bootstrapRole && identity.bootstrapRole !== actor.role) ||
    (identity.profile && (identity.profile.status !== "active" || identity.profile.userId !== actor.id))) return null;
  const selector = requested === "team-ncc-first" ? "team-north-carolina-courage" : requested;
  const teams = scope.teams.filter(t => t.status === "active" && isUuid(t.id) && isUuid(t.organizationId)
    && (isUuid(selector) ? t.id === selector : t.legacyTeamId === selector)
    && scope.organizations.some(o => o.id === t.organizationId && o.status === "active")
    && (!t.clubId || scope.clubs?.some(c => c.id === t.clubId && c.organizationId === t.organizationId && c.status === "active"))
    && scope.memberships.some(m => m.relationship === "staff" && m.role === actor.role
      && m.organizationId === t.organizationId && membershipCoversTeam(m, t)));
  if (teams.length !== 1) return null;
  const team = teams[0];
  const records = new Map();
  const readRecord = (key, org = "global") => {
    const k = JSON.stringify([key, org]);
    if (!records.has(k)) records.set(k, read(key, org));
    return records.get(k);
  };
  let owner, roster;
  const deps = {
    readRecord,
    readIdpRoster: () => roster ??= readRoster(undefined, { squadOnly: true }),
    resolveTeam: (p, action) => p === platform && action === "read" ? (owner ??= resolve(p, action)) : resolve(p, action),
  };
  const access = await getAccess(readRecord);
  const canView = id => hasModulePermission(actor, id, "read")
    && (actor.role === "admin" || accessAllowed(actor, id, access[id]));
  const canEdit = id => canView(id) && hasModulePermission(actor, id, "write")
    && (actor.role === "admin" || accessAllowed(actor, id, access[id], true));
  const stamp = now();
  const ctx = { actor, platform, team, role: actor.role, now: stamp, deps, canView, canEdit };
  ctx.homeHidden = ruleAllowed(actor, "home", access.home) === false;
  if (canView("schedule")) {
    try {
      const sources = config();
      const source = sources.find(s => s.type === "approved" && s.organizationId === team.organizationId && s.teamId === team.id);
      if (source && currentStaffTeam(actor, platform, sources)?.team.id === team.id) {
        ctx.source = source;
        ctx.agenda = await loadAgenda(source);
      }
    } catch { ctx.agendaUnavailable = true; }
  }
  ctx.zone = ctx.source?.timeZone || "America/New_York";
  ctx.date = DateTime.fromMillis(stamp, { zone: ctx.zone }).toISODate();
  return ctx;
}

module.exports = { staffContext };
