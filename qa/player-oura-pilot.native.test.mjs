import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import gateway from "../api/player-app.js";
import oura from "../apps/player/server/oura-pilot.cjs";

const uuid = n => "a0000000-0000-4000-8000-" + String(n).padStart(12, "0");
const organizationId = uuid(1);
const teamId = uuid(2);
const playerId = "squad-test-id";
const player = { id: uuid(3), status: "active", role: "guest", playerOnly: true };
const linkTime = "2026-12-21T15:30:00+00:00";
const testRecipient = { player_id: playerId, user_id: player.id, recipient_linked_at: linkTime };
const expectedBinding = createHash("sha256")
  .update(JSON.stringify([organizationId, teamId, player.id, playerId, linkTime])).digest("hex");
const secret = "b".repeat(64);
const env = { VERCEL_ENV: "production", OURA_STAFF_RELAY_SECRET: secret, OURA_STAFF_APPROVED: "true" };
const sleep = { date: "2026-12-26", minutes: 475 };
const empty = { ok: true, sleep: null };
const notEligible = { ok: true, eligible: false };

function fixture({ role = "medical", actor = {}, profile = {}, membership = {}, team = {}, identity = {},
  active = true, registry = [testRecipient], linkedAt = linkTime, roster = [{ id: playerId }],
  teams = active ? [{ id: teamId, organization_id: organizationId }] : [],
  portal = { playerId, demo: false }, reply = { ok: true, sleep }, ...providers } = {}) {
  const staff = { id: uuid(4), role, appMetadataRole: role, status: "active", ...actor };
  const reads = [];
  const calls = [];
  const relays = [];
  const ok = rows => ({ ok: true, rows });
  const handlers = oura.createOuraHandlers({
    config: () => true, env, now: () => new Date("2026-12-27T04:59:59Z"),
    readActor: async token => ({ "Bearer player": player, "Bearer staff": staff })[token],
    readScope: async user => ({
      ok: true,
      actor: { ...user, bootstrapRole: role, profile: {
        userId: user.id, status: "active", primaryTeamId: teamId, primaryOrganizationId: organizationId, ...profile,
      }, ...identity },
      scope: {
        memberships: [{
          organizationId, role, relationship: "staff", acceptedAt: linkTime, status: "active",
          ...(role === "admin" ? { scope: "organization" } : { scope: "team", teamId }), ...membership,
        }],
        teams: [{ id: teamId, organizationId, status: "active", ...team }],
      },
    }),
    readRows: async (table, query) => {
      reads.push({ table, query });
      if (table === "platform_teams") return ok(teams);
      if (table === "performance_gps_test_accounts") return ok(registry);
      if (table === "performance_player_accounts") return ok([{
        player_id: playerId, team_id: teamId, organization_id: organizationId, linked_at: linkedAt,
      }]);
      throw new Error("Unexpected read");
    },
    rpc: async (...args) => { calls.push(args); return portal; },
    readRoster: async () => roster,
    fetchRelay: async (...args) => { relays.push(args); return Response.json(reply); },
    ...providers,
  });
  return { ...handlers, reads, calls, relays };
}

async function request(handler, auth = "staff", id = playerId, method = "GET", query = "", serverHeaders) {
  const headers = {};
  const req = { method, url: "/api/player-app?" + query, headers: serverHeaders ?? {
    authorization: "Bearer " + auth, cookie: "private", ...(id && { "x-fs-player-id": id }),
  } };
  const res = { setHeader(key, value) { headers[key] = value; }, end(json) { this.body = JSON.parse(json); } };
  await handler(req, res);
  assert.equal(headers["Cache-Control"], "private, no-store");
  return { status: res.statusCode, body: res.body, headers, lifecycle: res.__platformSecurityContext?.logLifecycle };
}

test("Oura operations are GET-only, reject extra or repeated query parameters and require authorization", async () => {
  for (const operation of ["oura-pilot", "oura-staff", "oura-background"]) {
    const param = "operation=" + operation;
    const post = await request(gateway, "", "", "POST", param);
    assert.equal(post.status, 405);
    assert.equal(post.headers.Allow, "GET");
    for (const extra of ["playerId=test", "teamId=test", "date=2026-12-26", param]) {
      const result = await request(gateway, "", "", "GET", param + "&" + extra);
      assert.equal(result.status, 400);
      assert.equal(result.lifecycle, false);
    }
  }
  const handlers = fixture();
  assert.equal((await request(handlers.pilot, "")).status, 401);
  assert.equal((await request(handlers.staff, "")).status, 401);
  assert.equal((await request(handlers.pilot, "staff")).status, 403);
  assert.equal((await request(handlers.staff, "player")).status, 403);
  assert.deepEqual(handlers.reads, []);
});

function backgroundCheck(handler, extra = {}) {
  return request(handler, "", "", "GET", "operation=oura-background", { authorization: "Bearer " + secret, ...extra });
}

test("a production worker receives only the current pilot binding without enabling Staff access", async () => {
  const { background, reads, calls, relays, staff } = fixture({ env: {
    VERCEL_ENV: "production", OURA_STAFF_RELAY_SECRET: secret,
  } });
  const result = await backgroundCheck(background);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, binding: expectedBinding });
  assert.deepEqual(reads[0], { table: "platform_teams", query: {
    select: "id,organization_id,platform_organizations!inner(id)",
    status: "eq.active", deleted_at: "is.null",
    "metadata->>legacyTeamId": "eq.team-north-carolina-courage",
    "platform_organizations.status": "eq.active",
    "platform_organizations.deleted_at": "is.null",
    "platform_organizations.metadata->>legacyOrganization": "eq.football-science-live",
    limit: "2",
  } });
  for (const { query } of reads.slice(1)) {
    assert.equal(query.organization_id, "eq." + organizationId);
    assert.equal(query.team_id, "eq." + teamId);
  }
  assert.deepEqual(calls, [["read_performance_player_portal", { p_user_id: player.id, p_week: null }]]);
  assert.deepEqual((await request(staff)).body, empty);
  assert.deepEqual(relays, []);
});

test("background access rejects browser requests, unrelated credentials and non-production before any reads", async () => {
  const denied = async (settings, headers) => {
    const { background, reads, calls, relays } = fixture({ env: settings });
    const result = await backgroundCheck(background, headers);
    assert.equal(result.status, 401);
    assert.deepEqual(result.body, { ok: false });
    assert.deepEqual([...reads, ...calls, ...relays], []);
  };
  for (const settings of [
    {}, { ...env, VERCEL_ENV: "preview" }, { ...env, OURA_STAFF_RELAY_SECRET: "test" },
    ...["PLAYER_SESSION_RELAY_SECRET", "PLAYER_RPE_REMINDER_SECRET", "OURA_TOKEN_KEY",
      "OURA_CLIENT_SECRET", "CRON_SECRET", "SUPABASE_SERVICE_ROLE_KEY"].map(name => ({ ...env, [name]: secret })),
  ]) await denied(settings);
  for (const headers of [
    { authorization: undefined }, { authorization: "Bearer player" }, { authorization: "Bearer " + "c".repeat(64) },
    { authorization: ["Bearer " + secret] }, { Authorization: "Bearer " + secret },
    { cookie: "" }, { Origin: "https://player.footballscience.xyz" }, { referer: "private" },
    { "sec-fetch-mode": "cors" }, { "sec-fetch-site": "same-origin" }, { "x-fs-player-id": playerId },
  ]) await denied(env, headers);
});

test("background lookup fails closed on a missing or ambiguous pilot and isolates new links", async () => {
  const team = { id: teamId, organization_id: organizationId };
  for (const options of [
    { active: false }, { teams: [team, team] }, { teams: [{ id: teamId }] },
    { registry: [] }, { registry: [testRecipient, testRecipient] }, { linkedAt: "2026-12-25T14:00:00Z" },
    { portal: null }, { portal: { playerId, demo: true } }, { portal: { playerId } },
    { portal: { playerId: "other", demo: false } }, { roster: [] }, { roster: [{ id: playerId }, { id: playerId }] },
  ]) {
    const { background, relays } = fixture(options);
    assert.deepEqual((await backgroundCheck(background)).body, notEligible);
    assert.deepEqual(relays, []);
  }
  const linkedAt = "2026-12-25T14:00:00Z";
  const relinked = fixture({ registry: [{ ...testRecipient, recipient_linked_at: linkedAt }], linkedAt });
  const fresh = (await backgroundCheck(relinked.background)).body;
  assert.match(fresh.binding, /^[a-f0-9]{64}$/);
  assert.notEqual(fresh.binding, expectedBinding);
  const unavailable = fixture({ readRows: async () => ({ ok: false }) });
  const failed = await backgroundCheck(unavailable.background);
  assert.equal(failed.status, 503);
  assert.deepEqual(failed.body, { ok: false, reason: "Player services are temporarily unavailable. Try again." });
});

test("pilot returns only an opaque binding for the allowlisted current player and active Courage link", async () => {
  const { pilot, reads, calls, relays } = fixture();
  const result = await request(pilot, "player", "ignored-header");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, eligible: true, binding: expectedBinding });
  assert.match(expectedBinding, /^[a-f0-9]{64}$/);
  assert.deepEqual(calls, [["read_performance_player_portal", { p_user_id: player.id, p_week: null }]]);
  const { query } = reads.find(item => item.table === "platform_teams");
  assert.equal(query.id, "eq." + teamId);
  assert.equal(query.organization_id, "eq." + organizationId);
  assert.equal(query.status, "eq.active");
  assert.equal(query["metadata->>legacyTeamId"], "eq.team-north-carolina-courage");
  assert.equal(query["platform_organizations.metadata->>legacyOrganization"], "eq.football-science-live");
  assert.equal(query["platform_organizations.status"], "eq.active");
  for (const row of reads.filter(item => item.table === "performance_player_accounts")) {
    assert.equal(row.query.user_id, "eq." + player.id);
    assert.equal(row.query.revoked_at, "is.null");
    assert.equal(row.query.demo_until, "is.null");
  }
  assert.deepEqual(relays, []);
  const linkedAt = "2026-12-25T15:31:00+00:00";
  const changed = fixture({ registry: [{ ...testRecipient, recipient_linked_at: linkedAt }], linkedAt });
  const after = (await request(changed.pilot, "player")).body;
  assert.equal(after.eligible, true);
  assert.notEqual(after.binding, expectedBinding);
});

test("non-test, ambiguous, demo, removed, stale and re-linked accounts cannot expose a binding or trigger a relay", async () => {
  for (const options of [
    { registry: [] }, { registry: [testRecipient, testRecipient] },
    { registry: [{ ...testRecipient, player_id: "other" }] },
    { linkedAt: "2026-12-25T14:00:00Z" }, { roster: [] },
    { portal: { playerId: "other", demo: false } },
    { portal: { playerId: "performance-qa-" + player.id, demo: true } },
  ]) {
    const { staff, pilot, relays } = fixture(options);
    assert.deepEqual((await request(pilot, "player")).body, notEligible);
    assert.deepEqual((await request(staff)).body, empty);
    assert.deepEqual(relays, []);
  }
  const other = fixture({ registry: [{ ...testRecipient, user_id: uuid(9) }] });
  assert.deepEqual((await request(other.pilot, "player")).body, notEligible);
  assert.deepEqual((await request(fixture({ active: false }).pilot, "player")).body, notEligible);
  assert.deepEqual((await request(fixture({ portal: null }).staff)).body, empty);
});

test("only active accepted Medical, Performance or platform administrators in the verified tenant can read", async () => {
  for (const options of [
    ...["coach", "club-admin", "team-admin", "guest", "scout", "analyst"].map(role => ({ role })),
    { role: "admin", identity: { bootstrapRole: "coach" } },
    { role: "admin", actor: { appMetadataRole: "" } },
    { role: "admin", membership: { scope: "team", teamId } },
    { membership: { role: "coach" } }, { membership: { relationship: "player" } },
    { membership: { organizationId: uuid(5) } }, { membership: { teamId: uuid(5) } },
    { membership: { status: "inactive" } }, { membership: { acceptedAt: null } },
    { identity: { id: uuid(5) } }, { identity: { status: "inactive" } },
    { actor: { status: "inactive" } }, { profile: { status: "inactive" } },
    { team: { status: "inactive" } }, { active: false },
  ]) {
    const { staff, relays, reads } = fixture(options);
    assert.equal((await request(staff)).status, 403, JSON.stringify(options));
    assert.deepEqual(relays, []);
    assert.equal(reads.some(r => r.table === "performance_gps_test_accounts"), false);
  }
});

test("default off, no relay with reused or invalid key, no preview calls and no unrelated player read", async () => {
  for (const options of [
    {}, { ...env, OURA_STAFF_APPROVED: "false" }, { ...env, OURA_STAFF_APPROVED: "1" },
    { ...env, OURA_STAFF_RELAY_SECRET: "abc" }, { ...env, OURA_STAFF_RELAY_SECRET: secret.toUpperCase() },
    { ...env, PLAYER_SESSION_RELAY_SECRET: secret }, { ...env, PLAYER_RPE_REMINDER_SECRET: secret },
    { ...env, VERCEL_ENV: "preview" },
  ]) {
    const { staff, reads, relays, calls } = fixture({ env: options });
    assert.deepEqual((await request(staff)).body, empty);
    assert.equal(reads.some(r => r.table !== "platform_teams"), false);
    assert.deepEqual(calls, []);
    assert.deepEqual(relays, []);
  }
  for (const id of ["", "other", [playerId]]) {
    const { staff, relays, calls } = fixture();
    assert.deepEqual((await request(staff, "staff", id)).body, empty);
    assert.deepEqual(relays, []);
    assert.deepEqual(calls, []);
  }
});

test("a matching Staff profile reads only today's minutes through a fixed, non-redirecting server request", async () => {
  for (const role of ["medical", "performance", "admin"]) {
    const { staff, relays, calls } = fixture({ role });
    const result = await request(staff);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, sleep: { ...sleep, playerId } });
    assert.deepEqual(calls, [["read_performance_player_portal", { p_user_id: player.id, p_week: null }]]);
    assert.equal(relays.length, 1);
    const [[url, options]] = relays;
    assert.equal(url, "https://player.footballscience.xyz/api/oura/staff");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(options.headers, { Authorization: "Bearer " + secret, "Content-Type": "application/json" });
    assert.deepEqual(JSON.parse(options.body), { binding: expectedBinding });
  }
  assert.deepEqual((await request(fixture({ reply: empty }).staff)).body, empty);
});

test("reject stale or malformed worker data and never return private values or upstream errors", async () => {
  for (const options of [
    { reply: { ok: false, sleep } }, { reply: { ok: true, sleep, token: secret } },
    ...[0, -1, 1441, 12.5, "480", null].map(minutes => ({ reply: { ok: true, sleep: { ...sleep, minutes } } })),
    { reply: { ok: true, sleep: { ...sleep, details: secret } } },
    { reply: { ok: true, sleep: { ...sleep, date: "2026-12-25" } } },
    { now: () => new Date("2026-12-27T05:00:00Z") },
    { fetchRelay: async () => new Response(secret, { status: 403 }) },
    { fetchRelay: async () => { throw new Error(secret); } },
  ]) {
    const result = await request(fixture(options).staff);
    assert.equal(result.status, 503);
    assert.deepEqual(result.body, { ok: false, reason: "Player services are temporarily unavailable. Try again." });
  }
});
