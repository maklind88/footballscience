const { isUuid } = require("./leaderboard-contract.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");

const coachRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);
const wholeNumber = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const exactUuid = (value) => typeof value === "string" && value === value.trim() && isUuid(value);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value) {
  if (typeof value !== "string" || !datePattern.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value);
}

function validAttemptSave(value) {
  return value && typeof value === "object" && Object.keys(value).length === 5
    && exactUuid(value.goalId) && exactUuid(value.entryId) && validDate(value.sessionDate)
    && wholeNumber(value.attempts, 0, 999) && wholeNumber(value.revision, 0, 2147483646);
}

function projectAttemptProgress(value) {
  if (!exactUuid(value?.goalId) || !wholeNumber(value.target, 1, 9999) || !wholeNumber(value.total, 0, Number.MAX_SAFE_INTEGER)
    || !validDate(value.weekStart) || !validDate(value.weekEnd) || value.weekStart > value.weekEnd
    || !Array.isArray(value.entries)) throw new Error("Player goal progress is missing.");
  const canLog = value.canLog === true;
  const minDate = validDate(value.minDate) ? value.minDate : null;
  const maxDate = validDate(value.maxDate) ? value.maxDate : null;
  return {
    goalId: value.goalId, target: value.target, total: value.total, weekStart: value.weekStart, weekEnd: value.weekEnd,
    minDate, maxDate, canLog: canLog && minDate !== null && maxDate !== null && minDate <= maxDate,
    entries: value.entries.slice(0, 50).filter((entry) => exactUuid(entry?.id) && validDate(entry.sessionDate)
      && wholeNumber(entry.attempts, 0, 999) && wholeNumber(entry.revision, 1, 2147483647))
      .map(({ id, sessionDate, attempts, revision }) => ({ id, sessionDate, attempts, revision })),
  };
}

function projectAttemptList(value) {
  if (!Array.isArray(value)) throw new Error("Player goal progress is unavailable.");
  return value.slice(0, 48).map(projectAttemptProgress);
}

async function readStaffPlayerGoalAttempts(actor, playerId, {
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam, rpc = callCheckinRpc,
} = {}) {
  if (actor?.status !== "active" || actor.playerOnly || !isUuid(actor.id) || !coachRoles.has(actor.role)) return [];
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return [];
    const scope = await resolveTeam(platform, "read");
    if (!scope) return [];
    return projectAttemptList(await rpc("read_staff_idp_goal_attempts", {
      p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId, p_player_id: playerId,
    }));
  } catch {
    // A temporary progress lookup failure should leave Staff's IDP editor available.
    return [];
  }
}

module.exports = { validAttemptSave, projectAttemptProgress, projectAttemptList, readStaffPlayerGoalAttempts };
