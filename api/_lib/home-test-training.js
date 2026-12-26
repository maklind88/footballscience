const { enforceApiPermission } = require("./platform-security.js");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const { readAppStateRecord, writeAppStateRecord } = require("./app-state-records-database.js");
const { fetchRows } = require("./leaderboard-database.js");
const { isUuid } = require("./leaderboard-contract.js");
const { playerDay } = require("../../apps/player/server/player-access.cjs");
const { createPractice } = require("./home-test-practice.js");
const { projectPrivatePlan } = require("./player-home-plan.js");

const route = "/api/performance-load-plan";
const roles = new Set(["admin", "club-admin", "team-admin", "performance"]);
const moduleId = "performance-room";
const keyFor = teamId => "fs-player-test-training-v1:" + teamId;
const denied = "This test requires an active club test account and Performance access.";

// The existing isolated test-account registry has at most one entry per team.
// Neither a name nor a player selected by a client can authorize a publication.
async function testAccount({ organizationId, teamId }, readRows) {
  if (!isUuid(organizationId) || !isUuid(teamId)) return null;
  const filters = { organization_id: "eq." + organizationId, team_id: "eq." + teamId, limit: "2" };
  const result = await readRows("performance_gps_test_accounts", {
    ...filters, select: "player_id,user_id,recipient_linked_at",
  });
  if (!result.ok) throw new Error("Test registry unavailable.");
  const [test] = result.rows;
  if (result.rows.length !== 1 || !isUuid(test.user_id) || typeof test.player_id !== "string" || !test.player_id
      || !Number.isFinite(Date.parse(test.recipient_linked_at))) return null;
  const accounts = await readRows("performance_player_accounts", {
    ...filters, select: "player_id,linked_at", user_id: "eq." + test.user_id,
    revoked_at: "is.null", demo_until: "is.null",
  });
  if (!accounts.ok || accounts.rows.length !== 1 || accounts.rows[0].player_id !== test.player_id ||
      accounts.rows[0].linked_at !== test.recipient_linked_at) return null;
  return test;
}

async function readPublication({ organizationId, teamId }, date, readRecord) {
  const key = keyFor(teamId);
  const { ok, entry } = await readRecord(key, organizationId);
  if (!ok || (entry && (entry.key !== key || entry.organizationId !== organizationId || entry.moduleId !== moduleId
    || !Number.isSafeInteger(entry.revision) || entry.revision < 1))) throw new Error("Invalid private training.");
  const saved = entry && !entry.removed ? JSON.parse(entry.value) : null;
  return { revision: entry?.revision ?? 0, training: saved?.date === date ? saved : null };
}

function sameRecipient(training, test) {
  return !!test && training?.userId === test.user_id && training.playerId === test.player_id
    && training.linkedAt === test.recipient_linked_at;
}

async function handleHomeTestTraining(req, res, { actor, params, readScope, resolveTeam, rpc, store = {} }) {
  const { readRows = fetchRows, readRecord = readAppStateRecord, writeRecord = writeAppStateRecord,
    now = () => new Date() } = store;
  const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
  const conflict = () => fail(409, "The test or date changed. Reload before sharing.");
  const write = req.method === "POST";
  if (!write && req.method !== "GET") return fail(405, "Method not allowed.");
  if (params.size !== 1) return fail(400, "Invalid test request.");
  try {
    const platform = await readScope(actor);
    const scope = platform.ok && await resolveTeam(platform, "write");
    if (!scope?.canEdit || !roles.has(scope.actor.role) || scope.actor.id !== actor.id) return fail(403, denied);
    if (!enforceApiPermission(req, res, { route, actor: scope.actor, requireAuth: true }).ok) return;
    const date = playerDay(now());
    const body = write ? await parseJsonBody(req, { maxBytes: 256 }) : null;
    if (write && (!["share", "withdraw"].includes(body?.action) || !Number.isSafeInteger(body.revision)
        || typeof body.date !== "string" || Object.keys(body).length !== 3)) return fail(400, "Invalid test request.");
    if (write && body.date !== date) return conflict();

    // Eligibility read only. No report metrics or report date are sent to this RPC.
    const allowed = await rpc("access_performance_gps_test_report", {
      p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId,
    });
    if (allowed?.eligible !== true) return fail(403, denied);
    const test = await testAccount(scope, readRows);
    if (!test) return fail(403, denied);
    let { revision, training } = await readPublication(scope, date, readRecord);
    let shared = sameRecipient(training, test);
    const practice = shared ? training.practice : createPractice(date);
    if (write) {
      const publish = body.action === "share";
      if (body.revision !== revision || shared === publish || date !== playerDay(now())) return conflict();
      if (publish && !(await projectPrivatePlan(practice))?.blocks?.length) throw new Error("Invalid training.");
      const value = publish ? JSON.stringify({ date, userId: test.user_id, playerId: test.player_id,
        linkedAt: test.recipient_linked_at, practice }) : "";
      const result = await writeRecord({
        organizationId: scope.organizationId, key: keyFor(scope.teamId), moduleId, mergePolicy: "replace",
        revision: revision + 1, removed: !publish, value, updatedBy: actor.id,
      }, revision);
      if (result.conflict) return conflict();
      if (!result.ok || result.entry?.revision !== revision + 1 || result.entry?.value !== value ||
          result.entry.removed !== !publish) throw new Error("Private save failed.");
      revision++;
      shared = publish;
    }
    return sendJson(res, 200, { ok: true, date, revision, shared, time: practice.event.time,
      blocks: practice.session.blocks.map(({ title, minutes }) => ({ title, minutes })) });
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE" || error instanceof SyntaxError) return fail(400, "Invalid test request.");
    return fail(503, "Test training is temporarily unavailable.");
  }
}

async function readHomeTestTraining({ scope, actorId, playerId, today, readRows, readRecord = readAppStateRecord }) {
  const { training } = await readPublication(scope, today, readRecord);
  if (!training || training.userId !== actorId || training.playerId !== playerId) return null;
  const test = await testAccount(scope, readRows);
  if (!sameRecipient(training, test)) return null;
  const { practice } = training;
  if (practice?.event?.date !== today || practice.event.id !== "test-training-" + today || practice.event.test !== true) return null;
  const plan = await projectPrivatePlan(practice);
  if (!plan?.blocks?.length) return null;
  return { type: "training", title: "Test training", time: practice.event.time, test: true, plan };
}

module.exports = { handleHomeTestTraining, readHomeTestTraining, testAccount };
