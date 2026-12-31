import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import notices from "../api/_lib/nutrition-notices.js";
import nutritionPush from "../apps/player/server/nutrition-notification-status.cjs";

const playerId = "d40e552e-451e-48c8-bf59-000000000001";
const rosterId = "test-player";
const now = "2026-12-30T17:00:00.000Z";
const since = "2026-12-30T16:10:00.000Z";
const secret = "e".repeat(64);
const env = { VERCEL_ENV: "production", PLAYER_RPE_REMINDER_SECRET: secret };
const binding = {
  user_id: playerId, player_id: rosterId, linked_at: since, revoked_at: null, demo_until: null,
  organization_id: "d40e552e-451e-48c8-bf59-000000000002", team_id: "d40e552e-451e-48c8-bf59-000000000003",
};
const date = "2027-01-04";
const share = { playerId, noticeId: "9-0", kind: "personal", date, publishedAt: "2026-12-30T16:30:00.000Z" };
const row = { ...share, rosterId, text: "private" };
const key = rosterId + "/" + date;
const live = [{ 1: ["12:00", "Club", "Private meal", "", "", ""] }, {}, {}, {}, {}, {}, {}];
const state = { version: 9, data: { p: {}, plans: { [key]: { live } } } };

test("a multi-week publication and a reply produce distinct dated notices without any private text", () => {
  const range = [date, "2027-01-17"];
  const chat = Array.from({ length: 99 }, () => ({ type: "Adjustment", n: date, text: "Private request" }));
  const before = { ...state, data: { plans: { [key]: { live, chat } } } };
  const plans = {
    [key]: { live, range, chat: [...chat, { type: "Reply", n: "2027-01-06", text: "Private reply" }] },
    [rosterId + "/2027-01-11"]: { live, range },
  };
  const log = notices.noticeLog(before, { plans });
  assert.deepEqual(log.map(n => [n.id, n.player, n.kind, n.date]), [
    ["9-1", rosterId, "messages", "2027-01-06"], ["9-0", rosterId, "personal", "2027-01-11"],
  ]);
  assert.equal(log[0].publishedAt, new Date(log[1].publishedAt).toISOString());
  assert.doesNotMatch(JSON.stringify(log), /Private/);
  assert.deepEqual(notices.noticeLog({ version: 10, data: { plans }, noticeLog: log }, { plans }), log);
});

test("a multi-week link targets a changed meal or the first remaining meal after a removal", () => {
  const range = ["2026-12-14", "2027-01-31"];
  const plans = { [key]: { live: [{}, {}, live[0], {}, structuredClone(live[0]), {}, {}], range } };
  assert.equal(notices.noticeLog({ version: 1, data: { plans: {} } }, { plans })[0].date, "2027-01-06");
  const after = structuredClone(plans);
  after[key].live[4][1][0] = "18:00";
  const before = { version: 2, data: { plans } };
  assert.equal(notices.noticeLog(before, { plans: after })[0].date, "2027-01-08");
  after[key].live[4] = {};
  assert.equal(notices.noticeLog(before, { plans: after })[0].date, "2027-01-06");
});

test("no historical, draft, receipt, menu-only change, withdrawal or unchanged full-week plan is stamped", () => {
  const history = [{ id: "1-0", kind: "messages", date, player: rosterId }];
  const changed = structuredClone(live);
  changed[0][1][0] = "13:00";
  for (const plan of [{ live, draft: changed }, { live, ack: true }, { live, range: [date, "2027-01-10"] }, {}]) {
    const log = notices.noticeLog({ ...state, noticeLog: history }, { plans: { [key]: plan }, p: { [date]: { m: live[0] } } });
    assert.ok(log.every(n => !Object.hasOwn(n, "publishedAt")));
    assert.deepEqual(log.at(-1), history[0]);
  }
  const updated = notices.noticeLog(state, { plans: { [key]: { live: changed } } });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].kind, "personal");
  assert.ok(updated[0].publishedAt);
});

function setup({ rows = [row], links = [binding], roster = [{ id: rosterId }], ...options } = {}) {
  const reads = [];
  const handler = nutritionPush.createNutritionNotificationStatus({
    env, config: () => true, now: () => new Date(now),
    rpc: async (name, args) => { reads.push({ name, args }); return rows; },
    queryRows: async (table, query) => { reads.push({ table, query }); return { ok: true, payload: links }; },
    readRoster: async () => { reads.push("roster"); return roster; },
    ...options,
  });
  return { reads, handler };
}

async function request(handler, { method = "POST", auth = "Bearer " + secret, body = { since, playerIds: [playerId] } } = {}) {
  const req = Object.assign(Readable.from([JSON.stringify(body)]), {
    method, headers: { authorization: auth, "content-type": "application/json" },
  });
  const res = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

test("only the production dispatcher can read a recent, bounded list of subscriptions", async () => {
  const { handler, reads } = setup();
  const preview = setup({ env: { ...env, VERCEL_ENV: "preview" } });
  assert.equal((await request(handler, { method: "GET" })).status, 405);
  assert.equal((await request(handler, { auth: "Bearer invalid" })).status, 401);
  assert.equal((await request(preview.handler)).status, 401);
  assert.equal((await request(handler, { body: { since, playerIds: [playerId, playerId] } })).status, 400);
  assert.equal((await request(handler, { body: { since: "2026-12-30T15:59:59.999Z", playerIds: [playerId] } })).status, 400);
  assert.deepEqual([...reads, ...preview.reads], []);
});

test("delivers both event types once, even in the same millisecond, without roster IDs or private text", async () => {
  const reply = { ...share, kind: "messages", noticeId: "9-1" };
  const { handler, reads } = setup({ rows: [row, row, { ...reply, rosterId }] });
  assert.deepEqual(await request(handler), { status: 200, body: { ok: true, shares: [share, reply] } });
  assert.deepEqual(reads[0], {
    name: "recent_nutrition_notifications", args: { p_users: [playerId], p_since: since, p_until: now },
  });
  assert.equal(reads[1].table, "performance_player_accounts");
  assert.equal(reads[1].query.get("revoked_at"), "is.null");
  assert.equal(reads[1].query.get("demo_until"), "is.null");
});

test("rejects inactive, ambiguous, mismatched or stale bindings and invalid events", async () => {
  const invalidRows = [{ playerId: binding.team_id }, { rosterId: "other" }, { kind: "weekly" },
    { noticeId: "private" }, { date: "2027-02-31" }, { publishedAt: null },
    { publishedAt: "2026-12-30T16:09:59.999Z" }, { publishedAt: "2026-12-30T17:00:00.001Z" }];
  for (const options of [
    { roster: [] }, { links: [binding, binding] }, { links: [{ ...binding, revoked_at: now }] },
    { links: [{ ...binding, linked_at: now }] }, { links: [{ ...binding, demo_until: now }] },
    { links: [{ ...binding, team_id: null }] }, { rows: invalidRows.map(change => ({ ...row, ...change })) },
  ]) {
    assert.deepEqual(await request(setup(options).handler), { status: 200, body: { ok: true, shares: [] } });
  }
});

test("an empty poll skips other reads, and upstream errors stay private", async () => {
  const { handler, reads } = setup({ rows: [] });
  assert.deepEqual((await request(handler)).body.shares, []);
  assert.equal(reads.length, 1);
  const failed = await request(setup({ rpc: async () => { throw new Error("sensitive backend details"); } }).handler);
  assert.equal(failed.status, 503);
  assert.doesNotMatch(JSON.stringify(failed.body), /sensitive/);
  const many = Array.from({ length: 241 }, (_, i) => ({ ...row, noticeId: "12-" + i }));
  assert.equal((await request(setup({ rows: many }).handler)).body.shares.length, 240);
});
