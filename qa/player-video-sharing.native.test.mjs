import assert from "node:assert/strict";
import test from "node:test";
import portable from "../api/_lib/video-analysis-portable-contracts.js";
import portableDatabase from "../api/_lib/video-analysis-portable-database.js";
import governance from "../api/_lib/video-analysis-portable-governance.js";
import storage from "../api/_lib/video-analysis-portable-storage.js";
import video from "../apps/player/server/video.cjs";
import playerApp from "../api/player-app.js";

const asId = (last) => `829a87bc-9a8d-4205-966e-fccaa83b624${last}`;
const [actorId, clipId, exportId, matchId, videoId, sourceId, assetId, otherId] = "01234567".split("").map(asId);
const staff = { id: actorId, role: "coach", status: "active", clubId: "club-ncc", teamId: "team-ncc-first" };
const recipientId = "roster-player";
const secret = "a".repeat(64);
const { PORTABLE_MEDIA_BUCKET: bucket, PLAYER_CLIP_SCOPE, portableStoragePath } = portable;
const scope = { organization_id: PLAYER_CLIP_SCOPE.organizationId, team_id: PLAYER_CLIP_SCOPE.teamId };
const config = { url: "https://example.invalid", serviceRoleKey: "synthetic-service-key" };
const title = "Receiving under pressure";
const sharedAt = "2026-12-01T15:30:00.000Z";
const path = portableStoragePath(PLAYER_CLIP_SCOPE, assetId);
const ticket = `${config.url}/storage/v1/object/sign/${bucket}/${path}?token=signed.synthetic.ticket`;
const recipient = { ...scope, asset_id: assetId, target_type: "player", target_id: recipientId, status: "active", access_level: "view" };
const hash = "f".repeat(64);
const manifestRef = "b".repeat(64);
const range = { startMs: 2_000, endMs: 27_500 };

const reservation = () => ({
  delivery: "player-clip", clipId, exportManifestId: exportId, matchId,
  fileName: "player-clip.mp4", sizeBytes: 2_104_000, sha256: hash, sourceManifestSha256: manifestRef,
  manifest: { title, range, source: { matchId, videoId, sourceId }, analysis: { clipId } },
  shareTargets: [{ targetType: "player", targetId: recipientId, accessLevel: "view" }],
});

const asset = () => ({ ...scope, id: assetId, clip_id: clipId, export_manifest_id: exportId, title, published_at: sharedAt,
  status: "ready", visibility: "targets", recipient: [recipient], storage_bucket: bucket, storage_path: path,
  manifest: { ...reservation().manifest, delivery: "player-clip" }, privateNotes: "omitted" });

async function invoke(handler, { url = "/api/player-app?operation=videos", token = true, relay, method = "GET" } = {}) {
  const headers = {};
  const req = { url, method, headers: { ...(token && { authorization: "Bearer synthetic" }),
    ...(relay && { "x-football-science-session-relay": relay }) } };
  let payload;
  const res = { setHeader: (name, value) => { headers[name.toLowerCase()] = value; }, end: (body) => { payload = JSON.parse(body); } };
  await handler(req, res);
  return { status: res.statusCode, headers, payload };
}

function createVideoEndpoint(options = {}) {
  return video.createVideoHandler({
    config: () => config,
    bind: async (auth) => auth ? { actor: { id: otherId, playerOnly: true }, playerId: recipientId } : { status: 401 },
    readRoster: async () => [{ id: recipientId }],
    queryRows: async () => ({ ok: true, payload: [asset()] }),
    sign: async () => ({ ok: true, payload: { url: ticket } }),
    secret: () => secret,
    ...options,
  });
}

test("dedicated delivery validates physical duration, exact recipient and legacy video scope without changing generic reviews", () => {
  const input = portable.normalizePortableReservation(reservation(), staff);
  assert.equal(input.manifest.delivery, "player-clip");
  assert.equal(input.targets[0].targetId, recipientId);
  assert.equal(input.visibility, "targets");
  for (const seconds of [1_000, 3_000, 15_000, 20_000, 30_000, 45_000, 120_000]) {
    assert.equal(portable.playerClipDurationMs({ startMs: 10, endMs: 10 + seconds }), seconds);
  }
  for (const mutate of [
    (value) => { value.clipId = ""; value.manifest.analysis.clipId = ""; },
    (value) => { value.exportManifestId = ""; },
    (value) => { value.manifest.source.sourceId = ""; },
    (value) => { value.manifest.range = { startMs: 0, endMs: 999 }; },
    (value) => { value.manifest.range = { startMs: 0, endMs: 120_001 }; },
    (value) => { value.manifest.range = { startMs: -1, endMs: 26_500 }; },
    (value) => { value.shareTargets = [{ targetType: "team", targetId: "team-ncc-first" }]; },
    (value) => { value.shareTargets[0].accessLevel = "download"; },
    (value) => { value.shareTargets.push({ targetType: "user", targetId: otherId }); },
  ]) {
    const changed = reservation();
    mutate(changed);
    assert.throws(() => portable.normalizePortableReservation(changed, staff), { status: 400 });
  }
  assert.throws(() => portable.normalizePortableReservation(reservation(), { ...staff, teamId: "outside" }), { status: 403 });
  assert.throws(() => portable.normalizePortableReservation({ ...reservation(), sizeBytes: 32 * 1024 * 1024 + 1 }, staff), { status: 413 });
  const generic = reservation();
  delete generic.delivery;
  generic.manifest.delivery = "player-clip";
  generic.manifest.range = { startMs: 0, endMs: 90_000 };
  const regular = portable.normalizePortableReservation(generic, { ...staff, teamId: "outside" });
  assert.equal(regular.manifest.delivery, undefined);
  assert.equal(regular.manifest.range.endMs, 90_000);
});

test("a rendered pause extends playback, not the authorized original or the player metadata surface", async () => {
  const request = reservation();
  request.manifest.range = { ...range, drawingPauseMs: 3000, drawingSha256: hash };
  assert.throws(() => portable.normalizePortableReservation(request, staff), { status: 400 });
  Object.assign(request.manifest.analysis, { compositeMode: "burn-in", drawingLayerCount: 2 });
  const { manifest } = portable.normalizePortableReservation(request, staff);
  assert.deepEqual(manifest.range, request.manifest.range);
  const reply = await invoke(createVideoEndpoint({ queryRows: async () => ({ ok: true, payload: [{ ...asset(), manifest }] }) }));
  assert.deepEqual(reply.payload, { ok: true, videos: [{ id: assetId, title, sharedAt, durationSeconds: 29, durationMs: 28500 }] });
  for (const change of [{ drawingSha256: "" }, { drawingPauseMs: -1 }, { drawingPauseMs: 95000 }]) {
    assert.equal(portable.playerClipDurationMs({ ...manifest.range, ...change }), 0);
  }
});

test("optional player clip messages keep line breaks and are bounded before storage", () => {
  const normalize = (coachMessage) => portable.normalizePortableReservation({ ...reservation(), coachMessage }, staff);
  const original = normalize();
  assert.equal(original.manifest.coachMessage, undefined);
  assert.deepEqual(normalize(" \n \t"), original);
  const documented = normalize("  Check your first touch.\r\n\r\nOpen up before the pass.  ");
  assert.equal(documented.manifest.coachMessage, "Check your first touch.\n\nOpen up before the pass.");
  assert.notEqual(documented.manifestSha256, original.manifestSha256);
  assert.equal(normalize("⚽".repeat(1000)).manifest.coachMessage.length, 1000);
  for (const coachMessage of ["a".repeat(1001), "🏃".repeat(501), { text: "wrong format" }, "abc\0def", "\uD800"]) {
    assert.throws(() => normalize(coachMessage), { status: 400 });
  }
  const generic = { ...reservation(), delivery: undefined, coachMessage: "This applies to player shares only." };
  assert.equal(portable.normalizePortableReservation(generic, staff).manifest.coachMessage, undefined);
});

function staffDependencies(overrides = {}) {
  const source = reservation();
  const records = {
    video_matches: { id: matchId },
    video_videos: { id: videoId, match_id: matchId },
    video_sources: { id: sourceId, match_id: matchId, video_id: videoId },
    video_clip_instances: { id: clipId, match_id: matchId, video_id: videoId, start_ms: range.startMs, end_ms: range.endMs, status: "active" },
    video_clip_players: { id: asId("8"), player_id: recipientId },
    video_export_manifests: { id: exportId, match_id: matchId, source_id: sourceId, clip_id: clipId, video_id: videoId,
      start_ms: range.startMs, end_ms: range.endMs, output_sha256: hash, manifest_sha256: manifestRef,
      rendered_by: actorId, output_size_bytes: source.sizeBytes, status: "completed" },
    ...overrides,
  };
  return {
    readScope: async (actor) => { assert.equal(actor.id, actorId); return { ok: true }; },
    resolveTeam: async () => ({ actor: { role: "coach" } }),
    readRoster: async () => [{ id: recipientId }],
    readRows: async (table, params) => {
      assert.equal(params.get("organization_id"), "eq.club-ncc");
      assert.equal(params.get("team_id"), "eq.team-ncc-first");
      if (table === "video_clip_players") {
        assert.equal(params.get("clip_instance_id"), `eq.${clipId}`);
        assert.equal(params.get("player_id"), `eq.${recipientId}`);
        assert.equal(params.get("archived_at"), "is.null");
      }
      return { ok: true, payload: records[table] ? [records[table]] : [] };
    },
  };
}

test("staff publishing requires active scoped Staff, an exact tagged roster player and matching central export", async () => {
  const input = portable.normalizePortableReservation(reservation(), staff);
  const check = (options) => governance.validateReservationReferences(input, staff, options);
  assert.deepEqual(await check(staffDependencies()), { ok: true });
  assert.equal((await check(staffDependencies({ video_clip_instances: {
    id: clipId, match_id: matchId, video_id: videoId, status: "active", start_ms: range.startMs + 1, end_ms: range.endMs,
  } }))).status, 400);
  assert.equal((await check({ ...staffDependencies(), resolveTeam: async () => null })).status, 403);
  assert.equal((await check({ ...staffDependencies(), resolveTeam: async () => ({ actor: { role: "guest" } }) })).status, 403);
  assert.equal((await check({ ...staffDependencies(), readRoster: async () => [] })).status, 400);
  assert.equal((await check(staffDependencies({ video_clip_players: { player_id: "other" } }))).status, 400);
  assert.equal((await check(staffDependencies({ video_export_manifests: null }))).status, 400);
  assert.equal((await check(staffDependencies({ video_clip_instances: { match_id: matchId, video_id: videoId, status: "archived" } }))).status, 400);
});

test("player clip reference reads overlap after the match check and keep validation precedence", { timeout: 2000 }, async () => {
  const input = portable.normalizePortableReservation(reservation(), staff);
  const dependencies = staffDependencies({ video_videos: null });
  const checked = [];
  let release;
  const allReads = new Promise((resolve) => { release = resolve; });
  const result = await governance.validateReservationReferences(input, staff, {
    ...dependencies,
    async readRows(table, params) {
      checked.push(table);
      if (checked.length === 6) release();
      if (["video_videos", "video_sources", "video_clip_instances", "video_export_manifests"].includes(table)) {
        await allReads;
        if (table === "video_export_manifests") throw new Error("Later read interrupted");
      }
      return dependencies.readRows(table, params);
    },
  });
  assert.deepEqual(checked, [
    "video_clip_players", "video_matches", "video_videos", "video_sources", "video_clip_instances", "video_export_manifests",
  ]);
  assert.deepEqual(result, { ok: false, status: 400, reason: "The portable review video does not belong to this team and match." });

  const generic = reservation();
  delete generic.delivery;
  checked.length = 0;
  await governance.validateReservationReferences(portable.normalizePortableReservation(generic, staff), staff, {
    ...dependencies,
    readRows(table, params) {
      checked.push(table);
      return dependencies.readRows(table, params);
    },
  });
  assert.deepEqual(checked, ["video_matches", "video_videos"]);
});

test("portable quota counts player clips separately and filters expired uploads before applying the row limit", async (t) => {
  const now = Date.parse(sharedAt);
  const timestamp = new Date(now).toISOString();
  t.mock.method(Date, "now", () => now);
  const input = portable.normalizePortableReservation(reservation(), staff);
  const uploading = { status: "uploading", upload_expires_at: sharedAt, size_bytes: 2_104_000, delivery: "player-clip" };
  const ready = { ...uploading, status: "ready" };
  const readRows = (rows) => async (table, params) => {
    assert.equal(table, "video_portable_media_assets");
    assert.equal(params.get("organization_id"), "eq.club-ncc");
    assert.equal(params.get("team_id"), "eq.team-ncc-first");
    assert.equal(params.get("owner_id"), `eq.${actorId}`);
    assert.equal(params.get("or"), `(status.eq.ready,and(status.eq.uploading,upload_expires_at.gt.${timestamp}))`);
    assert.equal(params.get("limit"), "720");
    return { ok: true, payload: rows.filter((row) => row.status === "ready" || (
      row.status === "uploading" && Date.parse(row.upload_expires_at) > now
    )).slice(0, Number(params.get("limit"))) };
  };

  const expiredAttempts = Array(600).fill(uploading);
  const existingReviews = Array(120).fill({ ...ready, delivery: null });
  const roomForOne = [...expiredAttempts, ...existingReviews, ...Array(599).fill(ready)];
  const atLimit = [...roomForOne, { ...uploading, upload_expires_at: new Date(now + 1000).toISOString() }];
  assert.deepEqual(await governance.portableOwnerQuota(input, readRows(roomForOne)), { ok: true });
  assert.equal((await governance.portableOwnerQuota(input, readRows(atLimit))).status, 429);

  const gib = 1024 ** 3;
  const generic = { ...reservation(), delivery: undefined, sizeBytes: 10 * gib };
  const review = portable.normalizePortableReservation(generic, staff);
  assert.equal((await governance.portableOwnerQuota(review, readRows(existingReviews))).status, 429);
  const largeReviews = Array(12).fill({ ...ready, size_bytes: 20 * gib, delivery: null });
  assert.deepEqual(await governance.portableOwnerQuota(review, readRows(largeReviews)), { ok: true });
  assert.equal((await governance.portableOwnerQuota({ ...review, sizeBytes: review.sizeBytes + 1 }, readRows(largeReviews))).status, 429);
});

function mockPortableCompletion(t, { initial = {}, readObject = validPortableObject, loseReadyResponse = false } = {}) {
  for (const [key, value] of Object.entries({ SUPABASE_URL: config.url, SUPABASE_SECRET_KEY: config.serviceRoleKey })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key]; else process.env[key] = previous;
    });
  }
  const row = {
    ...asset(), owner_id: actorId, status: "uploading", published_at: null,
    size_bytes: reservation().sizeBytes, upload_expires_at: new Date(Date.now() + 60_000).toISOString(),
    ...initial,
  };
  const calls = { metadataReads: 0, writes: [], deletions: [] };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const request = new URL(url);
    assert.equal(request.origin, config.url);
    if (request.pathname.startsWith("/rest/v1/")) {
      assert.equal(request.searchParams.get("organization_id"), `eq.${scope.organization_id}`);
      assert.equal(request.searchParams.get("team_id"), `eq.${scope.team_id}`);
    }
    if (request.pathname === "/rest/v1/video_portable_media_assets") {
      assert.equal(request.searchParams.get("id"), `eq.${assetId}`);
      if (options.method === "GET") return Response.json([row]);
      assert.equal(options.method, "PATCH");
      const patch = JSON.parse(options.body);
      calls.writes.push(patch.status);
      if (row.manifest.delivery === "player-clip") {
        assert.equal(request.searchParams.get("status"), "eq.uploading");
        if (row.status !== "uploading") return Response.json([]);
        if (patch.status === "ready") {
          const expiryCheck = request.searchParams.get("upload_expires_at");
          assert.match(expiryCheck, /^gt\./);
          if (Date.parse(row.upload_expires_at) <= Date.parse(expiryCheck.slice(3))) return Response.json([]);
        }
      }
      Object.assign(row, patch);
      if (loseReadyResponse && patch.status === "ready") throw new Error("Lost database response");
      return Response.json([row]);
    }
    if (request.pathname === "/rest/v1/video_portable_media_share_targets") {
      assert.equal(request.searchParams.get("asset_id"), `in.(${assetId})`);
      return Response.json([recipient]);
    }
    if (request.pathname === `/storage/v1/object/info/${bucket}/${path}`) {
      calls.metadataReads += 1;
      return readObject(calls.metadataReads, row);
    }
    assert.equal(request.pathname, `/storage/v1/object/${bucket}`);
    assert.equal(options.method, "DELETE");
    calls.deletions.push(JSON.parse(options.body).prefixes);
    return Response.json([]);
  });
  return { row, calls };
}

function validPortableObject() {
  return Response.json({ size: reservation().sizeBytes, content_type: "video/mp4", metadata: null });
}

const completePlayerClip = (actor = staff) => portableDatabase.completePortableMedia({ assetId }, actor);

test("player clip completion retries unavailable uploads and acknowledges an already completed slot", async (t) => {
  const { row, calls } = mockPortableCompletion(t, {
    readObject(attempt) {
      if (attempt === 1) return Response.json({ code: "NoSuchKey" }, { status: 404 });
      if (attempt === 2) return Response.json({ statusCode: "404", error: "not_found", message: "Object not found" }, { status: 400 });
      if (attempt === 3) return Response.json({ code: "NoSuchBucket" }, { status: 404 });
      if (attempt === 4) throw new Error("Interrupted storage request");
      return validPortableObject();
    },
  });
  for (const status of [425, 425, 503, 503]) {
    assert.equal((await completePlayerClip()).status, status);
    assert.equal(row.status, "uploading");
    assert.deepEqual(calls.writes, []);
    assert.deepEqual(calls.deletions, []);
  }
  const completed = await completePlayerClip();
  assert.equal(completed.payload.asset.status, "ready");
  row.upload_expires_at = sharedAt;
  assert.deepEqual(await completePlayerClip(), completed);
  assert.equal((await completePlayerClip({ ...staff, id: otherId })).status, 403);
  assert.equal(calls.metadataReads, 5);
  assert.deepEqual(calls.writes, ["ready"]);
  assert.deepEqual(calls.deletions, []);
});

test("concurrent player clip completions recover the ready result after an ambiguous write", async (t) => {
  let bothRead;
  const reading = new Promise((resolve) => { bothRead = resolve; });
  const { row, calls } = mockPortableCompletion(t, {
    loseReadyResponse: true,
    async readObject(attempt) {
      if (attempt === 2) bothRead();
      await reading;
      return validPortableObject();
    },
  });
  const [first, second] = await Promise.all([completePlayerClip(), completePlayerClip()]);
  assert.equal(row.status, "ready");
  assert.equal(first.payload.asset.status, "ready");
  assert.deepEqual(second, first);
  assert.deepEqual(calls.writes, ["ready", "ready"]);
  assert.deepEqual(calls.deletions, []);
});

test("player clip completion handles invalid metadata and expiry while generic reviews retain their verification flow", async (t) => {
  for (const [object, label] of [
    [{ size: 5, mimetype: "video/mp4" }, "size"],
    [{ size: reservation().sizeBytes, mimetype: "application/octet-stream" }, "MIME"],
    [{ size: reservation().sizeBytes, content_type: "image/png", metadata: { contentType: "video/mp4" } }, "Storage MIME with conflicting user metadata"],
    [{ size: null, content_type: "video/mp4", metadata: { size: reservation().sizeBytes } }, "missing Storage size with conflicting user metadata"],
  ]) {
    await t.test(`rejects invalid ${label}`, async (subtest) => {
      const { row, calls } = mockPortableCompletion(subtest, { readObject: () => Response.json(object) });
      assert.equal((await completePlayerClip()).status, 409);
      assert.equal(row.status, "failed");
      assert.deepEqual(calls.writes, ["failed"]);
      assert.deepEqual(calls.deletions, [[path]]);
    });
  }
  await t.test("rejects an expired slot before probing Storage", async (subtest) => {
    const { row, calls } = mockPortableCompletion(subtest, { initial: { upload_expires_at: sharedAt } });
    assert.equal((await completePlayerClip()).status, 410);
    assert.equal(row.status, "failed");
    assert.equal(calls.metadataReads, 0);
    assert.deepEqual(calls.deletions, []);
  });
  await t.test("rejects a slot that expires during verification", async (subtest) => {
    let now = Date.now();
    subtest.mock.method(Date, "now", () => now);
    const { row, calls } = mockPortableCompletion(subtest, {
      readObject() {
        now += 60_001;
        return validPortableObject();
      },
    });
    assert.equal((await completePlayerClip()).status, 410);
    assert.equal(row.status, "failed");
    assert.equal(calls.metadataReads, 1);
    assert.deepEqual(calls.writes, ["failed"]);
    assert.deepEqual(calls.deletions, []);
  });
  await t.test("preserves verification failure for a generic review", async (subtest) => {
    const { row, calls } = mockPortableCompletion(subtest, {
      initial: { manifest: reservation().manifest },
      readObject: () => Response.json({ code: "NoSuchKey" }, { status: 404 }),
    });
    assert.equal((await completePlayerClip()).status, 409);
    assert.equal(row.status, "failed");
    assert.deepEqual(calls.writes, ["failed"]);
    assert.deepEqual(calls.deletions, [[path]]);
  });
});

test("the video library exposes only metadata of issued clips bound to the active player", async () => {
  const handler = createVideoEndpoint({
    queryRows: async (table, params) => {
      assert.equal(table, "video_portable_media_assets");
      for (const [key, expected] of Object.entries({
        organization_id: "eq.club-ncc", team_id: "eq.team-ncc-first", status: "eq.ready", visibility: "eq.targets",
        "manifest->>delivery": "eq.player-clip", "recipient.organization_id": "eq.club-ncc",
        "recipient.team_id": "eq.team-ncc-first", "recipient.status": "eq.active",
        "recipient.target_type": "eq.player", "recipient.target_id": `eq.${recipientId}`, "recipient.access_level": "eq.view",
      })) assert.equal(params.get(key), expected);
      assert.match(params.get("select"), /recipient:video_portable_media_share_targets!inner\(/);
      assert.doesNotMatch(params.get("select"), /storage_/);
      return { ok: true, payload: [asset(),
        { ...asset(), team_id: "outside" }, { ...asset(), status: "uploading" }, { ...asset(), status: "revoked" },
        { ...asset(), visibility: "team" }, { ...asset(), manifest: reservation().manifest },
        { ...asset(), recipient: [{ ...recipient, target_id: "another" }] },
        { ...asset(), recipient: [{ ...recipient, organization_id: "outside" }] },
        { ...asset(), recipient: [{ ...recipient, asset_id: otherId }] },
        { ...asset(), recipient: [{ ...recipient, status: "archived" }] },
        { ...asset(), recipient: [{ ...recipient, access_level: "download" }] },
      ] };
    },
    sign: async () => assert.fail("Listing never signs media."),
  });
  const reply = await invoke(handler);
  assert.equal(reply.status, 200);
  assert.equal(reply.headers["cache-control"], "private, no-store");
  assert.deepEqual(reply.payload, { ok: true, videos: [{ id: assetId, title, sharedAt, durationSeconds: 26, durationMs: 25500 }] });
  assert.equal((await invoke(handler, { token: false })).status, 401);
  assert.equal((await invoke(createVideoEndpoint({ readRoster: async () => [] }))).status, 403);
  assert.deepEqual((await invoke(createVideoEndpoint({ bind: async () => ({ actor: { id: otherId }, demo: true }),
    queryRows: async () => assert.fail("Practice never sees team clips.") }))).payload, { ok: true, videos: [] });
});

test("a clip note is available as text only to its exact bound recipient", async () => {
  const coachMessage = "Good scan.\nUse your <outside> foot.";
  const exact = asset();
  exact.manifest.coachMessage = coachMessage;
  const wrong = { ...exact, recipient: [{ ...recipient, target_id: "another" }] };
  const noteWithWrongShape = asset();
  noteWithWrongShape.manifest.coachMessage = { text: "invalid stored note" };
  const handler = createVideoEndpoint({ queryRows: async () => ({ ok: true, payload: [exact, wrong, noteWithWrongShape] }) });
  const { payload } = await invoke(handler);
  const metadata = { id: assetId, title, sharedAt, durationSeconds: 26, durationMs: 25500 };
  assert.deepEqual(payload, { ok: true, videos: [{ ...metadata, coachMessage }, metadata] });
});

test("archived grants leave the active feed, reminders and receipts, while direct playback rechecks the binding", async () => {
  const archived = { ...asset(), recipient: [{ ...recipient, player_archived_at: sharedAt }] };
  const queryRows = async () => ({ ok: true, payload: [archived] });
  assert.equal(video.isPlayerClip(archived, recipientId), false);
  for (const params of [video.videoParams(recipientId), video.videoParams(null, null, { since: sharedAt, until: sharedAt }),
    video.videoParams(recipientId, assetId)]) {
    assert.equal(params.get("recipient.player_archived_at"), "is.null");
  }
  assert.deepEqual((await invoke(createVideoEndpoint({ queryRows }))).payload.videos, []);
  const probe = { url: "/api/player-app?operation=videos&library=1&id=" + assetId, relay: secret };
  assert.deepEqual((await invoke(createVideoEndpoint({ queryRows }), probe)).payload.videos, []);
  const request = { url: "/api/player-app?operation=video-playback&id=" + assetId, relay: secret };
  for (const permit of [false, null, true]) {
    const calls = [];
    const result = await invoke(createVideoEndpoint({ playback: true, queryRows, rpc: async (name, input) => {
      calls.push([name, input]);
      return permit;
    } }), request);
    assert.equal(result.status, permit ? 200 : 404);
    assert.deepEqual(calls, [["can_play_archived_player_video", {
      p_user_id: otherId, p_player_id: recipientId, p_asset_id: assetId,
    }]]);
  }
  for (const row of [{ ...archived, status: "revoked" }, { ...archived, revoked_at: sharedAt },
    { ...archived, recipient: [{ ...archived.recipient[0], archived_at: sharedAt }] }]) {
    assert.equal(video.isPlayerClip(row, recipientId, true), false);
  }
});

test("playback requires relay, matching ready recipient, and a canonical short-lived storage URL", async () => {
  const request = { url: `/api/player-app?operation=video-playback&id=${assetId}`, relay: secret };
  const handler = createVideoEndpoint({ playback: true, sign: async (...args) => {
    assert.deepEqual(args, [path, 60, false]);
    return { ok: true, payload: { url: ticket } };
  } });
  assert.deepEqual((await invoke(handler, request)).payload, { ok: true, url: ticket });
  for (const relay of [undefined, "b".repeat(64), secret.slice(0, 32)]) {
    const result = await invoke(handler, { ...request, relay });
    assert.equal(result.status, 403);
    assert.equal(result.payload.url, undefined);
  }
  assert.equal((await invoke(handler, { ...request, url: `/api/player-app?operation=video-playback&id=${assetId}&id=${otherId}` })).status, 400);
  assert.equal((await invoke(handler, { ...request, token: false })).status, 401);
  for (const row of [{ ...asset(), storage_path: `${path}/other.mp4` }, { ...asset(), storage_bucket: "other" },
    { ...asset(), id: otherId }, { ...asset(), recipient: [] }]) {
    const mismatch = createVideoEndpoint({ playback: true, queryRows: async () => ({ ok: true, payload: [row] }),
      sign: async () => assert.fail("Invalid assets must not reach signing.") });
    assert.equal((await invoke(mismatch, request)).status, 404);
  }
  for (const url of [ticket.replace("example.invalid", "other.invalid"), `${ticket}&token=two`, ticket.replace("/storage/v1", "")]) {
    const forged = createVideoEndpoint({ playback: true, sign: async () => ({ ok: true, payload: { url } }) });
    const result = await invoke(forged, request);
    assert.equal(result.status, 503);
    assert.equal(result.payload.url, undefined);
  }
});

test("signed Storage paths retain the storage API prefix for raw Supabase responses", async (t) => {
  const snapshot = Object.fromEntries(["SUPABASE_URL", "SUPABASE_SECRET_KEY"].map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(snapshot)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  process.env.SUPABASE_URL = config.url;
  process.env.SUPABASE_SECRET_KEY = config.serviceRoleKey;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, `${config.url}/storage/v1/object/sign/${bucket}/${path}`);
    assert.deepEqual(JSON.parse(options.body), { expiresIn: 60 });
    return Response.json({ signedURL: `/object/sign/${bucket}/${path}?token=signed.synthetic.ticket` });
  });
  assert.equal((await storage.createPortablePlaybackUrl(path, 60)).payload.url, ticket);
});

test("dedicated clips reuse a private MP4 bucket, create it once if absent, and reject public or undersized storage", async () => {
  const privateBucket = { ok: true, payload: { public: false, allowed_mime_types: ["video/mp4"], file_size_limit: 64 * 1024 * 1024 } };
  const bucketPath = `/bucket/${bucket}`;
  const preserve = async (pathName, options) => {
    assert.equal(pathName, bucketPath);
    assert.equal(options, undefined, "A private bucket's settings are left intact.");
    return privateBucket;
  };
  assert.deepEqual(await storage.ensurePlayerClipBucket(2_000_000, preserve), { ok: true });
  const lookup = (details) => async () => ({ ok: true, payload: { ...privateBucket.payload, ...details } });
  assert.equal((await storage.ensurePlayerClipBucket(2_000_000, lookup({ public: true }))).status, 503);
  assert.equal((await storage.ensurePlayerClipBucket(2_000_000, lookup({ file_size_limit: 10 }))).status, 413);
  assert.equal((await storage.ensurePlayerClipBucket(2_000_000, lookup({ allowed_mime_types: ["image/png"] }))).status, 503);
  for (const createStatus of [200, 409]) {
    const requests = [];
    const firstUse = async (pathName, options) => {
      requests.push([pathName, options?.method || "GET"]);
      if (requests.length === 1) return { ok: false, status: 404 };
      if (requests.length === 2) {
        assert.deepEqual(options?.body, { id: bucket, name: bucket, public: false, file_size_limit: 32 * 1024 * 1024,
          allowed_mime_types: ["video/mp4"] });
        return { ok: createStatus === 200, status: createStatus };
      }
      return privateBucket;
    };
    assert.deepEqual(await storage.ensurePlayerClipBucket(2_000_000, firstUse), { ok: true });
    assert.deepEqual(requests, [[bucketPath, "GET"], ["/bucket", "POST"], [bucketPath, "GET"]]);
  }
});

test("public operation router only forwards selectors for the internal video playback endpoint", async () => {
  for (const url of ["/api/player-app?operation=videos&playerId=another", "/api/player-app?operation=video-playback&id=a&id=b",
    "/api/player-app?operation=video-playback&id=a&teamId=b"]) {
    const result = await invoke(playerApp, { url });
    assert.equal(result.status, 400);
    assert.equal(result.headers["x-football-science-player-api"], "1");
  }
  const post = await invoke(playerApp, { url: "/api/player-app?operation=videos", method: "POST" });
  assert.equal(post.status, 405);
});
