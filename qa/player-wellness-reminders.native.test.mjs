import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import gateway from "../api/player-app.js";
import reminders from "../apps/player/server/wellness-reminders.cjs";

const uuid = n => "d40e552e-451e-48c8-bf59-" + String(n).padStart(12, "0");
const day = "2026-12-24";
const scope = { organization_id: uuid(110), team_id: uuid(111) };
const secret = "b".repeat(64);
const env = { VERCEL_ENV: "production", PLAYER_RPE_REMINDER_SECRET: secret };
const body = { day, playerIds: [uuid(1)] };
const link = n => ({
  ...scope, user_id: uuid(n), player_id: "player-" + n, linked_at: "2026-12-01T15:00:00Z", revoked_at: null, demo_until: null,
});
const submitted = { ...scope, player_id: "player-1", day };

function setup({ links = [link(1)], rows = [], roster = links.map(item => ({ id: item.player_id })), ...options } = {}) {
  const reads = [];
  const handler = reminders.createWellnessReminderStatus({
    env, config: () => true, now: () => new Date("2026-12-24T14:00:00Z"),
    queryRows: async (table, query) => {
      reads.push({ table, query: Object.fromEntries(query) });
      if (table === "performance_player_accounts") return { ok: true, payload: links };
      assert.equal(table, "performance_player_daily_wellness");
      return { ok: true, payload: rows };
    },
    readRoster: async () => { reads.push("roster"); return roster; },
    rpc: async (name, fields) => {
      reads.push({ name, fields });
      return { playerId: links.find(item => item.user_id === fields.p_user_id).player_id, demo: false };
    },
    ...options,
  });
  return { handler, reads };
}

async function request(handler, data = body, auth = "Bearer " + secret, method = "POST") {
  const req = Object.assign(Readable.from([JSON.stringify(data)]), {
    method, url: "/api/player-app?operation=wellness-reminder-status",
    headers: { authorization: auth, "content-type": "application/json" },
  });
  const headers = {};
  const res = { setHeader(name, value) { headers[name.toLowerCase()] = value; }, end(value) { this.body = JSON.parse(value); } };
  await handler(req, res);
  assert.equal(headers["cache-control"], "private, no-store");
  return { status: res.statusCode, body: res.body, headers };
}

test("only the production reminder service can request a current, distinct batch of up to 32 players", async () => {
  const get = await request(gateway, body, "", "GET");
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, "POST");
  const { handler, reads } = setup();
  for (const auth of ["", "Bearer bad", "Bearer " + "a".repeat(64)]) assert.equal((await request(handler, body, auth)).status, 401);
  for (const invalid of [{ ...env, VERCEL_ENV: "preview" }, { VERCEL_ENV: "production" }]) {
    const setupInvalid = setup({ env: invalid });
    assert.equal((await request(setupInvalid.handler)).status, 401);
    assert.deepEqual(setupInvalid.reads, []);
  }
  for (const data of [
    null, {}, { ...body, day: "2026-12-23" }, { ...body, day: "2026-12-26" }, { ...body, day: [day] },
    { ...body, teamId: uuid(1) }, { day, playerIds: [] }, { day, playerIds: [uuid(1), uuid(1)] },
    { day, playerIds: [uuid(1).toUpperCase()] }, { day, playerIds: [" " + uuid(1)] }, { day, playerIds: [null] },
    { day, playerIds: Array.from({ length: 33 }, (_, i) => uuid(i)) },
  ]) assert.equal((await request(handler, data)).status, 400);
  assert.equal((await request(handler, { ...body, text: "a".repeat(2048) })).status, 413);
  assert.deepEqual(reads, []);
});

test("a travelling player's next day is retryable only from New York midnight, including daylight time", async () => {
  for (const [utc, date] of [["2026-12-25T04:55:00Z", "2026-12-25"], ["2026-07-01T03:55:00Z", "2026-07-01"]]) {
    const { handler, reads } = setup({ now: () => new Date(utc) });
    const result = await request(handler, { ...body, day: date });
    assert.equal(result.status, 409);
    assert.equal(result.headers["retry-after"], "300");
    assert.equal(result.body.ok, false);
    assert.equal(result.body.players, undefined);
    assert.deepEqual(reads, []);
  }
  const times = ["2026-12-25T04:59:59Z", "2026-12-25T05:00:00Z"];
  const rolled = await request(setup({ now: () => new Date(times.shift()) }).handler);
  assert.equal(rolled.status, 400);
  assert.equal(rolled.body.players, undefined);
});

test("returns one boolean per account in request order from only today's scoped submission keys", async () => {
  const { handler, reads } = setup({ links: [link(1), link(2)], rows: [submitted] });
  const result = await request(handler, { day, playerIds: [uuid(2), uuid(3), uuid(1)] });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, players: [
    { id: uuid(2), due: true }, { id: uuid(3), due: false }, { id: uuid(1), due: false },
  ] });
  assert.equal(reads[0].query.user_id, "in.(" + [uuid(2), uuid(3), uuid(1)].join(",") + ")");
  assert.deepEqual(reads.slice(2, 4), [1, 2].map(n => ({
    name: "read_performance_player_portal", fields: { p_user_id: uuid(n), p_week: null },
  })));
  assert.deepEqual(reads.at(-1).query, {
    select: "organization_id,team_id,player_id,day", day: "eq." + day,
    organization_id: "eq." + scope.organization_id, team_id: "eq." + scope.team_id,
    player_id: 'in.("player-1","player-2")', limit: "2",
  });
});

test("inactive, mismatched, unlinked and non-squad players never trigger a daily check-in lookup", async () => {
  for (const options of [
    { links: [] }, { links: [link(2)] }, { links: [{ ...link(1), revoked_at: "2026-12-20T00:00:00Z" }] },
    { links: [{ ...link(1), demo_until: "2026-12-30T00:00:00Z" }] }, { links: [{ ...link(1), team_id: null }] },
    { roster: [] }, { rpc: async () => null }, { rpc: async () => ({ playerId: "player-1", demo: true }) },
    { rpc: async () => ({ playerId: "player-2", demo: false }) }, { rpc: async () => ({ playerId: "player-1" }) },
  ]) {
    const { handler, reads } = setup(options);
    assert.deepEqual((await request(handler)).body, { ok: true, players: [{ id: uuid(1), due: false }] });
    assert.equal(reads.some(read => read.table === "performance_player_daily_wellness"), false);
  }
});

test("malformed, ambiguous, cross-tenant and failed reads never become pending check-ins", async () => {
  for (const options of [
    { links: [link(1), link(1)] }, { rows: null }, { rows: {} }, { rows: [null] }, { rows: [submitted, submitted] },
    { rows: [{ ...submitted, organization_id: uuid(8) }] }, { rows: [{ ...submitted, team_id: uuid(8) }] },
    { rows: [{ ...submitted, player_id: "wrong-player" }] }, { rows: [{ ...submitted, day: "2026-12-23" }] },
    { rpc: async () => { throw new Error("private details"); } }, { config: () => null },
    { queryRows: async () => ({ ok: false, reason: "private details" }) },
  ]) {
    const result = await request(setup(options).handler);
    assert.equal(result.status, 503);
    assert.equal(result.body.players, undefined);
    assert.equal(result.body.ok, false);
    assert.doesNotMatch(JSON.stringify(result.body), /private details/);
  }
});
