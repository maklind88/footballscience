import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import portable from "../api/_lib/video-analysis-portable-contracts.js";
import videoPush from "../apps/player/server/video-notification-status.cjs";

const { PLAYER_CLIP_SCOPE, PORTABLE_MEDIA_BUCKET, portableStoragePath } = portable;
const { createVideoNotificationStatus } = videoPush;
const asId = (n) => `d40e552e-451e-48c8-bf59-${String(n).padStart(12, "0")}`;
const [playerId, otherPlayerId, clipId, editorialClipId, exportId, coachId, otherCoachId] = [1, 2, 3, 4, 5, 6, 7].map(asId);
const recipientId = "squad-player-one";
const scope = { organization_id: PLAYER_CLIP_SCOPE.organizationId, team_id: PLAYER_CLIP_SCOPE.teamId };
const accountsTable = "performance_player_accounts";
const assetsTable = "video_portable_media_assets";
const profilesTable = "platform_user_profiles";
const secret = "a".repeat(64);
const env = { VERCEL_ENV: "production", PLAYER_RPE_REMINDER_SECRET: secret };
const authorization = `Bearer ${secret}`;
const now = "2026-12-04T17:00:00.000Z";
const since = "2026-12-04T16:10:00.000Z";
const sharedAt = "2026-12-04T16:30:00.000Z";
const payload = { since, playerIds: [playerId] };

function binding(overrides = {}) {
  return { user_id: playerId, player_id: recipientId, linked_at: "2026-12-03T12:00:00.000Z", revoked_at: null, demo_until: null, ...overrides };
}

function recipient(overrides = {}) {
  return { ...scope, asset_id: clipId, target_type: "player", target_id: recipientId, status: "active", access_level: "view", ...overrides };
}

function asset(overrides = {}) {
  return {
    ...scope, id: clipId, clip_id: editorialClipId, export_manifest_id: exportId,
    title: "Private clip title", status: "ready", visibility: "targets", published_at: sharedAt,
    storage_bucket: PORTABLE_MEDIA_BUCKET, storage_path: portableStoragePath(PLAYER_CLIP_SCOPE, clipId),
    manifest: { delivery: "player-clip", range: { startMs: 1000, endMs: 26000 } }, recipient: [recipient()], ...overrides,
  };
}

function setup({ bindings = [binding()], assets = [asset()], profiles = [], roster = [{ id: recipientId }],
  portal = { playerId: recipientId, demo: false }, failTable, rejectRpc = false, rejectProfiles = false, ...overrides } = {}) {
  const reads = [];
  const handler = createVideoNotificationStatus({
    env, config: () => true, now: () => new Date(now),
    queryRows: async (table, query) => {
      reads.push({ table, query });
      const rows = { [accountsTable]: bindings, [assetsTable]: assets, [profilesTable]: profiles };
      assert.ok(Object.hasOwn(rows, table), `Unexpected table ${table}`);
      if (table === profilesTable && rejectProfiles) throw new Error("Profile lookup failed");
      return table === failTable ? { ok: false, reason: "Private upstream details" }
        : { ok: true, payload: rows[table] };
    },
    readRoster: async () => { reads.push("roster"); return roster; },
    rpc: async (name, fields) => {
      reads.push({ name, fields });
      if (rejectRpc) throw new Error("Private upstream details");
      return portal;
    },
    ...overrides,
  });
  return { handler, reads };
}

async function request(handler, { method = "POST", auth = authorization, body = payload } = {}) {
  const req = Object.assign(Readable.from([JSON.stringify(body)]), {
    method, url: "/api/player-app?operation=video-notification-status",
    headers: { authorization: auth, "content-type": "application/json" },
  });
  const headers = new Map();
  const res = {
    setHeader(key, value) { headers.set(key.toLowerCase(), value); },
    end(value) { this.body = JSON.parse(value); },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers };
}

test("rejects unauthenticated, nonproduction or malformed video dispatch checks before reading player data", async () => {
  const { handler, reads } = setup();
  const preview = setup({ env: { ...env, VERCEL_ENV: "preview" } });
  assert.equal((await request(handler, { method: "GET" })).status, 405);
  assert.equal((await request(handler, { auth: "Bearer invalid" })).status, 401);
  assert.equal((await request(preview.handler)).status, 401);
  for (const invalid of [
    { ...payload, since: "2026-12-04T16:10:00Z" },
    { ...payload, since: "2026-12-04T15:59:59.999Z" },
    { ...payload, since: "2026-12-04T17:00:00.001Z" },
    { ...payload, playerIds: [] },
    { ...payload, playerIds: [playerId, playerId] },
    { ...payload, playerIds: [`${playerId}\n`] },
    { ...payload, playerIds: Array.from({ length: 33 }, (_, index) => asId(index)) },
    { ...payload, teamId: "another-team" },
  ]) assert.equal((await request(handler, { body: invalid })).status, 400);
  assert.deepEqual(reads, []);
  assert.deepEqual(preview.reads, []);
});

test("projects only a ready private share for its verified current recipient", async () => {
  const { handler, reads } = setup({
    bindings: [binding(), binding({ user_id: otherPlayerId, player_id: "another-squad-player" })],
    roster: [{ id: recipientId }, { id: "another-squad-player" }],
    assets: [asset(), asset({ recipient: [recipient({ target_id: "unrequested-recipient" })] })],
    portal: { playerId: recipientId, demo: false, wellness: [{ note: "Private Wellness report" }] },
  });
  const response = await request(handler, { body: { ...payload, playerIds: [playerId, otherPlayerId] } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(response.body, { ok: true, shares: [{ clipId, playerId, sharedAt }] });
  assert.deepEqual(reads.filter((read) => read.name), [
    { name: "read_performance_player_portal", fields: { p_user_id: playerId, p_week: null } },
  ]);
});

test("labels shares from the publishing staff profile only after checking the eligible recipient", async () => {
  const profiles = [
    { user_id: coachId, status: "active", deleted_at: null, display_name: "  Mak   Lind  ", email: "private@example.com" },
    { user_id: otherCoachId, status: "active", deleted_at: null, display_name: "Other coach" },
  ];
  const { handler, reads } = setup({
    profiles,
    assets: [asset({ owner_id: coachId }), asset({ owner_id: otherCoachId, recipient: [recipient({ target_id: "other" })] })],
  });
  const response = await request(handler);
  assert.deepEqual(response.body, { ok: true, shares: [{ clipId, playerId, sharedAt, coachName: "Mak Lind" }] });
  assert.ok(reads.find((read) => read.table === assetsTable).query.get("select").split(",").includes("owner_id"));
  const profileRead = reads.at(-1);
  assert.equal(profileRead.table, profilesTable);
  assert.equal(profileRead.query.get("user_id"), `in.(${coachId})`);
  assert.equal(profileRead.query.get("status"), "eq.active");
  assert.equal(profileRead.query.get("deleted_at"), "is.null");
  assert.doesNotMatch(profileRead.query.get("select"), /email/);
});

test("uses a valid full name and leaves unavailable or invalid attribution to the generic notification", async (t) => {
  const profile = { user_id: coachId, status: "active", deleted_at: null, display_name: "coach@example.com" };
  const cases = [
    ["real name fields", { profiles: [{ ...profile, first_name: "Aïcha", last_name: "O’Neill" }] }, "Aïcha O’Neill"],
    ["contact details", { profiles: [profile] }],
    ["line breaks", { profiles: [{ ...profile, display_name: "Mak\nLind" }] }],
    ["inactive record", { profiles: [{ ...profile, display_name: "Mak Lind", status: "paused" }] }],
    ["failed read", { failTable: profilesTable }],
    ["rejected profile lookup", { rejectProfiles: true }],
  ];
  for (const [label, options, coachName] of cases) await t.test(label, async () => {
    const { handler } = setup({ assets: [asset({ owner_id: coachId })], ...options });
    const response = await request(handler);
    const share = { clipId, playerId, sharedAt, ...(coachName ? { coachName } : {}) };
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { ok: true, shares: [share] });
  });
});

test("ignores shares without an eligible binding, roster entry, or matching ready player target", async (t) => {
  const cases = [
    ["unrequested account", { bindings: [binding({ user_id: otherPlayerId })] }],
    ["revoked account", { bindings: [binding({ revoked_at: sharedAt })] }],
    ["demo account", { bindings: [binding({ demo_until: "2026-12-05T17:00:00.000Z" })] }],
    ["account linked after share", { bindings: [binding({ linked_at: now })] }],
    ["missing roster entry", { roster: [] }],
    ["mismatched verified binding", { portal: { playerId: "another-squad-player", demo: false } }],
    ["missing non-demo proof", { portal: { playerId: recipientId } }],
    ["another recipient", { assets: [asset({ recipient: [recipient({ target_id: "other" })] })] }],
    ["revoked share", { assets: [asset({ recipient: [recipient({ status: "revoked" })] })] }],
    ["wrong team", { assets: [asset({ team_id: "another-team" })] }],
    ["unready share", { assets: [asset({ status: "uploading" })] }],
    ["unverified storage path", { assets: [asset({ storage_path: "wrong/path.mp4" })] }],
    ["earlier publication", { assets: [asset({ published_at: "2026-12-04T16:09:59.999Z" })] }],
    ["future publication", { assets: [asset({ published_at: "2026-12-04T17:00:00.001Z" })] }],
  ];
  for (const [label, options] of cases) await t.test(label, async () => {
    const { handler } = setup(options);
    const response = await request(handler);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { ok: true, shares: [] });
  });
});

test("fails closed without exposing upstream details when a verification read fails", async () => {
  for (const options of [{ failTable: accountsTable }, { failTable: assetsTable }, { rejectRpc: true }]) {
    const { handler } = setup(options);
    const response = await request(handler);
    assert.equal(response.status, 503);
    assert.equal(response.body.ok, false);
    assert.equal(response.body.shares, undefined);
    assert.doesNotMatch(JSON.stringify(response.body), /Private upstream details/);
  }
});
