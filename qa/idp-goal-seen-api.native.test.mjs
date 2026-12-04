import assert from "node:assert/strict";
import test from "node:test";
import sharing from "../api/_lib/idp-player-sharing.js";
import playerApp from "../api/player-app.js";
import goalSeen from "../apps/player/server/idp-goal-seen.cjs";

const asId = (number) => `b9458d88-e869-49a4-8312-${String(number).padStart(12, "0")}`;
const [goal, unseenGoal, staleGoal, hiddenGoal, observation, playerAccount, coachAccount, organizationId, teamId] =
  Array.from({ length: 9 }, (_, index) => asId(index));
const playerId = "player-roster-id";
const player = { id: playerAccount, role: "guest", playerOnly: true, status: "active" };
const actor = { id: coachAccount, role: "coach", status: "active" };
const seenAt = "2026-12-03T13:57:06.123456+00:00";
const route = "/api/player-app?operation=idp-goal-seen";
const seen = [{ id: goal, revision: 3 }];
const body = { seen };

async function request(handler, { method = "POST", url = route, input = body, raw, authorization = "Bearer fixture" } = {}) {
  const headers = new Map();
  let payload;
  const req = { method, url, headers: { authorization, "content-type": "application/json" },
    async *[Symbol.asyncIterator]() { yield Buffer.from(raw ?? JSON.stringify(input)); } };
  const res = { setHeader: (name, value) => headers.set(name.toLowerCase(), value), end: (data) => { payload = JSON.parse(data); } };
  await handler(req, res);
  return { status: res.statusCode, headers, payload };
}

function createRoute(dependencies = {}) {
  return goalSeen.createGoalSeenHandler({
    config: () => ({ url: "https://example.invalid" }),
    bind: async (authorization) => authorization ? { actor: player, playerId } : { status: 401 },
    readRoster: async () => [{ id: playerId }],
    rpc: async () => assert.fail("Unverified or malformed requests must not write goal receipts."),
    ...dependencies,
  });
}

test("player goal receipts use the authenticated binding and exact payload", async () => {
  const handler = createRoute({ rpc: async (name, fields) => {
    assert.equal(name, "mark_player_idp_goals_seen");
    assert.deepEqual(fields, { p_user_id: player.id, p_player_id: playerId, p_seen: seen });
    return true;
  } });
  const recorded = await request(handler);
  assert.equal(recorded.status, 200);
  assert.equal(recorded.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(recorded.payload, { ok: true });
  assert.equal((await request(createRoute({ rpc: async () => null }))).status, 403);
  assert.equal((await request(createRoute({ rpc: async () => false }))).status, 503);
  assert.equal((await request(createRoute(), { authorization: "" })).status, 401);
  assert.equal((await request(createRoute({ bind: async () => ({ actor: player, playerId, demo: true }) }))).status, 403);
  assert.equal((await request(createRoute({ readRoster: async () => [{ id: "other-player" }] }))).status, 403);
});

test("only the receipt POST and bounded goal versions are accepted", async () => {
  const handler = createRoute();
  for (const input of [{ seen: [] }, { seen: Array(51).fill(seen[0]) }, { seen, playerId: "other" },
    { seen: [{ ...seen[0], seenAt }] }, { seen: [{ id: "broken", revision: 3 }] },
    { seen: [{ id: goal, revision: "3" }] }, { seen: [{ id: goal, revision: 2147483647 }] }]) {
    assert.equal((await request(handler, { input })).status, 400);
  }
  assert.equal((await request(handler, { raw: "x".repeat(8193) })).status, 413);
  const get = await request(playerApp, { method: "GET" });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("allow"), "POST");
  assert.equal((await request(playerApp, { url: `${route}&playerId=other` })).status, 400);
});

const visible = (id, kind = "goal") => ({ id, kind, visible: true, published: true, revision: 3 });
const sharingRows = [visible(goal), visible(unseenGoal), visible(staleGoal), { ...visible(hiddenGoal), visible: false },
  visible(observation, "observation")];
const goalViews = [{ id: goal, revision: 3, seenAt, reader: "private-reader" },
  { id: unseenGoal, revision: 3, seenAt: null }, { id: staleGoal, revision: 2, seenAt }, { id: hiddenGoal, revision: 3, seenAt }];

function staffDependencies(overrides) {
  return {
    readScope: async () => ({ ok: true }), resolveTeam: async () => ({ organizationId, teamId }),
    rpc: async (operation, params) => {
      if (operation === "manage_idp_player_sharing") {
        return params.p_source_id ? { state: "ready", item: sharingRows.find(({ id }) => id === params.p_source_id) }
          : { state: "ready", items: sharingRows };
      }
      assert.deepEqual(params, { p_actor_id: actor.id, p_organization_id: organizationId, p_team_id: teamId, p_player_id: playerId });
      if (operation === "read_staff_idp_observation_views") return [{ id: observation, revision: 3, seenAt }];
      assert.equal(operation, "read_staff_idp_goal_views");
      if (overrides?.failGoals) throw new Error("Migration not available");
      return goalViews;
    },
  };
}

test("staff goal views apply only to exact visible revisions in batch and detail", async () => {
  const query = new URLSearchParams({ playerId, organizationId: "foreign", teamId: "foreign" });
  const input = { actor, query, body: null };
  const result = await sharing.handleIdpPlayerSharing(input, staffDependencies());
  assert.equal(result.status, 200);
  const [seenGoal, knownUnseen, stale, hidden, seenObservation] = result.payload.sharing.items;
  assert.deepEqual(seenGoal, { ...sharingRows[0], playerSeenAt: seenAt });
  assert.deepEqual(knownUnseen, { ...sharingRows[1], playerSeenAt: null });
  assert.deepEqual(stale, sharingRows[2]);
  assert.deepEqual(hidden, sharingRows[3]);
  assert.deepEqual(seenObservation, { ...sharingRows[4], playerSeenAt: seenAt });

  const unavailable = await sharing.handleIdpPlayerSharing(input, staffDependencies({ failGoals: true }));
  assert.equal(unavailable.status, 200);
  assert.deepEqual(unavailable.payload.sharing.items, [...sharingRows.slice(0, 4), seenObservation]);

  const detail = (id) => sharing.handleIdpPlayerSharing({ ...input, query: new URLSearchParams({ playerId, id, kind: "goal" }) }, staffDependencies());
  assert.deepEqual((await detail(goal)).payload.sharing.item, seenGoal);
  assert.deepEqual((await detail(unseenGoal)).payload.sharing.item, knownUnseen);
  assert.equal((await sharing.handleIdpPlayerSharing({ ...input, actor: player }, staffDependencies())).status, 403);
});

test("Player App projection keeps valid revision and seen receipt without changing legacy goals", () => {
  const card = { id: goal, focusId: null, title: "Open your body", publishedAt: seenAt, isLeadership: true, dueOn: "2026-12-09" };
  const metadata = (changes = {}) => sharing.projectIdpPlayerSharing({ goals: [{ ...card, ...changes }] }).goals[0];
  const expected = { ...card, description: "" };
  assert.deepEqual(metadata(), expected);
  assert.deepEqual(metadata({ revision: 3, playerSeenAt: seenAt, readerId: playerAccount }), { ...expected, revision: 3, playerSeenAt: seenAt });
  assert.deepEqual(metadata({ revision: 3, playerSeenAt: null }), { ...expected, revision: 3, playerSeenAt: null });
  assert.deepEqual(metadata({ revision: 3, playerSeenAt: "2026-02-30T12:00:00Z" }), { ...expected, revision: 3 });
  assert.deepEqual(metadata({ playerSeenAt: seenAt }), expected);
});
