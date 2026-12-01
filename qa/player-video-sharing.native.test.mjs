import assert from "node:assert/strict";
import test from "node:test";
import portable from "../api/_lib/video-analysis-portable-contracts.js";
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
  for (const seconds of [20_000, 30_000]) {
    assert.equal(portable.playerClipDurationMs({ startMs: 10, endMs: 10 + seconds }), seconds);
  }
  for (const mutate of [
    (value) => { value.clipId = ""; value.manifest.analysis.clipId = ""; },
    (value) => { value.exportManifestId = ""; },
    (value) => { value.manifest.source.sourceId = ""; },
    (value) => { value.manifest.range = { startMs: 0, endMs: 19_999 }; },
    (value) => { value.manifest.range = { startMs: 0, endMs: 30_001 }; },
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

function staffDependencies(overrides = {}) {
  const source = reservation();
  const records = {
    video_matches: { id: matchId },
    video_videos: { id: videoId, match_id: matchId },
    video_sources: { id: sourceId, match_id: matchId, video_id: videoId },
    video_clip_instances: { id: clipId, match_id: matchId, video_id: videoId, start_ms: 5_000, end_ms: 10_000, status: "active" },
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
  assert.equal((await check({ ...staffDependencies(), resolveTeam: async () => null })).status, 403);
  assert.equal((await check({ ...staffDependencies(), resolveTeam: async () => ({ actor: { role: "guest" } }) })).status, 403);
  assert.equal((await check({ ...staffDependencies(), readRoster: async () => [] })).status, 400);
  assert.equal((await check(staffDependencies({ video_clip_players: { player_id: "other" } }))).status, 400);
  assert.equal((await check(staffDependencies({ video_export_manifests: null }))).status, 400);
  assert.equal((await check(staffDependencies({ video_clip_instances: { match_id: matchId, video_id: videoId, status: "archived" } }))).status, 400);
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
  assert.deepEqual(reply.payload, { ok: true, videos: [{ id: assetId, title, sharedAt, durationSeconds: 26 }] });
  assert.equal((await invoke(handler, { token: false })).status, 401);
  assert.equal((await invoke(createVideoEndpoint({ readRoster: async () => [] }))).status, 403);
  assert.deepEqual((await invoke(createVideoEndpoint({ bind: async () => ({ actor: { id: otherId }, demo: true }),
    queryRows: async () => assert.fail("Practice never sees team clips.") }))).payload, { ok: true, videos: [] });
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
