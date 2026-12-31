import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import nutrition from "../api/nutrition.js";
import { createNutritionClient } from "../src/modules/nutrition/api.mjs";
import { getContext, newWeek } from "../src/modules/nutrition/nutrition-state.mjs";
import { plansPage } from "../src/modules/nutrition/nutrition-plans.mjs";
import { prepareChange } from "../src/modules/nutrition/nutrition-actions.mjs";
import { personalAction } from "../src/modules/nutrition/nutrition-personal.mjs";

const actor = { id: randomUUID(), status: "active", role: "performance", appMetadataRole: "performance" };
const teamId = randomUUID(), id = randomUUID(), week = "2027-01-04";
const player = { id: "player/1", name: "Player", linked: true };
const key = player.id + "/" + week;
const live = newWeek();
live[0][1] = ["12:00", "Club", "Shared", "Notes", "Amount", "Alternative"];
const draft = structuredClone(live);
draft[0][1][2] = "Draft";
const data = { plans: { [key]: { live, draft } }, d: {}, p: {}, t: {}, b: null, foods: [], saved: [] };
const scope = { actorId: actor.id, teamId, version: 0 };
const archive = { action: "archive", playerId: player.id, week };
const row = { id, playerId: player.id, archivedOn: week, weeks: [week], notes: "never exposed" };

async function invoke(body, linked = true, archives = []) {
  const calls = [];
  const handler = nutrition.createNutritionHandler({
    readActor: async () => actor,
    readRoster: async () => [{ ...player, linked }],
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { ...scope, data, archives: args.p_archive ? [row] : archives };
    },
  });
  const req = { method: "POST", url: "/api/nutrition", headers: { authorization: "Bearer mock", "content-type": "application/json" },
    socket: { remoteAddress: "192.0.2.40" }, body };
  const res = { setHeader() {}, end(value) { this.payload = JSON.parse(value); } };
  await handler(req, res);
  return { calls, status: res.statusCode, payload: res.payload };
}

test("Nutrition archives only an existing live plan for the verified roster player", async () => {
  const { calls, payload, status } = await invoke({ ...scope, archive });
  assert.equal(status, 200);
  assert.deepEqual(calls[1], { name: "nutrition_staff_workspace",
    args: { p_actor: actor.id, p_role: actor.role, p_team: teamId, p_expected: 0, p_archive: archive } });
  assert.deepEqual(payload.roster[0].archives, [{ id, archivedOn: week, weeks: [week] }]);
  assert.equal((await invoke({ ...scope, archive, data })).status, 400);
  assert.equal((await invoke({ ...scope, archive: { ...archive, meals: [] } })).status, 400);
  assert.equal((await invoke({ ...scope, archive: { ...archive, week: "2027-01-11" } })).status, 422);
  assert.equal((await invoke({ ...scope, archive: { ...archive, playerId: "other" } })).status, 403);
  assert.equal((await invoke({ ...scope, archive }, false)).status, 403);
  assert.equal((await invoke({ ...scope, archive }, null)).status, 403);
  const revoke = { ...scope, archive: { ...archive, action: "revoke", id } };
  assert.equal((await invoke(revoke)).status, 422);
  assert.equal((await invoke(revoke, false, [row])).status, 200);
});

test("archive, revoke and End plan are different actions and archive sends no meal payload", async t => {
  const current = { ...player, archives: [row] };
  const ctx = getContext({ player: current, date: week, today: week, data, schedule: () => ({}), tab: "plans", roster: [current], temp: {} });
  const page = plansPage(ctx);
  assert.match(page, /End plan/);
  assert.match(page, /Archive plan/);
  assert.match(page, /Remove from player archive/);
  assert.doesNotMatch(plansPage({ ...ctx, player: { ...player, linked: false } }), /Archive plan/);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    if (options.body) requests.push(JSON.parse(options.body));
    return Response.json({ ok: true, ...scope, data, roster: [current], today: week });
  });
  const client = createNutritionClient({ ...scope, getAuthToken: () => "mock" });
  await client.reload();
  for (const action of ["archivePlan", "revokePlan"]) {
    const ready = { ...ctx, ...personalAction(ctx, action, id) };
    assert.match(plansPage(ready), /data-submit="(archivePlanYes|revokePlanYes)"/);
    const { next, op } = prepareChange(ready, action + "Yes", {});
    await client.save(next, op);
  }
  assert.deepEqual(requests, [{ ...scope, archive }, { ...scope, archive: { ...archive, action: "revoke", id } }]);
  assert.ok(data.plans[key].draft);
});
