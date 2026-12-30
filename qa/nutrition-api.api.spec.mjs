import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
const { createNutritionHandler } = require("../api/nutrition.js");
const { playerNutrition } = require("../api/_lib/nutrition-player.js");
const { hasModulePermission } = require("../src/core/permission-matrix.cjs");
const actor = { id: randomUUID(), role: "performance", appMetadataRole: "performance", status: "active" };
const teamId = randomUUID(), week = "2027-01-04", playerId = "player-A";
const player = { actorId: randomUUID(), organizationId: randomUUID(), playerId, teamId, week };
const readRoster = async () => [{ id: playerId, name: "Player A", number: "12" }];
const key = playerId + "/" + week;
const lunch = ["12:00", "Club", "Rice bowl", "Vegetables"];
const published = { c: 0, md: false, game: false, m: { 1: lunch }, a: ["Today", "Read more"] };
const document = () => ({ d: {}, p: { [week]: published }, plans: {}, foods: [], saved: [], b: null, t: {} });
const live = () => [{ 1: ["12:15", "Hotel", "Dinner", "Note", "Portion", "Option"] }, {}, {}, {}, {}, {}, {}];
const state = () => ({ actorId: actor.id, teamId, version: 0, data: document() });

async function invoke({ user = actor, query = "", body, rpc, roster = readRoster } = {}) {
  const handler = createNutritionHandler({
    readActor: async (_, options) => options.fresh ? user : null,
    rpc: rpc || (async () => state()), readRoster: roster,
  });
  const req = { url: "/api/nutrition" + query, method: body ? "POST" : "GET", body,
    headers: { "content-type": "application/json", authorization: "Bearer test" }, socket: { remoteAddress: "192.0.2.40" } };
  const res = { setHeader(name, value) { this[name] = value; }, end(value) { this.body = JSON.parse(value); } };
  await handler(req, res);
  expect(res["Cache-Control"]).toContain("no-store");
  return { status: res.statusCode, body: res.body };
}

test("staff requires fresh role, unique assignment and matching team, even for admins", async () => {
  const deny = async () => { throw Object.assign(new Error("private"), { status: 403 }); };
  const admin = { ...actor, role: "admin", appMetadataRole: "admin" };
  expect((await invoke({ user: null })).status).toBe(401);
  for (const user of [actor, admin]) {
    expect(hasModulePermission(user, "nutrition", "read")).toBe(false);
    expect(hasModulePermission({ ...user, nutritionAssigned: true }, "nutrition", "delete")).toBe(false);
    expect(await invoke({ user, rpc: deny })).toEqual({ status: 403, body: { ok: false, reason: "Nutrition access unavailable." } });
    const access = await invoke({ user, query: "?view=access", roster: deny });
    expect(access).toEqual({ status: 200, body: { ok: true, actorId: actor.id, teamId } });
  }
  for (const override of [{ role: "coach" }, { appMetadataRole: "" }, { status: "inactive" }, { playerOnly: true }]) {
    expect((await invoke({ user: { ...actor, ...override } })).status).toBe(403);
  }
  expect((await invoke({ query: "?teamId=" + randomUUID() })).status).toBe(403);
  expect((await invoke({ query: "?view=access&actor=other" })).status).toBe(400);
  expect((await invoke({ rpc: async () => ({ ...state(), actorId: randomUUID() }) })).status).toBe(403);
});

test("staff cannot overwrite another version, forge responses, or publish outside the roster", async () => {
  expect((await invoke()).body.data.plans).toEqual({});
  for (const override of [{ actorId: randomUUID() }, { teamId: randomUUID() }]) {
    expect((await invoke({ body: { ...state(), ...override } })).status).toBe(403);
  }
  expect((await invoke({ body: { ...state(), version: 9 } })).status).toBe(409);
  for (const plans of [
    { [key]: { live: live(), ack: true } }, { [key]: { live: live().slice(1) } },
    { ["player-B/" + week]: { live: live() } },
    { [key]: { chat: [{ n: week, type: "Question", text: "Test" }] } },
  ]) {
    expect((await invoke({ body: { ...state(), data: { ...document(), plans } } })).status).toBe(422);
  }
  const data = document();
  data.plans[key] = { live: live(), chat: [] };
  const result = await invoke({ body: { ...state(), data }, rpc: async (_, args) =>
    args.p_expected === 0 ? { ...state(), version: 1, data: args.p_document } : state() });
  expect(result.status).toBe(200);
  expect(result.body.version).toBe(1);
  expect(result.body.data.plans[key]).toEqual({ live: live() });
});

test("a player without a plan receives only the published week, with no internal data", async () => {
  const rpc = async () => ({ ...player, ...document(), staff: "hidden", d: { secret: "draft" } });
  const { status, body } = await playerNutrition(player, { rpc, readRoster });
  expect(status).toBe(200);
  expect(body.plan).toBeNull();
  expect(body.days).toHaveLength(7);
  expect(body.days[0].meals[0]).toMatchObject({ personal: false, title: "Rice bowl" });
  expect(JSON.stringify(body)).not.toMatch(/hidden|draft|actorId|playerId|staff/);
  expect((await playerNutrition(player, { rpc, readRoster: async () => [] })).status).toBe(403);
  expect((await playerNutrition({ ...player, playerId: "player-B" }, { rpc, readRoster })).status).toBe(403);
  expect((await playerNutrition({ ...player, week: "2027-01-05" }, { rpc, readRoster })).status).toBe(400);
});

test("personal overrides, questions and receipts require the currently published plan", async () => {
  const version = randomUUID();
  let writes = 0;
  const rpc = async (_, args) => {
    if (args.p_change) writes++;
    return { ...player, ...document(), plan: { version, live: live(), draft: ["secret"], chat: [], ack: !!writes } };
  };
  const run = change => playerNutrition({ ...player, change }, { rpc, readRoster });
  const ack = { action: "ack", date: week, version };
  expect((await run({ ...ack, version: randomUUID() })).status).toBe(409);
  expect((await run({ ...ack, date: "2027-01-12" })).status).toBe(400);
  expect((await run({ ...ack, action: "question", text: " " })).status).toBe(400);
  const { status, body } = await run(ack);
  expect(status).toBe(200);
  expect(writes).toBe(1);
  expect(body.plan).toEqual({ version, ack: true, messages: [] });
  expect(body.days[0].meals).toHaveLength(1);
  expect(body.days[0].meals[0]).toMatchObject({ personal: true, title: "Dinner", portion: "Portion" });
});
