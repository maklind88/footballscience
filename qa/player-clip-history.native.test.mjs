import assert from "node:assert/strict";
import test from "node:test";
import history from "../api/_lib/video-analysis-player-clip-history.js";
import database from "../api/_lib/video-analysis-database.js";

const asId = (n) => `952d58be-91c4-4b4e-8025-${String(n).padStart(12, "0")}`;
const scope = { organization_id: "club-ncc", team_id: "team-ncc-first" };
const staff = { id: asId(1), role: "coach", clubId: scope.organization_id, teamId: scope.team_id };
const teammate = asId(2);
const organizationId = asId(3);
const teamId = asId(4);
const team = { organizationId, teamId };
const platformActor = { id: staff.id, status: "active" };
const [playerId, otherPlayerId] = ["qa-player", "qa-other-player"];
const publishedAt = "2026-12-05T14:37:16.123456+00:00";
const access = {
  readScope: async (actor) => ({ ok: true, actor: { ...platformActor, id: actor.id }, scope: { primary: team } }),
  resolveTeam: async () => ({ ...team, actor: { role: "coach" } }),
  readRoster: async () => [{ id: playerId }, { id: otherPlayerId }],
  readCursorSecret: () => "synthetic-cursor-secret",
};

function share(n, fields = {}, grantFields = {}) {
  const id = asId(n);
  return {
    ...scope, id, clip_id: asId(55), export_manifest_id: asId(56),
    owner_id: staff.id, status: "ready", visibility: "targets", delivery: "player-clip", published_at: publishedAt,
    grants: [{ ...scope, asset_id: id, target_id: playerId, target_type: "player", status: "active", access_level: "view", ...grantFields }],
    title: "Private title", storage_path: "private.mp4", manifest: { coachMessage: "Private message" },
    ...fields,
  };
}

function clipBankLink(fields = {}) {
  return { ...scope, id: asId(55), links: [{
    ...scope, clip_instance_id: asId(55), player_id: playerId, deleted_at: null, ...fields,
  }] };
}

test("clip history uses exact grants and the current owner's or Clip Bank's visibility", async () => {
  const readRows = async (table, params) => {
    assert.equal(table, "video_portable_media_assets");
    for (const prefix of ["", "grants.", "bank_clip.", "bank_clip.links."]) {
      assert.equal(params.get(`${prefix}organization_id`), `eq.${scope.organization_id}`);
      assert.equal(params.get(`${prefix}team_id`), `eq.${scope.team_id}`);
    }
    assert.equal(params.get("grants.target_id"), `eq.${playerId}`);
    assert.equal(params.get("grants.target_type"), "eq.player");
    assert.equal(params.get("grants.access_level"), "eq.view");
    assert.equal(params.get("status"), "in.(ready,revoked)");
    assert.equal(params.get("published_at"), "not.is.null");
    assert.equal(params.get("bank_clip.links.player_id"), `eq.${playerId}`);
    assert.equal(params.get("bank_clip.links.deleted_at"), "is.null");
    assert.equal(params.get("or"), `(owner_id.eq.${staff.id},and(status.eq.ready,bank_clip.not.is.null))`);
    assert.equal(params.get("limit"), "31");
    assert.equal(params.get("order"), "published_at.desc,id.desc");
    assert.doesNotMatch(params.get("select"), /storage_path|coachMessage|title/);
    return { ok: true, payload: [
      share(20),
      share(19, { owner_id: teammate, bank_clip: clipBankLink() }),
      share(18, { status: "revoked" }, { status: "archived" }),
      share(17, { status: "revoked", owner_id: teammate, bank_clip: clipBankLink() }, { status: "archived" }),
      share(16, { owner_id: teammate }),
      share(15, { owner_id: teammate, bank_clip: clipBankLink({ player_id: otherPlayerId }) }),
      share(14, { owner_id: teammate, bank_clip: clipBankLink({ deleted_at: publishedAt }) }),
      share(13, { status: "uploading" }),
      share(12, { status: "failed" }),
      share(11, { published_at: null }),
      share(10, { team_id: "another-team" }),
      share(9, {}, { organization_id: "another-org" }),
      share(8, {}, { target_id: otherPlayerId }),
      share(7, {}, { access_level: "download" }),
      share(6, { delivery: "presentation" }),
      share(5, {}, { status: "archived" }),
    ] };
  };
  const response = await history.listPlayerClipHistory({ recipientId: playerId }, staff, { ...access, readRows });
  assert.equal(response.ok, true);
  assert.equal(response.payload.ok, true);
  assert.equal(response.payload.nextCursor, null);
  assert.equal(response.payload.events.length, 3);
  assert.deepEqual(response.payload.events.map((event) => event.actorId), [staff.id, teammate, staff.id]);
  for (const { id, actorId, ...publicEvent } of response.payload.events) {
    assert.match(id, /^clip-share:[a-f0-9]{64}$/);
    assert.deepEqual(publicEvent, {
      source: "player-app", kind: "video.shared", title: "Clip shared in Player App", createdAt: publishedAt,
    });
  }
  assert.equal(new Set(response.payload.events.map(({ id }) => id)).size, 3);
});

test("read-only staff can see active Clip Bank shares within their scope", async () => {
  const readRows = async (_, params) => {
    assert.equal(params.get("status"), "eq.ready");
    assert.equal(params.get("grants.status"), "eq.active");
    assert.equal(params.get("bank_clip"), "not.is.null");
    assert.equal(params.has("or"), false);
    return { ok: true, payload: [
      share(10),
      share(9, { status: "revoked" }, { status: "archived" }),
      share(8, { owner_id: teammate, bank_clip: clipBankLink() }),
    ] };
  };
  const result = await history.listPlayerClipHistory({ recipientId: playerId }, staff, {
    ...access, resolveTeam: async () => ({ ...team, actor: { role: "scout" } }), readRows,
  });
  assert.deepEqual(result.payload.events.map(({ actorId }) => actorId), [teammate]);
});

test("clip history rejects other tenants, players and staff without both module permissions", async () => {
  const deps = { ...access, readRows: async () => assert.fail("a denied request must not read the ledger") };
  const query = { recipientId: playerId };
  for (const actor of [{ ...staff, teamId: "another-team" }, { ...staff, clubId: "another-org" }]) {
    assert.equal((await history.listPlayerClipHistory(query, actor, deps)).status, 403);
  }
  const guest = { ...deps, resolveTeam: async () => ({ ...team, actor: { role: "guest" } }) };
  assert.equal((await history.listPlayerClipHistory(query, staff, guest)).status, 403);
  assert.equal((await history.listPlayerClipHistory({ recipientId: "off-roster" }, staff, deps)).status, 400);
});

test("clip history rejects secondary team membership before loading the roster", async () => {
  const matching = { ok: true, actor: platformActor, scope: { primary: team } };
  for (const platform of [
    { ...matching, scope: { primary: { ...team, teamId: asId(5) } } },
    { ...matching, scope: { primary: { ...team, organizationId: asId(6) } } },
    { ...matching, actor: { ...platformActor, profile: { primaryTeamId: asId(5) } } },
    { ...matching, actor: { ...platformActor, profile: { primaryOrganizationId: asId(6) } } },
    { ...matching, actor: { ...platformActor, status: "inactive" } },
    { ...matching, actor: { ...platformActor, id: teammate } },
  ]) {
    const result = await history.listPlayerClipHistory({ recipientId: playerId }, staff, {
      ...access,
      readScope: async () => platform,
      readRoster: async () => assert.fail("an out-of-scope request must not read the roster"),
      readRows: async () => assert.fail("an out-of-scope request must not read the ledger"),
    });
    assert.equal(result.status, 403);
  }
});

test("clip history uses an opaque cursor bound to the staff member and recipient", async () => {
  const request = { recipientId: playerId };
  const rows = Array.from({ length: 31 }, (_, n) => share(130 - n));
  let reads = 0;
  const deps = { ...access, readRows: async (_, params) => {
    reads += 1;
    if (reads === 1) {
      assert.equal(params.has("and"), false);
      return { ok: true, payload: rows };
    }
    const id = rows.at(-2).id;
    assert.equal(params.get("and"), `(or(published_at.lt.${publishedAt},and(published_at.eq.${publishedAt},id.lt.${id})))`);
    return { ok: true, payload: rows.slice(-1) };
  } };
  const first = (await history.listPlayerClipHistory(request, staff, deps)).payload;
  assert.equal(first.events.length, 30);
  const cursor = first.nextCursor;
  assert.match(cursor, /^[A-Za-z0-9_-]{1,180}$/);
  assert.doesNotMatch(Buffer.from(cursor, "base64url").toString("utf8"), new RegExp(rows.at(-2).id));

  for (const [query, actor] of [
    [{ ...request, cursor: cursor.slice(0, -3) }, staff],
    [{ ...request, cursor: "a".repeat(181) }, staff],
    [{ ...request, cursor }, { ...staff, id: teammate }],
    [{ recipientId: otherPlayerId, cursor }, staff],
  ]) {
    assert.equal((await history.listPlayerClipHistory(query, actor, deps)).status, 400);
  }

  const second = (await history.listPlayerClipHistory({ ...request, cursor }, staff, deps)).payload;
  assert.equal(reads, 2);
  assert.equal(second.events.length, 1);
  assert.equal(second.nextCursor, null);
  assert.equal(first.events.some((event) => event.id === second.events[0].id), false);
});

test("clip history action requires GET and uses a private no-store response", async () => {
  for (const [method, status] of [["GET", 400], ["POST", 405]]) {
    const headers = new Map();
    const res = { setHeader: (key, value) => headers.set(key, value), end: (payload) => assert.equal(JSON.parse(payload).ok, false) };
    await database.handleVideoAnalysisRequest({ method, url: "/api/video-analysis?action=player-clip-history" }, res, staff);
    assert.equal(res.statusCode, status);
    assert.equal(headers.get("Cache-Control"), "private, no-store");
  }
});

test("archive history reads only the verified former recipient and never permits normal delivery", async () => {
  const query = { recipientId: playerId, view: "archived" };
  const deps = {
    ...access,
    readRoster: async () => [],
    readArchived: async id => id === playerId && { player: { id } },
    readRows: async (_, params) => {
      assert.equal(params.get("grants.target_id"), "eq." + playerId);
      return { ok: true, payload: [share(1), share(2, {}, { target_id: otherPlayerId })] };
    },
  };
  const list = (request, opts = {}) => history.listPlayerClipHistory(request, staff, { ...deps, ...opts });
  assert.equal((await list(query)).payload.events.length, 1);
  assert.equal((await list({ recipientId: playerId })).status, 400);
  assert.equal((await list(query, { readArchived: async () => null })).status, 404);
  assert.equal((await list(query, { readArchived: async () => ({ player: { id: otherPlayerId } }) })).status, 404);
  assert.equal((await list(query, { resolveTeam: async () => null })).status, 403);
});
