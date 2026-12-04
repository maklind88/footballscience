import assert from "node:assert/strict";
import test from "node:test";
import playerApp from "../api/player-app.js";
import portable from "../api/_lib/video-analysis-portable-contracts.js";
import viewed from "../apps/player/server/video-viewed.cjs";

const asId = (suffix) => `629a87bc-9a8d-4205-966e-fccaa83b624${suffix}`;
const [assetId, clipId, exportId, userId] = "0123".split("").map(asId);
const playerId = "bound-roster-player";
const other = "other-roster-player";
const { PORTABLE_MEDIA_BUCKET, PLAYER_CLIP_SCOPE, portableStoragePath } = portable;
const scope = { organization_id: PLAYER_CLIP_SCOPE.organizationId, team_id: PLAYER_CLIP_SCOPE.teamId };
const actor = { id: userId, role: "guest", status: "active", playerOnly: true };
const secret = "c".repeat(64);
const route = "/api/player-app?operation=video-viewed";
const stamp = "2026-12-01T15:30:30.123Z";

function grant(id = playerId, changes = {}) {
  return { ...scope, asset_id: assetId, target_type: "player", target_id: id, status: "active", access_level: "view", ...changes };
}

function asset(changes = {}) {
  return {
    ...scope, id: assetId, clip_id: clipId, export_manifest_id: exportId, title: "Pressing overlap",
    published_at: "2026-12-01T15:30:00Z", status: "ready", visibility: "targets",
    manifest: { delivery: "player-clip", range: { startMs: 3000, endMs: 28_000 } }, recipient: [grant()],
    storage_bucket: PORTABLE_MEDIA_BUCKET, storage_path: portableStoragePath(PLAYER_CLIP_SCOPE, assetId),
    ...changes,
  };
}

function endpoint(options = {}) {
  return viewed.createVideoViewedHandler({
    config: () => ({ url: "https://example.invalid" }), secret: () => secret,
    bind: async (authorization) => authorization ? { actor, playerId } : { status: 401 },
    queryRows: async () => ({ ok: true, payload: [asset()] }),
    readRoster: async () => [{ id: playerId }, { id: other }],
    rpc: async () => assert.fail("An ineligible or malformed request must not write a receipt."),
    ...options,
  });
}

async function invoke(handler, { url = route, body = { id: assetId }, method = "POST", relay = secret,
  authorization = "Bearer synthetic", contentType = "application/json", raw } = {}) {
  const headers = new Map();
  let payload;
  const req = { url, method, headers: { "content-type": contentType, "x-football-science-session-relay": relay, authorization },
    async *[Symbol.asyncIterator]() { yield Buffer.from(raw ?? JSON.stringify(body)); } };
  const res = { setHeader: (name, value) => headers.set(name.toLowerCase(), value), end: (data) => { payload = JSON.parse(data); } };
  await handler(req, res);
  return { status: res.statusCode, headers, payload };
}

test("receipts use the authenticated roster ID and return the unchanged first DB timestamp on retry", async () => {
  const receipts = [];
  const handler = endpoint({
    queryRows: async (table, params) => {
      assert.equal(table, "video_portable_media_assets");
      assert.equal(params.get("id"), `eq.${assetId}`);
      assert.equal(params.get("organization_id"), `eq.${scope.organization_id}`);
      assert.equal(params.get("team_id"), `eq.${scope.team_id}`);
      assert.equal(params.get("status"), "eq.ready");
      assert.equal(params.get("visibility"), "eq.targets");
      assert.equal(params.get("manifest->>delivery"), "eq.player-clip");
      assert.equal(params.get("recipient.target_id"), `eq.${playerId}`);
      assert.equal(params.get("recipient.target_type"), "eq.player");
      assert.equal(params.get("recipient.status"), "eq.active");
      assert.equal(params.get("recipient.access_level"), "eq.view");
      return { ok: true, payload: [asset({ recipient: [grant(other), grant()] })] };
    },
    rpc: async (fn, params) => {
      assert.equal(fn, "record_player_video_view");
      assert.deepEqual(params, { p_asset_id: assetId, p_player_id: playerId });
      receipts.push(params);
      return "2026-12-01T15:30:30.123456+00:00";
    },
  });
  for (const id of [assetId, assetId.toUpperCase()]) {
    const result = await invoke(handler, { body: { id } });
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(result.payload, { ok: true, viewedAt: stamp });
  }
  assert.equal(receipts.length, 2);
});

test("receipt endpoint rejects untrusted relay, demo and unbound players and invented body fields", async () => {
  const queryRows = async () => assert.fail("No player asset should be read without authorization and a valid body.");
  const handler = endpoint({ queryRows });
  assert.equal((await invoke(handler, { relay: "" })).status, 403);
  assert.equal((await invoke(handler, { relay: secret.slice(0, 63) })).status, 403);
  assert.equal((await invoke(handler, { authorization: "" })).status, 401);
  assert.equal((await invoke(endpoint({ queryRows, bind: async () => ({ actor, playerId, demo: true }) }))).status, 403);
  assert.equal((await invoke(endpoint({ queryRows, readRoster: async () => [{ id: other }] }))).status, 403);
  for (const body of [null, [assetId], { id: "invalid" }, { id: assetId, playerId: other }, { id: assetId, viewedAt: stamp }]) {
    assert.equal((await invoke(handler, { body })).status, 400);
  }
  assert.equal((await invoke(handler, { raw: "{" })).status, 400);
  assert.equal((await invoke(handler, { raw: " ".repeat(513) })).status, 413);
});

test("receipts require a playable ready clip and its exact active view grant", async () => {
  const changes = [
    { recipient: [grant(other)] },
    { recipient: [grant(playerId, { status: "archived" })] },
    { recipient: [grant(playerId, { access_level: "download" })] },
    { recipient: [grant(playerId, { asset_id: clipId })] },
    { recipient: [grant(playerId, { team_id: "another-team" })] },
    { organization_id: "another-org" },
    { status: "revoked" },
    { manifest: { ...asset().manifest, delivery: "portable-review" } },
    { storage_path: "object/belonging/to/another/asset" },
  ];
  for (const change of changes) {
    const handler = endpoint({ queryRows: async () => ({ ok: true, payload: [asset(change)] }) });
    assert.equal((await invoke(handler)).status, 404);
  }
  const revokedWhileWriting = endpoint({ rpc: async () => null });
  assert.equal((await invoke(revokedWhileWriting)).status, 404);
  const malformedDbReply = endpoint({ rpc: async () => ({ viewedAt: stamp }) });
  assert.equal((await invoke(malformedDbReply)).status, 503);
});

test("the public API routes receipts through the restricted player POST transport", async () => {
  const get = await invoke(playerApp, { method: "GET" });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("allow"), "POST");
  assert.equal(get.headers.get("x-football-science-player-api"), "1");
  assert.equal((await invoke(playerApp, { url: `${route}&id=${assetId}` })).status, 400);
  assert.equal((await invoke(playerApp, { contentType: "text/plain" })).status, 415);
});
