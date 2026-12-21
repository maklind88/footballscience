import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createLocalVideoServerConfig } from "../desktop/local-video-app/local-video-server/config.mjs";
import { createLocalVideoServer } from "../desktop/local-video-app/local-video-server/server.mjs";
import { localVideoIdentifierForFile } from "../src/modules/video-analysis/services/localVideoBridgeService.js";
import { sharePlayerClip } from "../src/modules/video-analysis/services/playerClipDeliveryService.js";

const require = createRequire(import.meta.url);
const portable = require("../api/_lib/video-analysis-portable-contracts.js");
const { createVideoHandler } = require("../apps/player/server/video.cjs");
const uuid = n => "829a87bc-9a8d-4205-966e-fccaa83b624" + n;
const clip = { id: uuid(1), matchId: uuid(2), videoId: uuid(3) };
const playerId = "roster-player";
const staff = { id: uuid(4), role: "coach", clubId: "club-ncc", teamId: "team-ncc-first" };
const range = { startMs: 1000, endMs: 7000 };
const adaptive = { version: 1, levels: [
  { width: 640, height: 360, codecs: "avc1.64001f,mp4a.40.2", init: [9008, 1000], segments: [[3000, 10008, 900], [3000, 10908, 900]] },
  { width: 1920, height: 1080, codecs: "avc1.640028,mp4a.40.2", init: [0, 1000], segments: [[3000, 1000, 4000], [3000, 5000, 4000]] },
] };
const sizeBytes = 11808;
const reservation = {
  delivery: "player-clip", clipId: clip.id, matchId: clip.matchId, exportManifestId: uuid(5),
  sizeBytes, sha256: "a".repeat(64), sourceManifestSha256: "b".repeat(64),
  manifest: { range, source: { matchId: clip.matchId, videoId: clip.videoId, sourceId: uuid(6) } },
  shareTargets: [{ targetType: "player", targetId: playerId, accessLevel: "view" }],
};
const normalize = data => portable.normalizePortableReservation({ ...reservation, adaptive: data }, staff);

test("Companion passes the finished range index to Staff without modifying the source manifest hash", async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), "fs-player-quality-"));
  const companion = createLocalVideoServer({
    config: { ...createLocalVideoServerConfig({}, { homeDir: cacheDir }), cacheDir },
    engine: {
      async renderExport(_input, output) {
        await fs.writeFile(output, Buffer.alloc(sizeBytes));
        return { adaptive };
      },
    },
  });
  try {
    const { port } = await companion.listen(0);
    const base = "http://127.0.0.1:" + port;
    const win = {
      btoa, crypto, setTimeout, FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL: base,
      fetch(url, init) {
        expect(new URL(url).origin).toBe(base);
        const headers = new Headers(init.headers);
        headers.set("Origin", "https://footballscience.xyz");
        return fetch(url, { ...init, headers });
      },
    };
    const file = new File(["synthetic source"], "match.mp4", { type: "video/mp4", lastModified: 10 });
    const videoRef = { file, localVideoIdentifier: await localVideoIdentifierForFile(file) };
    let exported;
    let reserved;
    await sharePlayerClip({
      clip, range, recipientId: playerId, title: "Test", sourceId: uuid(6), videoRef, win, onStage() {},
      repository: {
        async saveExportManifest(input) {
          exported = input;
          return { exportManifest: { id: uuid(5) } };
        },
        async reservePortableMedia(input) {
          reserved = portable.normalizePortableReservation(input, staff);
          return { asset: { id: uuid(7), clipId: clip.id, targetCount: 1, visibility: "targets", status: "ready", manifest: reserved.manifest } };
        },
      },
    });
    expect(reserved.sourceManifestSha256).toBe(exported.manifestSha256);
    expect(reserved.sizeBytes).toBe(sizeBytes);
    expect(reserved.sha256).toBe(exported.outputSha256);
    expect(reserved.manifest.adaptive).toEqual(adaptive);
  } finally {
    await companion.close();
    await fs.rm(cacheDir, { recursive: true, force: true });
  }
});

test("the index is bound to the finished private object and every quality shares the same timeline", () => {
  const legacy = normalize();
  expect(legacy.manifest).not.toHaveProperty("adaptive");
  expect(normalize(adaptive).manifestSha256).not.toBe(legacy.manifestSha256);
  expect(normalize({ ...adaptive, url: "https://other.invalid" }).manifest.adaptive).toEqual(adaptive);
  for (const change of [
    v => v.version++,
    v => v.levels.pop(),
    v => v.levels.reverse(),
    v => v.levels[0].height = 369,
    v => v.levels[1].height = 2160,
    v => v.levels[0].codecs += "\n#EXT-X-STREAM-INF",
    v => v.levels[0].init[0]--,
    v => v.levels[0].segments[1][2]++,
    v => v.levels[0].segments[0][1] = "10008",
    v => v.levels[0].segments[0][2] = -1,
    v => v.levels[0].segments.pop(),
    v => v.levels[0].segments[1][0] -= 500,
    v => { v.levels[0].segments[0][0] -= 150; v.levels[0].segments[1][0] += 150; },
    v => { v.levels[0].init[0] -= 100; v.levels[0].segments.forEach(seg => { seg[1] -= 100; }); },
  ]) {
    const data = structuredClone(adaptive);
    change(data);
    expect(() => normalize(data)).toThrow(/quality levels/);
  }
});

test("only the bound recipient gets numeric ranges and codec tags, damaged indexes fall back to MP4", async () => {
  const scope = { organization_id: staff.clubId, team_id: staff.teamId };
  const id = uuid(7);
  const storage = portable.portableStoragePath(portable.PLAYER_CLIP_SCOPE, id);
  const recipient = { ...scope, asset_id: id, target_type: "player", status: "active", target_id: playerId, access_level: "view" };
  const row = {
    ...scope, id, clip_id: clip.id, export_manifest_id: uuid(5), title: "Clip", published_at: "2026-12-01T09:00:00Z",
    status: "ready", visibility: "targets", storage_bucket: portable.PORTABLE_MEDIA_BUCKET,
    storage_path: storage, size_bytes: sizeBytes, recipient: [recipient], manifest: normalize(adaptive).manifest,
  };
  row.manifest.adaptive.levels[0].privateField = "never relay";
  const secret = "a".repeat(64);
  const signed = "https://sample.invalid/storage/v1/object/sign/" + row.storage_bucket + "/" + storage + "?token=temporary";
  async function request(playback) {
    const handler = createVideoHandler({
      playback, config: () => ({ url: "https://sample.invalid" }), secret: () => secret,
      bind: async () => ({ actor: { id: uuid(8), playerOnly: true }, playerId }),
      readRoster: async () => [{ id: playerId }],
      queryRows: async table => ({ ok: true, payload: table === "video_portable_media_assets" ? [row] : [] }),
      sign: async () => ({ ok: true, payload: { url: signed } }),
    });
    let data;
    const url = "/api/player-app?operation=" + (playback ? "video-playback&id=" + id : "videos&library=1");
    const res = { setHeader() {}, end(body) { data = JSON.parse(body); } };
    await handler({ method: "GET", headers: { "x-football-science-session-relay": secret }, url }, res);
    return { status: res.statusCode, ...data };
  }
  const list = await request(false);
  expect(list.videos[0].adaptive).toEqual(adaptive);
  expect(JSON.stringify(list)).not.toContain(storage);
  expect(await request(true)).toEqual({ status: 200, ok: true, url: signed, adaptive });
  row.size_bytes--;
  expect((await request(false)).videos[0]).not.toHaveProperty("adaptive");
  expect(await request(true)).toEqual({ status: 200, ok: true, url: signed });
  row.size_bytes++;
  recipient.target_id = "different-player";
  expect((await request(false)).videos).toEqual([]);
  expect((await request(true)).status).toBe(404);
});
