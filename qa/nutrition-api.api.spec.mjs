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

test("the authorized Staff bell is scoped to active players and never returns meal or message text", async () => {
  const query = "?view=updates&teamId=" + teamId;
  const row = { playerId, week, date: week, number: 2, text: "hidden" };
  const rpc = async (name, args) => {
    if (name !== "nutrition_staff_updates" || args.p_team !== teamId || args.p_actor !== actor.id || args.p_role !== actor.role) {
      throw Error("Incorrect lookup");
    }
    return { ...state(), rows: [row, { ...row, playerId: "player-B" }] };
  };
  expect(await invoke({ query, rpc })).toEqual({ status: 200, body: {
    ok: true, actorId: actor.id, teamId, version: 0, rows: [{ id: week + "/" + playerId + "/2", week, playerId, date: week }],
  } });
  expect((await invoke({ query, rpc, body: state() })).status).toBe(400);
  expect((await invoke({ query, rpc, user: { ...actor, role: "player" } })).status).toBe(403);
  expect((await invoke({ query, rpc: async () => ({ ...state(), teamId: randomUUID(), rows: [] }) })).status).toBe(403);
  expect((await invoke({ query, rpc: async () => ({ ...state(), rows: [{ ...row, date: "2027-01-11" }] }) })).status).toBe(503);
});

test("player status is available on later reads and receipt suppresses the update badge", async () => {
  const version = randomUUID(), chat = [{ type: "Adjustment", n: week, text: "Move snack" }];
  for (const ack of [false, true]) {
    const rpc = async name => name === "nutrition_player_week_status" && { ...player,
      plan: { version, ack, chat, live: live(), updated: true, updatedThrough: 1, draft: "hidden" } };
    const { status, body } = await playerNutrition(player, { rpc, readRoster });
    expect(status).toBe(200);
    expect(body.plan.updatedThrough).toBe(1);
    expect(body.plan.updated).toBe(ack ? undefined : true);
    expect(body.plan).not.toHaveProperty("draft");
  }
});

test("Only the addressed question is answered and only the latest published changes reach its player", async () => {
  const chat = [
    { type: "Question", text: "Breakfast?", n: week },
    { type: "Question", text: "Lunch?", n: week },
    { type: "Reply", text: "Hotel.", n: week, replyTo: 1 },
    { type: "Adjustment", text: "Earlier?", n: week },
    { type: "Reply", text: "Kitchen closed.", n: week, replyTo: 3, declined: true },
  ];
  const plan = { version: randomUUID(), live: live(), chat, updated: true, ack: false, draft: "secret",
    changes: [{ offset: 0, slot: 1, beforeTime: "11:45" }, { offset: 1, slot: 3, beforeTime: "19:30" }] };
  const rpc = async () => ({ ...player, plan, resolved: [3] });
  const { body } = await playerNutrition(player, { rpc, readRoster });
  expect(body.messages[0].answered).toBe(false);
  expect(body.messages[1].answered).toBe(true);
  expect(body.messages[2].replyTo).toBe(1);
  expect(body.messages[3]).toMatchObject({ resolved: true, declined: true });
  expect(body.plan.changes).toEqual([
    { date: week, type: "Lunch", title: "Dinner", time: "12:15", beforeTime: "11:45" },
    { date: "2027-01-05", type: "Dinner", beforeTime: "19:30", removed: true },
  ]);
  expect(JSON.stringify(body)).not.toContain("secret");
  plan.ack = true;
  expect((await playerNutrition(player, { rpc, readRoster })).body.plan.changes).toBeUndefined();
  chat.push({ type: "Reply", text: "Pickup arranged.", n: week, replyTo: 3 });
  expect((await playerNutrition(player, { rpc, readRoster })).body.messages[3]).not.toHaveProperty("declined");
  for (const bad of [-1, 2, "0", 9]) {
    chat[2].replyTo = bad;
    expect((await playerNutrition(player, { rpc, readRoster })).status).toBe(503);
  }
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

test("a team menu question requires a published meal, never a personal plan or a receipt", async () => {
  const conversation = [];
  const rpc = async (_, { p_change }) => {
    if (p_change) conversation.push({ type: "Question", n: week, text: p_change.text });
    return { ...player, ...document(), conversation, focus: ["Travel", "Meet by the bus."], notices: [
      { id: "2-1", kind: "personal", player: "wrong", date: week, title: "Hidden" },
      { id: "2-2", kind: "weekly", date: week, title: "Week shared", notes: "Hidden" },
    ] };
  };
  const run = fields => playerNutrition({ ...player, change: { version: "menu", action: "question",
    date: week, text: "Lunch · Where?", ...fields } }, { rpc, readRoster });
  expect((await run({ action: "ack" })).status).toBe(400);
  expect((await run({ action: "adjustment" })).status).toBe(400);
  expect((await run({ date: "2027-01-05" })).status).toBe(409);
  const { status, body } = await run({});
  expect(status).toBe(200);
  expect(body.plan).toBeNull();
  expect(body.focus[0]).toBe("Travel");
  expect(body.messages).toEqual([{ date: week, text: "Lunch · Where?", type: "Question", answered: false }]);
  expect(body.notifications).toEqual([{ id: "2-2", kind: "weekly", date: week, title: "Week shared" }]);
  expect(JSON.stringify(body)).not.toContain("Hidden");
});

test("only the server creates scoped notices and staff can answer a menu-only player", async () => {
  const chat = [{ n: week, text: "Where?", type: "Question" }];
  const initial = { ...state(), data: { ...document(), plans: { [key]: { chat, pending: true } } } };
  let persisted;
  const rpc = async (_, args) => {
    if (!args.p_document) return initial;
    persisted = args.p_document;
    return { ...initial, version: 1, data: persisted };
  };
  const body = structuredClone(initial);
  body.data.plans[key] = { chat: [...structuredClone(chat), { n: week, text: "Reception", type: "Reply" }] };
  body.data.p[week].m[1][0] = "13:15";
  expect((await invoke({ rpc, body: { ...body, data: { ...body.data, noticeLog: [] } } })).status).toBe(422);
  const result = await invoke({ rpc, body });
  expect(result.status).toBe(200);
  expect(result.body.data).not.toHaveProperty("noticeLog");
  expect(persisted.noticeLog.map(n => n.kind)).toEqual(["messages", "updates"]);
  expect(persisted.noticeLog[0].player).toBe(playerId);
  expect(persisted.noticeLog[1]).not.toHaveProperty("player");
  expect(JSON.stringify(persisted.noticeLog)).not.toContain("Reception");
  body.data.plans[key].chat[0].text = "Changed";
  expect((await invoke({ rpc, body })).status).toBe(422);
});

test("private profiles reject unknown players, missing sources and out-of-period meals", async () => {
  const profile = { diet: "", focus: "", alternative: "", allergy: "Example", notes: "", review: "", source: "Player" };
  const save = patch => invoke({ body: { ...state(), data: { ...document(), ...patch } } });
  expect((await save({ profiles: { outsider: profile } })).status).toBe(422);
  expect((await save({ profiles: { [playerId]: { ...profile, source: "" } } })).status).toBe(422);
  expect((await save({ plans: { [key]: { live: live(), range: ["2027-01-05", "2027-01-09"] } } })).status).toBe(422);
});
