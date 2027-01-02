import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import developmentPush from "../apps/player/server/development-notification-status.cjs";

const { createDevelopmentNotificationStatus } = developmentPush;
const uuid = (n) => `d40e552e-451e-48c8-bf59-${String(n).padStart(12, "0")}`;
const [playerId, otherId, focusId, secondaryId, organizationId, teamId] = [1, 2, 3, 4, 5, 6].map(uuid);
const rosterId = "test-player";
const now = "2026-12-04T17:00:00.000Z";
const since = "2026-12-04T16:10:00.000Z";
const publishedAt = "2026-12-04T16:30:00.000Z";
const secret = "b".repeat(64);
const env = { VERCEL_ENV: "production", PLAYER_RPE_REMINDER_SECRET: secret };
const structured = "idp_player_shared_items";
const legacy = "idp_player_publications";
const accounts = "performance_player_accounts";
const binding = {
  user_id: playerId, player_id: rosterId, organization_id: organizationId, team_id: teamId,
  linked_at: "2026-12-03T17:00:00.000Z", revoked_at: null, demo_until: null,
};
const shared = { id: focusId, title: "Private focus", publishedAt: "2026-12-04T11:30:00-05:00" };
const modules = {
  playerId: rosterId, gps: [],
  developmentSharing: { focus: shared, focuses: [shared], goals: [{ title: "Private goal" }] },
};

function setup({ links = [binding], structuredRows = [{ player_id: rosterId }], legacyRows = [],
  roster = [{ id: rosterId }], playerModules = modules, failedTable, ...options } = {}) {
  const reads = [];
  const tables = { [accounts]: links, [structured]: structuredRows, [legacy]: legacyRows };
  const handler = createDevelopmentNotificationStatus({
    readReplies: async () => [],
    env, config: () => true, now: () => new Date(now),
    queryRows: async (table, query) => {
      reads.push({ table, query });
      assert.ok(Object.hasOwn(tables, table));
      return table === failedTable ? { ok: false, reason: "private backend details" } : { ok: true, payload: tables[table] };
    },
    readRoster: async () => { reads.push("roster"); return roster; },
    rpc: async (name, fields) => { reads.push({ name, fields }); return playerModules; },
    ...options,
  });
  return { handler, reads };
}

async function request(handler, { auth = `Bearer ${secret}`, body = { since, playerIds: [playerId] } } = {}) {
  const req = Object.assign(Readable.from([JSON.stringify(body)]), {
    method: "POST", headers: { authorization: auth, "content-type": "application/json" },
  });
  const res = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

test("only the latest scoped Leadership reply reaches the bound player, without its text", async () => {
  const latest = { playerId, goalId:focusId, publishedAt:now, kind:"leadership-reply" };
  const readReplies = async () => [{...latest, message:"private"}, {...latest,playerId:otherId}, {...latest,publishedAt:since}];
  const { handler } = setup({ readReplies });
  assert.deepEqual((await request(handler)).body.shares,[latest]);
  assert.deepEqual((await request(setup({ readReplies, roster:[] }).handler)).body.shares,[]);
  assert.deepEqual((await request(setup({ readReplies, structuredRows:[] }).handler)).body.shares,[latest]);
});

test("shares only the newest visible focus with a canonical UTC timestamp, regardless of card order", async () => {
  const { handler, reads } = setup({
    playerModules: {
      ...modules,
      developmentSharing: { focus: shared, focuses: [shared, { ...shared, id: secondaryId, publishedAt: since }] },
    },
  });
  const { status, body } = await request(handler);
  assert.equal(status, 200);
  assert.deepEqual(body, { ok: true, shares: [{ playerId, publishedAt }] });
  assert.deepEqual(reads.at(-1), {
    name: "read_courage_player_profile_modules", fields: { p_user_id: playerId, p_week: null },
  });
  const query = reads.find((read) => read?.table === structured).query;
  assert.equal(query.get("organization_id"), `eq.${organizationId}`);
  assert.equal(query.get("team_id"), `eq.${teamId}`);
  assert.equal(query.get("player_id"), 'in.("test-player")');
  assert.equal(query.get("select"), "player_id");
  assert.equal(query.get("kind"), "eq.focus");
  assert.equal(query.get("published"), "eq.true");
  assert.deepEqual(query.getAll("published_at"), [`gte.${since}`, `lte.${now}`]);
});

test("an old main focus does not suppress a newly shared secondary focus or a later Leadership reply", async () => {
  const main = { ...shared, focusLevel: "main", publishedAt: "2026-12-04T13:00:00Z" };
  const secondary = { ...shared, id: secondaryId, focusLevel: "secondary" };
  const playerModules = { ...modules, developmentSharing: { focus: main, focuses: [main, secondary] } };
  const reply = { playerId, goalId: uuid(7), kind: "leadership-reply", publishedAt: now };
  for (const [replies, expected] of [
    [[], { playerId, publishedAt }],
    [[{ ...reply, publishedAt: since }], { playerId, publishedAt }],
    [[reply], reply],
  ]) {
    const { handler } = setup({ playerModules, readReplies: async () => replies });
    assert.deepEqual((await request(handler)).body, { ok: true, shares: [expected] });
  }
});

test("the newest eligible publication wins even with a future or malformed sibling", async () => {
  for (const invalid of ["2026-12-04T17:00:01Z", "not-a-date"]) {
    const focuses = [
      { ...shared, publishedAt: since },
      { ...shared, id: secondaryId, publishedAt: invalid },
      { ...shared, id: uuid(8) },
    ];
    const { handler } = setup({ playerModules: { ...modules, developmentSharing: { focuses } } });
    assert.deepEqual((await request(handler)).body.shares, [{ playerId, publishedAt }]);
  }
});

test("supports the legitimate legacy bell fallback and suppresses it after structured sharing starts", async () => {
  const development = { focus: "Legacy focus", nextStep: "Test next step", publishedAt };
  const legacyInput = { structuredRows: [], legacyRows: [{ player_id: rosterId }] };
  const visible = setup({ ...legacyInput, playerModules: { ...modules, development, developmentSharing: { useLegacyFocus: true } } });
  assert.deepEqual((await request(visible.handler)).body.shares, [{ playerId, publishedAt }]);
  const hidden = setup({ ...legacyInput, playerModules: { ...modules, development, developmentSharing: { useLegacyFocus: false } } });
  assert.deepEqual((await request(hidden.handler)).body.shares, []);
});

test("never pushes unauthorised, withdrawn, stale, or hidden focuses", async (t) => {
  const old = { ...shared, publishedAt: "2026-12-04T13:00:00Z" };
  for (const [label, options, expectedCalls] of [
    ["revoked link", { links: [{ ...binding, revoked_at: publishedAt }] }, 0],
    ["practice link", { links: [{ ...binding, demo_until: now }] }, 0],
    ["unrequested player", { links: [{ ...binding, user_id: otherId }] }, 0],
    ["not in squad", { roster: [] }, 0],
    ["no recently published focus", { structuredRows: [] }, 0],
    ["other subject publication", { structuredRows: [{ player_id: "someone-else" }] }, 0],
    ["focus withdrawn from profile", { playerModules: { ...modules, developmentSharing: null } }, 1],
    ["mismatched profile", { playerModules: { ...modules, playerId: "another-player" } }, 1],
    ["published before account was linked", { links: [{ ...binding, linked_at: now }] }, 1],
    ["empty visible list overrides stale primary", { playerModules: {
      ...modules, developmentSharing: { focus: shared, focuses: [] },
    } }, 1],
    ["withdrawn secondary absent from current profile", { playerModules: {
      ...modules, developmentSharing: { focus: old, focuses: [old] },
    } }, 1],
    ["secondary before the time window", { playerModules: {
      ...modules, developmentSharing: { focuses: [old, { ...old, id: secondaryId }] },
    } }, 1],
    ["invalid secondary filtered by the player projection", { playerModules: {
      ...modules, developmentSharing: { focuses: [old, { ...shared, id: secondaryId, title: " " }] },
    } }, 1],
  ]) await t.test(label, async () => {
    const { handler, reads } = setup(options);
    const { status, body } = await request(handler);
    assert.equal(status, 200);
    assert.deepEqual(body, { ok: true, shares: [] });
    assert.equal(reads.filter(read => read?.name).length, expectedCalls);
  });
});

test("requires the production dispatch credential, validates cutoff and masks upstream failures", async () => {
  const { handler, reads } = setup();
  assert.equal((await request(handler, { auth: "Bearer invalid" })).status, 401);
  const staging = setup({ env: { ...env, VERCEL_ENV: "preview" } });
  assert.equal((await request(staging.handler)).status, 401);
  assert.equal((await request(handler, { body: { since, playerIds: [playerId, playerId] } })).status, 400);
  assert.deepEqual(reads, []);
  const failed = await request(setup({ failedTable: structured }).handler);
  assert.equal(failed.status, 503);
  assert.doesNotMatch(JSON.stringify(failed.body), /private backend details/);
});
