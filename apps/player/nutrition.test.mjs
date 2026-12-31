import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { playerNutrition } from "../../api/_lib/nutrition-player.js";
import playerApp from "../../api/player-app.js";
import nutrition from "./server/nutrition.cjs";
import access from "./server/player-access.cjs";

const base = "/api/player-app?operation=nutrition";
const week = "2026-12-28";
const path = base + "&week=" + week;
const playerId = "fixture-player";
const actor = { id: "01070eaf-f871-41e6-aaf1-a78106a5c932", role: "guest", playerOnly: true, status: "active" };
const link = { player_id: playerId, team_id: "a877e0a9-4465-49c9-907a-7cb457b36d98", organization_id: "aec66cd2-facc-4744-b388-15b25556c72c" };
const ack = { action: "ack", date: week, version: "v1" };

async function invoke(handler, url = path, body, options = {}) {
  const method = body ? "POST" : "GET";
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
    method, url, headers: { authorization: "Bearer fixture", "content-type": "application/json" }, ...options,
  });
  const headers = {};
  const res = {
    setHeader(key, value) { headers[key.toLowerCase()] = value; },
    end(raw) { this.json = JSON.parse(raw); },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.json, headers };
}

function setup({ identity = actor, binding = { playerId }, rows = [link], response, dependencies } = {}) {
  const calls = [];
  const handler = nutrition.createNutritionHandler({
    config: () => ({}),
    bind: (auth) => access.readBoundPlayer(auth, {
      readActor: async token => token === "Bearer fixture" ? identity : null,
      rpc: async () => binding,
    }),
    readRows: async (table, params) => {
      assert.equal(table, "performance_player_accounts");
      assert.equal(params.user_id, "eq." + actor.id);
      assert.equal(params.revoked_at, "is.null");
      assert.equal(params.demo_until, "is.null");
      return { ok: true, rows };
    },
    service: async input => {
      calls.push(input);
      if (dependencies) return playerNutrition(input, dependencies);
      return response ?? { status: 200, body: { ok: true, week, days: [], plan: null, awayDate: "" } };
    },
  });
  return { handler, calls };
}

test("Nutrition requires a unique active non-practice player link on both read and write", async () => {
  for (const [options, expected] of [
    [{ identity: null }, 401],
    [{ identity: { ...actor, role: "coach" } }, 403],
    [{ identity: { ...actor, playerOnly: false } }, 403],
    [{ identity: { ...actor, status: "inactive" } }, 403],
    [{ binding: { playerId: "performance-qa-" + actor.id, demo: true } }, 403],
    [{ binding: null }, 403],
    [{ rows: [] }, 403],
    [{ rows: [link, link] }, 403],
    [{ rows: [{ ...link, player_id: "someone-else" }] }, 403],
    [{ rows: [{ ...link, team_id: null }] }, 403],
  ]) {
    const { handler, calls } = setup(options);
    for (const result of [await invoke(handler), await invoke(handler, base, { week, change: ack })]) {
      assert.equal(result.status, expected);
      assert.equal(result.headers["cache-control"], "private, no-store");
      assert.equal(result.body.ok, false);
    }
    assert.deepEqual(calls, []);
  }
});

test("Nutrition rejects client selectors in both API paths, envelopes and nested actions", async () => {
  const { handler, calls } = setup();
  for (const suffix of ["&playerId=another", "&teamId=wrong", "&week=2026-12-21", "&demo=true"]) {
    const invalid = await invoke(playerApp, path + suffix);
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers["x-football-science-player-api"], "1");
    assert.equal((await invoke(handler, "/api/nutrition?week=" + week + suffix)).status, 400);
  }
  for (const body of [
    { week, change: ack, playerId: "another" }, { week, change: { ...ack, actorId: actor.id } },
    { week, change: { ...ack, teamId: link.team_id } }, { week }, { week, change: [] }, { change: ack },
  ]) assert.equal((await invoke(handler, base, body)).status, 400);
  assert.equal((await invoke(handler, path, { week, change: ack })).status, 400);
  assert.equal((await invoke(handler, base, { week, change: { ...ack, text: "a".repeat(5000) } })).status, 413);
  assert.equal((await invoke(playerApp, path, null, { method: "PATCH" })).status, 405);
  assert.equal((await invoke(playerApp, base, {}, { headers: { "content-type": "text/plain" } })).status, 415);
  assert.deepEqual(calls, []);
});

test("Nutrition forwards only the verified account scope and versioned feedback", async () => {
  const { handler, calls } = setup();
  const scope = { actorId: actor.id, playerId, teamId: link.team_id, organizationId: link.organization_id, week };
  for (const url of [path, "/api/nutrition?week=" + week]) {
    const result = await invoke(handler, url);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, week, days: [], plan: null, awayDate: "" });
    assert.deepEqual(calls.pop(), { ...scope, change: undefined });
  }
  for (const action of ["ack", "question", "adjustment"]) {
    const change = { ...ack, action, ...(action !== "ack" && { text: "When do we leave?" }) };
    const result = await invoke(handler, base, { week, change });
    assert.equal(result.status, 200);
    assert.deepEqual(calls.pop(), { ...scope, change });
  }
  const conflict = { status: 409, body: { ok: false, reason: "Publication changed." } };
  const result = await invoke(setup({ response: conflict }).handler, base, { week, change: ack });
  assert.equal(result.status, 409);
  assert.deepEqual(result.body, conflict.body);
});

test("the bound route projects only published club slots and that active player's own overrides", async () => {
  const version = "27eca45c-2045-4115-bb19-00719b5c1184";
  const live = Array.from({ length: 7 }, () => ({}));
  live[0][1] = ["12:30", "Restaurant", "Vegetable bowl", "Collect at reception", "Small", "Pasta"];
  const state = {
    week, actorId: actor.id, playerId, teamId: link.team_id,
    p: { [week]: { c: 1, md: false, game: false, a: ["Team note", "Detail"], m: {
      0: ["07:30", "Hotel", "Breakfast buffet", ""], 1: ["12:00", "Restaurant", "Team lunch", ""],
    } } },
    plan: { live, version, ack: false, chat: [{ type: "Reply", n: week, text: "All set." }], draft: "private draft" },
    otherPlayer: { name: "other player" }, d: { [week]: "unpublished club meal" },
  };
  let roster = [{ id: playerId }];
  const actions = [];
  const { handler } = setup({ dependencies: {
    readRoster: async () => roster,
    rpc: async (name, params) => {
      assert.equal(name, "nutrition_player_week_status");
      assert.equal(params.p_actor, actor.id);
      assert.equal(params.p_player, playerId);
      assert.equal(params.p_team, link.team_id);
      assert.equal(params.p_org, link.organization_id);
      if (params.p_change) actions.push(params.p_change);
      return state;
    },
  } });
  const first = await invoke(handler);
  assert.equal(first.status, 200);
  assert.equal(first.body.days.length, 7);
  assert.deepEqual(first.body.days[0].meals.map(m => [m.title, m.personal]), [["Breakfast buffet", false], ["Vegetable bowl", true]]);
  assert.deepEqual(first.body.plan.messages, [{ type: "Reply", date: week, text: "All set." }]);
  assert.doesNotMatch(JSON.stringify(first.body), /private draft|other player|unpublished club meal|Team lunch/);

  const change = { action: "question", version, date: week, text: "What time is lunch?" };
  assert.equal((await invoke(handler, base, { week, change })).status, 200);
  assert.deepEqual(actions, [change]);
  state.plan = null;
  const team = await invoke(handler);
  assert.equal(team.body.plan, null);
  assert.deepEqual(team.body.days[0].meals.map(m => m.title), ["Breakfast buffet", "Team lunch"]);
  assert.doesNotMatch(JSON.stringify(team.body), /Vegetable bowl|All set/);
  assert.equal((await invoke(handler, base, { week, change })).status, 409);
  roster = [];
  assert.equal((await invoke(handler)).status, 403);
  assert.equal((await invoke(handler, base, { week, change })).status, 403);
  assert.deepEqual(actions, [change]);
});
