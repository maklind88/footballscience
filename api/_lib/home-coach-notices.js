const { verifyCoach } = require("./home-coach-access.js");
const { resolvePerformanceTeam, readPerformanceRoster } = require("./performance-load-sources.js");
const { buildTeamParams, selectRows } = require("./idp-database-core.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { isWellnessDay } = require("./wellness-body-report.cjs");
const { participationNotice } = require("./home-coach-participation.js");

const idp = { organizationId: "club-ncc", teamId: "team-ncc-first" };
const unavailable = () => new Error("Coach notifications unavailable.");

// Mirror FS Player's assigned-coach delivery rules. Only request identifiers
// and review dates. The database keeps the feedback text and the read receipts.
async function assigned(actor, { readProfiles = selectRows, readRoster = readPerformanceRoster,
  readIdpRoster = () => readRoster(undefined, { squadOnly: true }) }) {
  const params = buildTeamParams(idp);
  params.set("select", "player_id,primary_owner_id,idp_focuses(player_id,review_date,status)");
  params.set("primary_owner_id", "ilike." + actor.id);
  params.set("deleted_at", "is.null");
  params.set("status", "neq.archived");
  params.set("idp_focuses.organization_id", "eq." + idp.organizationId);
  params.set("idp_focuses.team_id", "eq." + idp.teamId);
  params.set("idp_focuses.deleted_at", "is.null");
  params.set("idp_focuses.completed_at", "is.null");
  params.set("limit", "81");
  const result = await readProfiles("idp_profiles", params);
  if (!result?.ok || !Array.isArray(result.payload) || result.payload.length > 80) throw unavailable();
  if (!result.payload.length) return [];
  const eligible = new Set((await readIdpRoster())
    .filter(player => !["none", "archived"].includes(player.idp?.status)).map(player => player.id));
  return result.payload.filter(row => row.primary_owner_id?.toLowerCase() === actor.id.toLowerCase()
    && eligible.has(row.player_id) && row.player_id.length <= 160);
}

// Home only needs the next unanswered proposal per assigned player. IDP owns
// the session window, proposal eligibility and any decisions already made.
async function trainingRows(input, players, deps) {
  if (!["idp", "schedule", "player-profiles"].every(key => input.canView?.(key))) return [];
  const list = deps.listPendingIdpBoard || require("./idp-training.js").listPendingIdpBoard;
  const proposals = await list(input, [...players]);
  const next = new Map();
  const byStart = (a, b) => a.date.localeCompare(b.date) || (a.time || "24:00").localeCompare(b.time || "24:00");
  for (const { playerId, date, time, activityId, endMs } of proposals) {
    if (!players.has(playerId) || !isWellnessDay(date) || !activityId) continue;
    if (Number.isFinite(endMs) ? endMs <= input.now : date < input.date) continue;
    if (Number.isFinite(endMs)) input.onTrainingEnd?.(endMs);
    const prior = next.get(playerId);
    if (prior && byStart(prior, { date, time }) <= 0) continue;
    next.set(playerId, { kind: "idp-training", playerId, date, time, revision: activityId });
  }
  return [...next.values()].sort(byStart);
}

async function playerNotices(input, deps) {
  const { actor, team, date } = input;
  const profiles = await assigned(actor, deps);
  if (!profiles.length) return [];
  const { activeFocusStatuses } = await import("../../src/modules/idp/domain/idp-focus-selection.mjs");
  const players = new Set(), due = new Set();
  for (const profile of profiles) {
    if (players.has(profile.player_id) || !Array.isArray(profile.idp_focuses)) throw unavailable();
    players.add(profile.player_id);
    if (profile.idp_focuses.some(focus => focus.player_id === profile.player_id
      && activeFocusStatuses.includes(focus.status) && isWellnessDay(focus.review_date)
      && focus.review_date <= date)) due.add(profile.player_id);
  }
  // The read-only status RPC accepts one player. Bound concurrency and never
  // request the squad's full message history or write seen IDs from Home.
  const ids = players.values();
  const rpc = deps.rpc ?? callCheckinRpc;
  const unread = [];
  async function check() {
    for (const playerId of ids) {
      const pending = await rpc("staff_player_idp_feedback_has_unread", {
        p_actor_id: actor.id, p_organization_id: team.organizationId,
        p_team_id: team.id, p_player_id: playerId, p_seen_ids: null,
      });
      if (typeof pending !== "boolean") throw unavailable();
      if (pending) unread.push(playerId);
    }
  }
  const [feedback, training] = await Promise.allSettled([
    // The scheduled reminder job has a separate, permission-checked feedback
    // outbox. It never needs to poll each player's unread state as well.
    deps.skipFeedback === true ? [] : Promise.all(Array.from({ length: Math.min(4, players.size) }, check)),
    trainingRows(input, players, deps),
  ]);
  const rows = [
    feedback.status === "fulfilled" && unread.length && { kind: "reflections", count: unread.length,
      ...(deps.includeFeedbackLinks && { playerIds: unread.sort() }) },
    feedback.status === "fulfilled" && due.size && { kind: "idp-reviews", count: due.size },
    ...(training.value || []),
  ].filter(Boolean);
  if (!rows.length && [feedback, training].some(result => result.status === "rejected")) throw unavailable();
  return rows;
}

async function coachNotices(input, deps = {}) {
  if (!isWellnessDay(input.date) || !Number.isFinite(input.now)) return [];
  if (!(await verifyCoach(input, deps.resolveTeam ?? resolvePerformanceTeam))) return [];
  const [idpResult, participation] = await Promise.allSettled([
    playerNotices(input, deps), (deps.participation ?? participationNotice)(input, deps),
  ]);
  const result = [...(idpResult.value || []), participation.value].filter(Boolean);
  if (!result.length && [idpResult, participation].some(source => source.status === "rejected")) throw unavailable();
  return result;
}

module.exports = { coachNotices };
