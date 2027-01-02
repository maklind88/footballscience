const { playerDay } = require("../../apps/player/server/player-access.cjs");
const { testAccount } = require("./home-test-training.js");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { callCheckinRpc, projectWellness } = require("./performance-checkins.js");
const { isWellnessDay } = require("./wellness-body-report.cjs");
const { accessAdmin } = require("./workspace-people.js");

// The team scope comes from resolvePerformanceTeam using verified active memberships.
// A platform admin must also be an admin of this exact Performance team.
function canViewWellnessTest(actor, scope) {
  return accessAdmin(actor) && isUuid(actor.id) && scope.canEdit === true &&
    scope.actor.id === actor.id && scope.actor.role === "admin" &&
    isUuid(scope.organizationId) && isUuid(scope.teamId);
}

function testRatings(rows, account, week, end) {
  const linkedDay = playerDay(Date.parse(account.recipient_linked_at));
  const dates = new Set(rows.map(row => row.date).filter(day =>
    isWellnessDay(day) && day >= week && day < end && day >= linkedDay));
  const entries = projectWellness(rows, new Set([account.player_id]), dates, { includePlayerResponses: true });
  const seen = new Set();
  return entries.filter(row => row.source === "player").map(row => {
    const { date, source, sleepQuality, stress, fatigue, soreness, wellnessScore, editedAt } = row;
    const score = [sleepQuality, stress, fatigue, soreness].reduce((sum, rating) => sum + Number(rating[0]), 0) / 4;
    if (seen.has(date) || wellnessScore !== score) throw new Error("Inconsistent test ratings.");
    seen.add(date);
    return { date, source, sleepQuality, stress, fatigue, soreness, wellnessScore, ...(editedAt ? { editedAt } : {}) };
  });
}

async function readWellnessTest({ actor, scope, week, end, readRoster, readRows = fetchRows, rpc = callCheckinRpc, reply, fail }) {
  const denied = () => fail(403, "Test Wellness is unavailable for this account.");
  if (!canViewWellnessTest(actor, scope)) return denied();
  if (!isWellnessDay(week) || !isWellnessDay(end)) return fail(400, "Choose a valid test week.");
  try {
    const account = await testAccount(scope, readRows);
    if (!account) return denied();
    const { isReportingPlayer, selectPerformanceSquadPlayers } = await import("../../src/modules/performance/performance-squad-roster.mjs");
    const squad = selectPerformanceSquadPlayers({ players: await readRoster() });
    const player = squad.find(({ id }) => id === account.player_id);
    if (!player || isReportingPlayer(player)) return denied();

    const data = await rpc("read_performance_player_checkins_with_sleep", {
      p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId,
      p_week: week, p_player_ids: [player.id], p_activity_ids: [],
    });
    if (!Array.isArray(data?.linkedPlayerIds) || data.linkedPlayerIds.length !== 1 || data.linkedPlayerIds[0] !== player.id) return denied();
    return reply(200, { ok: true, week, wellness: testRatings(data.wellness, account, week, end) });
  } catch (error) {
    return error?.code === "42501" ? denied() : fail(503, "Test Wellness is temporarily unavailable.");
  }
}

module.exports = { canViewWellnessTest, readWellnessTest };
