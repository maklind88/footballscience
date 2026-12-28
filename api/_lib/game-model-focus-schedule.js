const { fetchRows } = require("./leaderboard-database.js");
const { readPerformanceActivities } = require("./performance-load-sources.js");
const { projectTrainingSessions, validActivityId } = require("./player-home-schedule.js");

function focusDateEnd(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < "1900-01-01" || date >= "9999-12-31") return "";
  const value = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(value.getTime()) || value.toISOString().slice(0, 10) !== date) return "";
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

async function readPlayerTrainingSessions(date, readActivities = readPerformanceActivities) {
  const end = focusDateEnd(date);
  if (!end) throw new Error("Invalid training date.");
  return projectTrainingSessions(await readActivities(date, end), date);
}

async function hasPlayerSchedule(scope, readRows = fetchRows) {
  // The shared legacy Schedule supplies FS Player only for this verified Courage tenant.
  const result = await readRows("platform_teams", {
    select: "id,platform_organizations!inner(id)",
    id: `eq.${scope.teamId}`,
    organization_id: `eq.${scope.organizationId}`,
    status: "eq.active",
    deleted_at: "is.null",
    "metadata->>legacyTeamId": "eq.team-north-carolina-courage",
    "platform_organizations.status": "eq.active",
    "platform_organizations.deleted_at": "is.null",
    "platform_organizations.metadata->>legacyOrganization": "eq.football-science-live",
    limit: "2",
  });
  if (!result.ok) throw new Error("Player Schedule could not be verified.");
  return result.rows.length === 1 && result.rows[0].id === scope.teamId;
}

async function readGameModelFocusSchedule(scope, date, activityId, {
  verifySchedule = hasPlayerSchedule, readTrainingSessions = readPlayerTrainingSessions,
} = {}) {
  if (!focusDateEnd(date) || (activityId !== undefined && !validActivityId(activityId))) {
    return { ok: false, status: 400, reason: "Choose a training date and session in Schedule." };
  }
  if (!await verifySchedule(scope)) {
    return { ok: false, status: 403, reason: "Player app focus is unavailable for this team." };
  }
  // The planner picker and direct focus requests must agree on the training id.
  const { plannerTraining } = await import("../../src/modules/session-planner/session-planner-training.mjs");
  const activities = (await readTrainingSessions(date)).flatMap(activity => {
    const training = plannerTraining({ ...activity, type: "training" });
    return training ? [{ ...activity, title: training.title }] : [];
  });
  const selected = activityId === undefined
    ? (activities.length === 1 ? activities[0] : null)
    : activities.find(({ id }) => id === activityId);
  return { ok: true, focusSchedule: { date, activityId: selected?.id ?? null, activities } };
}

module.exports = { hasPlayerSchedule, readGameModelFocusSchedule, readPlayerTrainingSessions };
