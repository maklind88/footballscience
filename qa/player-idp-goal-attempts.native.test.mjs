import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import playerApp from "../api/player-app.js";
import goalAttempts from "../apps/player/server/idp-goal-attempts.cjs";
import attemptsContract from "../api/_lib/idp-goal-attempts.js";

const actor = { id: "862f973d-d19b-40ae-bf98-2f71aeb1f762", role: "guest", status: "active", playerOnly: true };
const playerId = "fixture-bound-player";
const goalId = "862f973d-d19b-40ae-bf98-2f71aeb1f763";
const entryId = "862f973d-d19b-40ae-bf98-2f71aeb1f764";
const input = { goalId, entryId, sessionDate: "2026-12-01", attempts: 3, revision: 0 };
const progress = {
  goalId, target: 10, total: 3, weekStart: "2026-11-30", weekEnd: "2026-12-06",
  minDate: "2026-11-30", maxDate: "2026-12-01", canLog: true,
  entries: [{ id: entryId, sessionDate: input.sessionDate, attempts: 3, revision: 1 }],
};
const url = "/api/player-app?operation=idp-goal-attempts";

async function invoke(handler, method, body, requestUrl = url) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method, url: requestUrl, headers: { authorization: "Bearer synthetic", "content-type": "application/json" },
  });
  const headers = {};
  const res = {
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(value) { this.body = JSON.parse(value); },
  };
  await handler(req, res);
  assert.equal(headers["cache-control"], "private, no-store");
  return { status: res.statusCode, body: res.body };
}

function handler(options = {}) {
  return goalAttempts.createPlayerGoalAttemptsHandler({
    config: () => true,
    bind: async () => ({ actor, playerId }),
    readRoster: async () => [{ id: playerId }],
    rpc: () => assert.fail("Unexpected database operation"),
    ...options,
  });
}

test("player progress and saves use the bound identity and return the same goal's allowlisted progress", async () => {
  const operations = [];
  const hiddenProgress = { ...progress, playerId: "private", entries: [{ ...progress.entries[0], authorId: actor.id }] };
  const runtime = handler({ rpc: async (name, fields) => {
    operations.push({ name, fields });
    return name === "read_player_idp_goal_attempts" ? [hiddenProgress] : { state: "saved", progress: hiddenProgress };
  } });
  assert.deepEqual(await invoke(runtime, "GET"), { status: 200, body: { ok: true, progress: [progress] } });
  assert.deepEqual(await invoke(runtime, "POST", input), { status: 200, body: { ok: true, progress } });
  const binding = { p_user_id: actor.id, p_player_id: playerId };
  assert.deepEqual(operations, [
    { name: "read_player_idp_goal_attempts", fields: binding },
    { name: "save_player_idp_goal_attempts", fields: {
      ...binding, p_goal_id: goalId, p_entry_id: entryId, p_session_date: input.sessionDate, p_attempts: 3, p_revision: 0,
    } },
  ]);
});

test("attempt logging rejects practice accounts, out-of-scope selectors, and malformed counts or dates", async () => {
  for (const body of [{ ...input, attempts: -1 }, { ...input, attempts: 1.5 }, { ...input, attempts: 1000 },
    { ...input, sessionDate: "2026-02-30" }, { ...input, playerId: "another" }, { ...input, goalId: [goalId] }]) {
    assert.equal((await invoke(handler(), "POST", body)).status, 400);
  }
  const practice = handler({ bind: async () => ({ actor, playerId, demo: true }) });
  assert.equal((await invoke(practice, "POST", input)).status, 403);
  assert.deepEqual((await invoke(practice, "GET")).body.progress, []);
  assert.equal((await invoke(handler({ readRoster: async () => [] }), "GET")).status, 403);
  assert.equal((await invoke(playerApp, "GET", undefined, `${url}&playerId=another`)).status, 400);
  assert.equal((await invoke(handler({ rpc: async () => ({ state: "conflict" }) }), "POST", input)).status, 409);
});

test("Staff reads the normalized progress only after resolving the active coaching scope", async () => {
  const staff = { ...actor, playerOnly: false, role: "coach" };
  const team = { organizationId: "org", teamId: "team" };
  let calls = 0;
  const options = {
    readScope: async (value) => { assert.equal(value, staff); return { ok: true }; },
    resolveTeam: async () => team,
    rpc: async (name, fields) => {
      calls += 1;
      assert.equal(name, "read_staff_idp_goal_attempts");
      assert.deepEqual(fields, { p_actor_id: staff.id, p_organization_id: team.organizationId, p_team_id: team.teamId, p_player_id: playerId });
      return [progress];
    },
  };
  assert.deepEqual(await attemptsContract.readStaffPlayerGoalAttempts(actor, playerId, options), []);
  assert.deepEqual(await attemptsContract.readStaffPlayerGoalAttempts(staff, playerId, options), [progress]);
  assert.equal(calls, 1);
});
