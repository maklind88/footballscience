const { readBackupStateEntry } = require("./app-state-backup-source.js");
const { withTrainingTimes } = require("./performance-rpe-plan.js");
const { buildSupabaseKeyHeaders, readConfig } = require("./supabase-admin.js");
const { fetchRows } = require("./leaderboard-database.js");
const { isUuid } = require("./leaderboard-contract.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");
const { hasModulePermission, normalizeRole } = require("../../src/core/permission-matrix.cjs");

const moduleId = "performance-room";
const squadKey = "football-player-profiles-v1";
const scheduleKey = "football-schedule-v1";
const activityTypes = new Set(["training", "recovery", "match"]);
const clubDay = new Intl.DateTimeFormat("en", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

async function resolvePerformanceTeam(platform, action, readRows = fetchRows) {
  const { actor, scope } = platform;
  if (!isUuid(actor?.id) || actor.status !== "active") return null;
  const memberships = scope?.memberships ?? [];
  const teams = (scope?.teams ?? []).filter((team) =>
    team.status === "active" && isUuid(team.id) && isUuid(team.organizationId) &&
    memberships.some((member) => membershipCoversTeam(member, team))
  );
  if (!teams.length) return null;

  // Only this verified tenant may read the legacy global owner snapshots.
  const result = await readRows("platform_teams", {
    select: "id,organization_id,platform_organizations!inner(id)",
    id: `in.(${teams.map(({ id }) => id).join(",")})`,
    status: "eq.active",
    deleted_at: "is.null",
    "metadata->>legacyTeamId": "eq.team-north-carolina-courage",
    "platform_organizations.status": "eq.active",
    "platform_organizations.deleted_at": "is.null",
    "platform_organizations.metadata->>legacyOrganization": "eq.football-science-live",
    limit: "2",
  });
  if (!result.ok) throw new Error("Platform team lookup unavailable.");
  if (result.rows.length !== 1) return null;
  const team = teams.find(({ id, organizationId }) =>
    id === result.rows[0].id && organizationId === result.rows[0].organization_id
  );
  if (!team) return null;

  const roles = memberships.filter((member) => membershipCoversTeam(member, team)).map((member) => normalizeRole(member.role));
  return {
    actor: { id: actor.id, role: roles.find((role) => hasModulePermission({ role }, moduleId, action)) || roles[0] },
    organizationId: team.organizationId,
    teamId: team.id,
    canEdit: roles.some((role) => hasModulePermission({ role }, moduleId, "write")),
  };
}

async function readStorageSnapshot(key) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) throw new Error("Central Performance sources unavailable.");
  const response = await fetch(`${url}/storage/v1/object/footballscience-app-state/global/${encodeURIComponent(key)}.json`, {
    headers: { ...buildSupabaseKeyHeaders(serviceRoleKey), "Cache-Control": "no-cache, no-store" },
    signal: AbortSignal.timeout(8000),
  });
  return { ok: response.ok, status: response.status, payload: await response.text() };
}

async function readSnapshot(key) {
  // Use the shared fail-closed reader so database tombstones never resurrect Storage data.
  return readBackupStateEntry(key, readStorageSnapshot);
}

function uniqueById(items) {
  const counts = new Map();
  for (const item of items) counts.set(item?.id, (counts.get(item?.id) ?? 0) + 1);
  return items.filter((item) => typeof item?.id === "string" && item.id.trim() && counts.get(item.id) === 1);
}

async function readRosterState(readState) {
  const squadEntry = await readState(squadKey);
  const squad = squadEntry && !squadEntry.removed ? JSON.parse(squadEntry.value) : null;
  if (!Array.isArray(squad?.players)) throw new Error("Central Performance sources are incomplete.");
  return squad;
}

async function readPerformanceRoster(readState = readSnapshot, { squadOnly = false } = {}) {
  const [squad, { selectActivePerformanceProfiles, selectPerformanceSquadPlayers }] = await Promise.all([
    readRosterState(readState), import("../../src/modules/performance/performance-squad-roster.mjs"),
  ]);
  return (squadOnly ? selectPerformanceSquadPlayers : selectActivePerformanceProfiles)(squad);
}

async function readArchivedPerformancePlayer(playerId, readState = readSnapshot) {
  const squad = await readRosterState(readState);
  if (!Array.isArray(squad.archivedPlayers) || squad.players.some((player) => player?.id === playerId)) return null;
  const matches = squad.archivedPlayers.filter((player) => player?.id === playerId);
  if (matches.length !== 1) return null;
  const { archivedAt, archiveVersion, ...player } = matches[0];
  const timestamp = Date.parse(archivedAt);
  if (!Number.isSafeInteger(archiveVersion) || archiveVersion < 1 || !Number.isFinite(timestamp)
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(archivedAt)
    || new Date(timestamp).toISOString().slice(0, 19) !== archivedAt.slice(0, 19)) return null;
  const { selectPerformanceSquadPlayers } = await import("../../src/modules/performance/performance-squad-roster.mjs");
  if (!selectPerformanceSquadPlayers({ ...squad, players: [player] }).length) return null;
  const date = Object.fromEntries(clubDay.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return { player: { id: player.id, name: player.name }, through: `${date.year}-${date.month}-${date.day}` };
}

async function readArchivedPerformanceSources(from, end, { player, through }, readState = readSnapshot) {
  const nextDay = new Date(`${through}T00:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const archiveEnd = nextDay.toISOString().slice(0, 10);
  const cutoffEnd = end < archiveEnd ? end : archiveEnd;
  const activities = from < cutoffEnd ? await readPerformanceActivities(from, cutoffEnd, readState) : [];
  return {
    players: [player],
    squadPlayerIds: new Set([player.id]),
    activities,
    subjectKeys: new Set([`player:${player.id}`]),
    activityIds: new Set(activities.map(({ id }) => id)),
  };
}

async function readScheduleActivities(week, end, readState) {
  const scheduleEntry = await readState(scheduleKey);
  const schedule = scheduleEntry && !scheduleEntry.removed ? JSON.parse(scheduleEntry.value) : null;
  if (!Array.isArray(schedule?.events)) throw new Error("Central Performance sources are incomplete.");
  return uniqueById(schedule.events)
    .filter(({ id, date, archivedAt, deletedAt }) =>
      id.length <= 180 && typeof date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= week && date < end && !archivedAt && !deletedAt
    );
}

async function readPerformanceActivities(week, end, readState = readSnapshot) {
  return (await readScheduleActivities(week, end, readState)).filter(({ type }) => activityTypes.has(type));
}

async function readRpeActivities(from, end, { readState = readSnapshot, readMinutes } = {}) {
  const events = await readScheduleActivities(from, end, readState);
  return (await withTrainingTimes(events, readMinutes)).filter(({ type }) => activityTypes.has(type));
}

async function readPerformanceSources(week, end, readState = readSnapshot, { squadOnly = true, includeHome = false } = {}) {
  const [squad, schedule, { selectActivePerformanceProfiles, selectPerformanceSquadPlayers, positionLabel }] = await Promise.all([
    readRosterState(readState), readScheduleActivities(week, end, readState),
    import("../../src/modules/performance/performance-squad-roster.mjs"),
  ]);

  const activities = schedule.filter(({ type }) => activityTypes.has(type));
  const squadPlayers = selectPerformanceSquadPlayers(squad);
  const players = squadOnly ? squadPlayers : selectActivePerformanceProfiles(squad);
  const squadPlayerIds = new Set(squadPlayers.map(({ id }) => id));
  const playerKeys = players.map(({ id }) => `player:${id}`);
  const roleKeys = players.map(positionLabel)
    .filter((role) => typeof role === "string" && role.trim() && role.length <= 195)
    .map((role) => `role:${role}`);
  const activityIds = activities.map(({ id }) => id);

  return { players, squadPlayerIds, activities, ...(includeHome && { homeActivities: schedule }),
    subjectKeys: new Set(["team", ...playerKeys, ...roleKeys]), activityIds: new Set(activityIds) };
}

async function readPlayerPortalSources(week, end, { includeHome = false, readState = readSnapshot, readMinutes, now = Date.now() } = {}) {
  const { homeActivities, ...sources } = await readPerformanceSources(week, end, readState, { squadOnly: false, includeHome: true });
  // Home spans the full calendar for manual ratings. Only recent days can have an automatic RPE window.
  const recent = new Date(Number(now) - 4 * 86400000).toISOString().slice(0, 10);
  const today = new Date(now).toISOString().slice(0, 10);
  const events = includeHome ? homeActivities.filter(event => event.date >= recent && event.date <= today) : homeActivities;
  const timed = new Map((await withTrainingTimes(events, readMinutes)).map(event => [event.id, event]));
  const activities = sources.activities.map(event => timed.get(event.id) ?? event);
  return { ...sources, activities, ...(includeHome && { homeActivities }) };
}

async function readPerformanceBlocks(from, end, readState = readSnapshot) {
  const entry = await readState("football-session-planner-v3");
  if (!entry || entry.removed) return [];
  const sessions = JSON.parse(entry.value)?.sessions;
  return Object.entries(sessions || {}).flatMap(([date, session]) => {
    if (date < from || date >= end || !session || session.deletedAt || session.archivedAt || !Array.isArray(session.blocks)) return [];
    return session.blocks.filter(b => b?.id && b.libraryExerciseId && !b.deletedAt && !b.archivedAt).map(b => ({
      date, blockId: b.id, exerciseId: b.libraryExerciseId, linkedActivityId: session.sharedActivityId,
      minutes: b.minutes, revision: b.revision, updatedAt: b.updatedAt,
    }));
  });
}

module.exports = {
  readPerformanceBlocks,
  resolvePerformanceTeam, readPerformanceActivities, readPerformanceRoster, readPerformanceSources, readPlayerPortalSources, readRpeActivities,
  readArchivedPerformancePlayer, readArchivedPerformanceSources,
};
