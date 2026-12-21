const { isUuid } = require("./leaderboard-contract.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");
const { readLeaderboardAvailabilitySources } = require("./leaderboard-availability.js");
const { fetchRows } = require("./leaderboard-database.js");
const { readMedicalWellnessPolicy } = require("./medical-wellness-policy.cjs");
const { readReportQueue } = require("./medical-wellness-inbox.cjs");
const { isWellnessDay } = require("./wellness-body-report.cjs");
const { resolvePerformanceTeam, readPerformanceSources } = require("./performance-load-sources.js");
const { matchesPerformancePlayerHistoryTeam } = require("./performance-player-history.js");
const { callCheckinRpc, checkinWeekEnd, handleStaffCheckins } = require("./performance-checkins.js");
const { scheduledRpeOpening } = require("./performance-rpe-schedule.js");
const { readPublishedGpsWeek, readWeekGpsActuals } = require("./performance-gps-actuals.js");
const { participationNotice } = require("./home-coach-participation.js");

const unavailable = () => new Error("Staff notifications unavailable.");
const scopeFields = scope => ({
  p_actor_id: scope.actor.id, p_team_id: scope.teamId, p_organization_id: scope.organizationId,
});

// Only the verified legacy team may use the shared Squad/Medical snapshots.
// Keep one explicit staff role throughout. Never elevate a general administrator.
async function resolveScope({ actor, platform, team, role }, resolveTeam) {
  if (!["medical", "performance"].includes(role) || actor?.role !== role || actor.playerOnly
    || actor.status !== "active" || !isUuid(actor.id) || !platform?.ok || platform.actor?.id !== actor.id
    || platform.actor.status !== "active" || platform.actor.role !== role || !isUuid(team?.id)
    || !isUuid(team.organizationId) || team.status !== "active") return null;
  const teams = platform.scope?.teams?.filter(row => row.id === team.id && row.organizationId === team.organizationId
    && row.status === "active") ?? [];
  const memberships = platform.scope?.memberships?.filter(row => row.relationship === "staff" && row.role === role
    && row.organizationId === team.organizationId && membershipCoversTeam(row, teams[0])) ?? [];
  if (teams.length !== 1 || !memberships.length) return null;
  const scope = await resolveTeam({ ...platform, scope: { ...platform.scope, memberships, teams } },
    role === "medical" ? "read" : "write");
  return scope?.teamId === team.id && scope.organizationId === team.organizationId
    && scope.actor?.id === actor.id && scope.actor.role === role && (role === "medical" || scope.canEdit)
    && matchesPerformancePlayerHistoryTeam(platform, scope) ? scope : null;
}

async function planReviews(date, { readRecord, availability = readLeaderboardAvailabilitySources }) {
  const result = await availability({ readAppStateRecord: readRecord });
  if (!result?.ok) return null;
  const { createMedicalPlanSelectors } = await import("../../src/modules/medical/medical-plan-selectors.mjs");
  const { selectActivePerformanceProfiles } = await import("../../src/modules/performance/performance-squad-roster.mjs");
  const active = new Set(selectActivePerformanceProfiles(result.playerProfilesState).map(player => player.id));
  const { getMedicalPlanReviewState } = createMedicalPlanSelectors({ isMedicalDateValue: isWellnessDay });
  const due = (result.medicalState?.injuryPlans ?? []).filter(plan =>
    active.has(plan?.playerId) && !plan.archivedAt && !plan.deletedAt && !plan.archived_at && !plan.deleted_at
    && isWellnessDay(plan.endDate) && plan.endDate >= date && isWellnessDay(plan.reviewDate)
    && ["due", "overdue"].includes(getMedicalPlanReviewState(plan, date).key));
  return due.length ? { kind: "rtp-review", count: due.length, date: due.map(row => row.reviewDate).sort()[0] } : null;
}

async function medical(scope, date, deps) {
  const { rpc = callCheckinRpc, readRows, loadQueue = readReportQueue } = deps;
  // Match the Medical inbox's two permission checks before accessing the report queue.
  const [, page] = await Promise.all([
    readMedicalWellnessPolicy(scope, rpc),
    rpc("read_medical_wellness_alert_groups", { ...scopeFields(scope), p_offset: 0 }),
  ]);
  if (page?.lastDay !== date || !isWellnessDay(page.firstDay) || !Array.isArray(page.groups)
    || page.groups.length > 12) throw unavailable();
  const [queue, plans] = await Promise.all([loadQueue(scope, date, readRows), planReviews(date, deps).catch(() => null)]);
  const fresh = queue.filter(entry => entry.state === "new");
  const due = queue.filter(entry => entry.state === "follow-up" && isWellnessDay(entry.due) && entry.due <= date);
  return [
    fresh.length && { kind: "body-medical", count: fresh.length, date },
    due.length && { kind: "medical-followup", count: due.length, date: due.map(row => row.due).sort()[0] },
    plans,
  ].filter(Boolean);
}

// Only count reports among today's authorized player check-ins. A single
// presence query avoids reading body maps or issuing a request per athlete.
async function performanceBodies(scope, date, submitted, readRows = fetchRows) {
  if (!submitted.size) return null;
  const result = await readRows("performance_player_daily_wellness", {
    select: "player_id", organization_id: "eq." + scope.organizationId, team_id: "eq." + scope.teamId,
    day: "eq." + date, "body_report->>mode": "eq.reported", limit: "1000",
  }, { fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(8000) }) });
  if (!result.ok || !Array.isArray(result.rows) || result.rows.length >= 1000) throw unavailable();
  const players = new Set(result.rows.map(row => row.player_id).filter(id => submitted.has(id)));
  return players.size ? { kind: "body-performance", count: players.size, date } : null;
}

function latestTraining(view, sources, date, now) {
  const training = sources.activities.filter(activity => activity.date === date && activity.type === "training"
    && Number.isFinite(scheduledRpeOpening(activity)) && scheduledRpeOpening(activity) <= now
    // Untimed sessions open at midnight in FS Player. Wait for actual responses.
    && (activity.time || view.rpe.some(row => row.activityId === activity.id && Number.isInteger(row.rating))));
  return training.sort((a, b) => (b.time || "").localeCompare(a.time || ""))[0];
}

function missingRatings(view, activity, linked) {
  // Follow Performance's session review denominator: assigned plus automatically eligible.
  const automatic = view.activities.find(row => row.id === activity.id)?.autoRpe;
  const ratings = new Map(view.rpe.filter(row => row.activityId === activity.id)
    .map(row => [row.playerId, row.rating]));
  if (automatic) for (const id of linked) if (!ratings.has(id)) ratings.set(id, null);
  const count = [...ratings.values()].filter(value => !Number.isInteger(value)).length;
  return count ? { kind: "rpe-missing", count, total: ratings.size, date: activity.date } : null;
}

async function sessionLoad(scope, week, sources, activity, { rpc = callCheckinRpc, readGps = readPublishedGpsWeek }) {
  const gps = await readWeekGpsActuals(readGps, scope, week, sources);
  if (gps.status !== "ready" || gps.sample) return null;
  const rows = gps.rows.filter(row => row.activityId === activity.id && row.comparable.includes("distance"));
  if (rows.length < 2) return null;
  const records = await rpc("read_performance_load_records", {
    ...scopeFields(scope), p_subject_keys: rows.map(row => "player:" + row.playerId), p_activity_ids: [activity.id],
  });
  if (!Array.isArray(records)) throw unavailable();
  const { createLoadPlanDraft } = await import("../../src/modules/performance/performance-load-plan.mjs");
  const { createSessionComparison } = await import("../../src/modules/performance/performance-session-review-data.mjs");
  const actuals = new Map(rows.map(row => [row.playerId, row]));
  const comparison = createSessionComparison(sources.players, activity.id, { key: "distance" },
    createLoadPlanDraft({ records }).getTargets, { getActual: id => actuals.get(id) });
  if (comparison.count < 2 || !(comparison.plan > 0)) return null;
  const value = Math.round((comparison.actual / comparison.plan - 1) * 100);
  return value > 0 ? { kind: "session-load", count: comparison.count, date: activity.date, value } : null;
}

async function performance(scope, input, deps) {
  const { now, date } = input;
  const { rpc = callCheckinRpc, readSources = readPerformanceSources, participation = participationNotice } = deps;
  const day = new Date(date + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  const week = day.toISOString().slice(0, 10);
  const sources = await readSources(week, checkinWeekEnd(week));
  const { payload: view, status } = await handleStaffCheckins({ scope, week, sources, write: false },
    { rpc, now: () => new Date(now) });
  if (status === 403) return [];
  if (!view.ok) throw unavailable();
  const linked = new Set(view.linkedPlayerIds);
  const submitted = new Set(view.wellness
    .filter(row => row.date === date && row.source === "player").map(row => row.playerId));
  const complete = linked.size && [...linked].every(id => submitted.has(id));
  const training = latestTraining(view, sources, date, now);
  const [body, load, changes] = await Promise.all([
    performanceBodies(scope, date, submitted, deps.readRows),
    training ? sessionLoad(scope, week, sources, training, deps).catch(() => null) : null,
    participation(input, deps).catch(() => null),
  ]);
  return [body, training && missingRatings(view, training, linked), load, changes,
    complete && { kind: "wellness-complete", count: linked.size, total: linked.size, date },
  ].filter(Boolean);
}

async function healthNotices(input, deps = {}) {
  if (!isWellnessDay(input.date) || !Number.isFinite(input.now)) return [];
  const scope = await resolveScope(input, deps.resolveTeam ?? resolvePerformanceTeam);
  if (!scope) return [];
  try {
    return input.role === "medical" ? await medical(scope, input.date, deps) : await performance(scope, input, deps);
  } catch (error) {
    if (error?.code === "42501") return [];
    throw unavailable();
  }
}

module.exports = { healthNotices };
