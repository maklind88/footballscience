import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import videoAnalysisDb from "../api/_lib/video-analysis-database.js";
import delivery from "../api/_lib/video-analysis-player-delivery-database.js";
import portable from "../api/_lib/video-analysis-portable-contracts.js";
import portableDb from "../api/_lib/video-analysis-portable-database.js";

const asId = (suffix) => `829a87bc-9a8d-4205-966e-fccaa83b62${suffix.toString(16).padStart(2, "0")}`;
const [owner, clip, secondClip, assetId, matchId, videoId] = Array.from({ length: 6 }, (_, index) => asId(index));
const player = "roster-anna";
const teammate = "roster-beth";
const staff = { id: owner, role: "coach", status: "active", clubId: "club-ncc", teamId: "team-ncc-first" };
const { PORTABLE_MEDIA_BUCKET: bucket, PLAYER_CLIP_SCOPE, portableStoragePath } = portable;
const scope = { organization_id: PLAYER_CLIP_SCOPE.organizationId, team_id: PLAYER_CLIP_SCOPE.teamId };
const storagePath = portableStoragePath(PLAYER_CLIP_SCOPE, assetId);
const source = { matchId, videoId };
const range = { startMs: 2_000, endMs: 27_000 };
const targets = (id, recipient = player) => ({ ...scope, asset_id: id, target_id: recipient, target_type: "player", status: "active", access_level: "view" });

const access = {
  readScope: async () => ({ ok: true }),
  resolveTeam: async () => ({ actor: { role: "coach" } }),
  readRoster: async () => [{ id: player }, { id: teammate }],
};

test("status loads a bounded recipient-specific ledger and retains already published delivery priority", async () => {
  const publishedAt = "2026-01-09T12:00:00Z";
  const firstAsset = { ...scope, owner_id: owner, clip_id: clip, id: assetId, status: "ready", share_mode: "unit", unit_count: "2",
    updated_at: publishedAt, published_at: publishedAt, recipients: [targets(assetId)], storage_path: "server-only" };
  const secondAsset = { ...scope, owner_id: owner, clip_id: secondClip, id: asId(8), status: "uploading", updated_at: publishedAt,
    upload_expires_at: "2000-01-01T00:00:00Z", recipients: [targets(asId(8))] };
  const readRows = async (table, params) => {
    assert.equal(table, "video_clip_instances");
    assert.equal(params.get("id"), `in.(${clip},${secondClip})`);
    assert.equal(params.get("limit"), "2");
    assert.equal(params.get("deliveries.owner_id"), `eq.${owner}`);
    assert.equal(params.get("deliveries.organization_id"), `eq.${scope.organization_id}`);
    assert.equal(params.get("deliveries.team_id"), `eq.${scope.team_id}`);
    assert.equal(params.get("deliveries.recipients.target_id"), `eq.${player}`);
    assert.equal(params.get("deliveries.recipients.target_type"), "eq.player");
    assert.equal(params.get("deliveries.recipients.status"), "eq.active");
    assert.equal(params.get("deliveries.recipients.access_level"), "eq.view");
    assert.equal(params.get("deliveries.order"), "published_at.desc.nullslast,updated_at.desc,id.desc");
    assert.equal(params.get("deliveries.limit"), "1");
    return { ok: true, payload: [{ id: clip, deliveries: [firstAsset] }, { id: secondClip, deliveries: [secondAsset] }] };
  };
  const result = await delivery.listPlayerClipDeliveryStatus({ recipientId: player, clipIds: `${clip.toUpperCase()},${secondClip}` }, staff, { ...access, readRows });
  assert.deepEqual(result, { ok: true, payload: { deliveries: [
    { clipId: clip, recipientId: player, status: "ready", assetId, targetCount: 2, updatedAt: publishedAt, publishedAt, shareMode: "unit" },
    { clipId: secondClip, recipientId: player, status: "failed", assetId: asId(8), targetCount: 1, updatedAt: publishedAt, publishedAt: "" },
  ] } });
});

test("status rejects invalid batches and out-of-scope or off-roster requests before fetching deliveries", async () => {
  const dependencies = { ...access, readRows: async () => assert.fail("a rejected request must not read deliveries") };
  for (const clipIds of ["bad", `${clip},${clip.toUpperCase()}`, Array.from({ length: 41 }, (_, index) => asId(index)).join(",")]) {
    assert.equal((await delivery.listPlayerClipDeliveryStatus({ clipIds, recipientId: player }, staff, dependencies)).status, 400);
  }
  const request = { clipIds: clip, recipientId: player };
  assert.equal((await delivery.listPlayerClipDeliveryStatus(request, { ...staff, teamId: "elsewhere" }, dependencies)).status, 403);
  assert.equal((await delivery.listPlayerClipDeliveryStatus(request, staff, { ...dependencies, resolveTeam: async () => ({ actor: { role: "player" } }) })).status, 403);
  assert.equal((await delivery.listPlayerClipDeliveryStatus({ ...request, recipientId: "former-player" }, staff, dependencies)).status, 400);

  const wrongRecipient = { ...scope, owner_id: owner, clip_id: clip, id: assetId, status: "ready", recipients: [targets(assetId, teammate)] };
  const otherOwner = { ...wrongRecipient, owner_id: asId(20), recipients: [targets(assetId)] };
  const readRows = async () => ({ ok: true, payload: [{ id: clip, deliveries: [wrongRecipient] }, { id: clip, deliveries: [otherOwner] }] });
  assert.deepEqual(await delivery.listPlayerClipDeliveryStatus(request, staff, { ...access, readRows }), { ok: true, payload: { deliveries: [] } });
});

test("unit status selects the exact group even when other shared clips have overlapping players", async () => {
  const digest = createHash("sha256").update(JSON.stringify([player, teammate].sort())).digest("hex");
  const request = { recipientId: teammate, clipIds: clip, unitPlayerIds: `${teammate},${player}` };
  const status = (unitDigest) => delivery.listPlayerClipDeliveryStatus(request, staff, {
    ...access,
    readRows: async (_, params) => {
      assert.equal(params.get("deliveries.manifest->>shareMode"), "eq.unit");
      assert.equal(params.get("deliveries.metadata->>playerClipRecipientSha256"), `eq.${digest}`);
      return { ok: true, payload: [{ id: clip, deliveries: [{ ...scope, owner_id: owner, clip_id: clip, id: assetId,
        status: "uploading", share_mode: "unit", unit_count: "2", unit_digest: unitDigest,
        upload_expires_at: "2099-01-01T00:00:00Z", recipients: [targets(assetId, teammate)] }] }] };
    },
  });
  assert.equal((await status(digest)).payload.deliveries[0].status, "uploading");
  assert.deepEqual((await status("different-group")).payload.deliveries, []);
  assert.equal((await delivery.listPlayerClipDeliveryStatus({ ...request, unitPlayerIds: `${player},${player}` }, staff, access)).status, 400);
});

test("squad status matches one selected player without matching a group containing that player", async () => {
  const digest = createHash("sha256").update(JSON.stringify([player])).digest("hex");
  const request = { recipientId: player, clipIds: clip, unitPlayerIds: player };
  const status = (unitCount) => delivery.listPlayerClipDeliveryStatus(request, staff, {
    ...access,
    readRows: async (_, params) => {
      assert.equal(params.get("deliveries.metadata->>playerClipRecipientSha256"), `eq.${digest}`);
      return { ok: true, payload: [{ id: clip, deliveries: [{ ...scope, owner_id: owner, clip_id: clip, id: assetId,
        status: "ready", share_mode: "unit", unit_count: String(unitCount), unit_digest: digest, recipients: [targets(assetId)] }] }] };
    },
  });
  const single = (await status(1)).payload.deliveries;
  assert.equal(single.length, 1);
  assert.equal(single[0].targetCount, 1);
  assert.deepEqual((await status(2)).payload.deliveries, []);
});

test("video analysis routes status and resume to validation, with private status responses", async () => {
  const invoke = async (req) => {
    const headers = new Map();
    let body;
    const res = { setHeader: (key, value) => headers.set(key, value), end: (value) => { body = JSON.parse(value); } };
    await videoAnalysisDb.handleVideoAnalysisRequest(req, res, staff);
    assert.equal(res.statusCode, 400);
    return { headers, body };
  };
  const status = await invoke({ method: "GET", url: "/api/video-analysis?action=player-clip-delivery-status" });
  assert.equal(status.headers.get("Cache-Control"), "private, no-store");
  assert.equal(status.body.reason, "Choose a recipient and up to 40 distinct clips.");
  const request = {
    method: "POST", url: "/api/video-analysis?action=resume-player-clip-delivery",
    async *[Symbol.asyncIterator]() { yield Buffer.from("{}"); },
  };
  const resumed = await invoke(request);
  assert.equal(resumed.body.reason, "Choose a clip, recipient and existing delivery.");
});

function mockStorageAndLedger(t) {
  const origin = "https://synthetic-recovery.invalid";
  for (const [name, value] of Object.entries({ SUPABASE_URL: origin, SUPABASE_SECRET_KEY: "synthetic-service-key" })) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name]; else process.env[name] = previous;
    });
  }
  const state = {
    row: { ...scope, id: assetId, clip_id: clip, match_id: matchId, owner_id: owner, export_manifest_id: asId(9), status: "uploading",
      size_bytes: 8000, upload_expires_at: new Date(Date.now() + 60_000).toISOString(), visibility: "targets", storage_bucket: bucket,
      storage_path: storagePath, manifest: { delivery: "player-clip", range, source } },
    grants: [targets(assetId)], roster: [player, teammate], tagged: [player, teammate], writes: [], hasObject: false, objectReads: 0,
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const request = new URL(url);
    assert.equal(request.origin, origin);
    if (request.pathname.startsWith("/rest/v1/")) {
      assert.equal(request.searchParams.get("organization_id"), `eq.${scope.organization_id}`);
      assert.equal(request.searchParams.get("team_id"), `eq.${scope.team_id}`);
    }
    if (request.pathname === "/rest/v1/video_portable_media_assets") {
      assert.equal(request.searchParams.get("id"), `eq.${assetId}`);
      if (options.method === "GET") return Response.json([state.row]);
      assert.equal(options.method, "PATCH");
      assert.equal(request.searchParams.get("status"), "eq.uploading");
      const patch = JSON.parse(options.body);
      if (patch.status === "ready") assert.match(request.searchParams.get("upload_expires_at"), /^gt\./);
      state.writes.push(patch.status);
      Object.assign(state.row, patch);
      return Response.json([state.row]);
    }
    if (request.pathname === "/rest/v1/video_portable_media_share_targets") {
      assert.equal(request.searchParams.get("asset_id"), `in.(${assetId})`);
      assert.equal(request.searchParams.get("status"), "eq.active");
      return Response.json(state.grants);
    }
    assert.equal(request.pathname, `/storage/v1/object/info/${bucket}/${storagePath}`);
    state.objectReads += 1;
    return state.hasObject ? Response.json({ size: state.row.size_bytes, content_type: "video/mp4" })
      : Response.json({ code: "NoSuchKey", message: "Object not found" }, { status: 404 });
  });
  const readRows = async (table, params) => {
    assert.equal(params.get("organization_id"), `eq.${scope.organization_id}`);
    assert.equal(params.get("team_id"), `eq.${scope.team_id}`);
    assert.equal(params.get("archived_at"), "is.null");
    if (table === "video_clip_instances") {
      assert.equal(params.get("id"), `eq.${clip}`);
      assert.equal(params.get("status"), "eq.active");
      return { ok: true, payload: [{ id: clip, match_id: matchId, video_id: videoId, start_ms: range.startMs, end_ms: range.endMs }] };
    }
    assert.equal(table, "video_clip_players");
    assert.notEqual(state.row.manifest.shareMode, "unit");
    assert.equal(params.get("clip_instance_id"), `eq.${clip}`);
    return { ok: true, payload: state.tagged.map((player_id) => ({ player_id })) };
  };
  const resume = (recipientId = player, actor = staff) => portableDb.resumePlayerClipDelivery(
    { clipId: clip, assetId, recipientId }, actor, { ...access, readRows, readRoster: async () => state.roster.map((id) => ({ id })) },
  );
  return { state, resume };
}

test("resume leaves an absent upload pending, then finalizes an existing private MP4 exactly once", async (t) => {
  const { state, resume } = mockStorageAndLedger(t);
  assert.equal((await resume()).status, 425);
  assert.deepEqual(state.writes, []);
  assert.equal(state.row.status, "uploading");
  assert.equal((await resume(teammate)).status, 404);
  assert.equal((await resume(player, { ...staff, id: asId(20) })).status, 404);
  state.tagged = [teammate];
  assert.equal((await resume()).status, 400);
  assert.equal(state.objectReads, 1);
  state.tagged = [player];
  state.hasObject = true;
  const completed = await resume();
  assert.equal(completed.ok, true);
  assert.equal(completed.payload.asset.status, "ready");
  assert.deepEqual(await resume(), completed);
  assert.equal(state.objectReads, 2);
  assert.deepEqual(state.writes, ["ready"]);
});

test("both completion paths reject incomplete or replaced Unit grants", async (t) => {
  const { state, resume } = mockStorageAndLedger(t);
  state.row.manifest.shareMode = "unit";
  state.row.metadata = delivery.unitDeliveryMetadata({ manifest: state.row.manifest, targets: [{ targetId: teammate }, { targetId: player }] });
  state.hasObject = true;
  assert.equal((await resume()).status, 404);
  assert.equal((await portableDb.completePortableMedia({ assetId }, staff)).status, 409);
  state.grants.push(targets(assetId, "roster-other"));
  assert.equal((await resume()).status, 404);
  assert.equal(state.objectReads, 0);
  state.grants[1] = targets(assetId, teammate);
  state.tagged = [];
  state.roster = [player];
  assert.equal((await resume()).status, 400);
  assert.deepEqual(state.writes, []);
  state.roster = [player, teammate];
  assert.equal((await resume(teammate)).payload.asset.status, "ready");
  assert.equal((await portableDb.completePortableMedia({ assetId }, staff)).payload.asset.status, "ready");
  assert.deepEqual(state.writes, ["ready"]);
});

test("one untagged squad recipient can resume delivery only with its exact private grant", async (t) => {
  const { state, resume } = mockStorageAndLedger(t);
  state.row.manifest.shareMode = "unit";
  state.row.metadata = delivery.unitDeliveryMetadata({ manifest: state.row.manifest, targets: [{ targetId: player }] });
  state.hasObject = true;
  state.tagged = [];
  state.grants = [targets(assetId, teammate)];
  assert.equal((await resume(teammate)).status, 404);
  assert.equal((await portableDb.completePortableMedia({ assetId }, staff)).status, 409);
  assert.equal(state.objectReads, 0);
  state.grants = [targets(assetId, player)];
  const result = await resume();
  assert.equal(result.payload.asset.status, "ready");
  assert.equal(result.payload.asset.targetCount, 1);
  assert.deepEqual(state.writes, ["ready"]);
});

test("resume preserves the existing expiry and publication guard", async (t) => {
  const { state, resume } = mockStorageAndLedger(t);
  state.row.upload_expires_at = "2000-01-01T00:00:00Z";
  assert.equal((await resume()).status, 410);
  assert.equal(state.objectReads, 0);
  assert.deepEqual(state.writes, ["failed"]);
});
