import assert from "node:assert/strict";
import test from "node:test";
import playerApp from "../api/player-app.js";
import sharing from "../api/_lib/idp-player-sharing.js";
import exerciseSeen from "../apps/player/server/idp-exercise-seen.cjs";

const asId = (index) => `8ae70b2e-0d45-439b-b6a4-${String(index).padStart(12, "0")}`;
const [exercise, otherExercise, goalId, userId, coachId, orgId, teamId] = Array.from({ length: 7 }, (_, index) => asId(index));
const route = "/api/player-app?operation=idp-exercise-seen";
const playerId = "exercise-player";
const player = { id: userId, role: "guest", playerOnly: true };
const coach = { id: coachId, role: "coach", status: "active" };
const seen = [{ id: exercise, revision: 2 }];
const now = "2026-12-04T22:40:00.123456+00:00";

async function invoke(handler, { method = "POST", body = { seen }, url = route } = {}) {
  const req = { method, url, headers: { authorization: "Bearer fixture", "content-type": "application/json" },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)); } };
  const headers = new Map();
  let payload;
  const res = { setHeader: (name, value) => headers.set(name.toLowerCase(), value), end: (data) => { payload = JSON.parse(data); } };
  await handler(req, res);
  return { status: res.statusCode, headers, payload };
}

test("exercise receipts require the authorized roster account and exact publication revision", async () => {
  const calls = [];
  const handler = (overrides = {}) => exerciseSeen.createExerciseSeenHandler({
    config: () => true, bind: async () => ({ actor: player, playerId }), readRoster: async () => [{ id: playerId }],
    rpc: async (name, fields) => { calls.push({ name, fields }); return true; }, ...overrides,
  });
  const response = await invoke(handler());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(response.payload, { ok: true });
  assert.deepEqual(calls, [{ name: "mark_player_idp_exercises_seen", fields: { p_user_id: userId, p_player_id: playerId, p_seen: seen } }]);
  assert.equal((await invoke(handler({ readRoster: async () => [] }))).status, 403);
  assert.equal((await invoke(handler({ bind: async () => ({ actor: player, playerId, demo: true }) }))).status, 403);
  assert.equal((await invoke(handler({ bind: async () => ({ status: 401 }) }))).status, 401);
  assert.equal((await invoke(handler(), { body: { seen, playerId } })).status, 400);
  assert.equal((await invoke(handler(), { body: { seen: [{ id: exercise, revision: "2" }] } })).status, 400);
  assert.equal((await invoke(handler(), { body: { seen: [{ id: exercise, revision: 2, seenAt: now }] } })).status, 400);
  assert.equal((await invoke(playerApp, { method: "GET" })).status, 405);
  assert.equal((await invoke(playerApp, { url: `${route}&playerId=other` })).status, 400);
  assert.equal(calls.length, 1);
});

function staffRead({ id = null, unavailable = false, stale = false } = {}) {
  const query = new URLSearchParams({ playerId });
  if (id) { query.set("id", id); query.set("kind", "exercise"); }
  const status = { kind: "exercise", id: exercise, visible: true, published: true, revision: 2, publishedSourceVersion: 1 };
  const goal = { ...status, kind: "goal", id: goalId };
  return sharing.handleIdpPlayerSharing({ actor: coach, query, body: null }, {
    readScope: async () => ({ ok: true }), resolveTeam: async () => ({ organizationId: orgId, teamId }),
    rpc: async (method, args) => {
      const scope = { p_actor_id: coachId, p_organization_id: orgId, p_team_id: teamId, p_player_id: playerId };
      if (method === "manage_idp_player_sharing") return { state: "ready", items: [goal, status] };
      if (method === "manage_idp_player_exercise_sharing") return { state: "ready", item: { ...status, sourceVersion: 1, title: "Turn" } };
      if (method === "read_staff_idp_goal_views") return [{ id: goal.id, revision: 2, seenAt: now }];
      assert.equal(method, "read_staff_idp_exercise_statuses");
      assert.deepEqual(args, { ...scope, p_source_id: id });
      if (unavailable) throw new Error("Missing status function");
      return [{ ...status, revision: stale ? 3 : 2, playerSeenAt: now, boardState: { internal: "not part of status" } },
        { ...status, id: otherExercise, playerSeenAt: null }];
    },
  });
}

test("coach batch includes lightweight independent exercise state and exact receipts", async () => {
  const result = await staffRead();
  assert.equal(result.status, 200);
  assert.equal(result.payload.sharing.items.length, 3);
  const [goal, known, unseen] = result.payload.sharing.items;
  assert.equal(goal.playerSeenAt, now);
  assert.equal(known.playerSeenAt, now);
  assert.equal(unseen.playerSeenAt, null);
  assert.equal(Object.hasOwn(known, "boardState"), false);
  assert.equal(Object.hasOwn(result.payload.sharing, "unavailableKinds"), false);

  const unavailable = await staffRead({ unavailable: true });
  assert.equal(unavailable.status, 200);
  assert.deepEqual(unavailable.payload.sharing, { items: [goal], unavailableKinds: ["exercise"] });
  assert.equal((await staffRead({ id: exercise })).payload.sharing.item.playerSeenAt, now);
  assert.equal(Object.hasOwn((await staffRead({ id: exercise, stale: true })).payload.sharing.item, "playerSeenAt"), false);
});
