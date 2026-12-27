import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import ffmpeg from "ffmpeg-static";
import { createLocalVideoServerConfig } from "../desktop/local-video-app/local-video-server/config.mjs";
import { createLocalVideoServer } from "../desktop/local-video-app/local-video-server/server.mjs";
import { playerDrawingExport } from "../src/modules/video-analysis/services/playerDrawingExport.js";
import { localVideoIdentifierForFile } from "../src/modules/video-analysis/services/localVideoBridgeService.js";
import { preparePlaylistDelivery, sourceKey } from "../src/modules/video-analysis/services/playlistDeliveryService.js";
import { sharePlayerClip } from "../src/modules/video-analysis/services/playerClipDeliveryService.js";

const range = { startMs: 1000, endMs: 5000 };
const clip = { ...range, id: crypto.randomUUID(), videoId: crypto.randomUUID(), matchId: crypto.randomUUID() };
const shapes = sourceId => [
  { sourceId, tool: "arrow", atMs: 2000, pauseSeconds: 2, geometry: { x1: 10, x2: 90, y1: 75, y2: 75 } },
  { sourceId, tool: "line", atMs: 2000, pauseSeconds: 2, color: "red", geometry: { x1: 10, x2: 90, y1: 60, y2: 60 } },
  { sourceId, tool: "spotlight", atMs: 4000, pauseSeconds: 1, geometry: { cx: 50, cy: 75, rx: 12, ry: 12 } },
];

test("same-frame marks pause only once; never render against another camera or truncate a long pause", () => {
  const source = "local-video-" + "a".repeat(40);
  const version = { ...clip, playlistEdits: { drawings: shapes(source) } };
  assert.equal(playerDrawingExport(clip, range, source), null);
  assert.throws(() => playerDrawingExport(version, range, "different"));
  assert.throws(() => playerDrawingExport(version, { ...range, endMs: 120000 }, source));
  const drawing = playerDrawingExport(version, range, source);
  assert.equal(drawing.pauseMs, 3000);
  assert.deepEqual(drawing.overlaySpec.primitives.map(p => [p.startMs, p.endMs]), [[1000, 3000], [1000, 3000], [5000, 6000]]);
});

function encode(...args) {
  return execFileSync(ffmpeg, ["-loglevel", "error", ...args], { maxBuffer: 4_000_000 });
}

test("saved playlist edits reach the real Companion; MP4 freezes with drawings, then picture and audio resume", async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), "fs-player-drawing-"));
  const companion = createLocalVideoServer({ config: { ...createLocalVideoServerConfig({}, { homeDir: cacheDir }), cacheDir },
    trackingEngine: { available: () => false, info: () => ({ available: false }) } });
  try {
    const { port } = await companion.listen(0);
    const original = path.join(cacheDir, "example.mp4");
    encode("-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30,drawbox=x=0:y=180:w=640:h=180:color=gray:t=fill",
      "-f", "lavfi", "-i", "sine=f=330", "-t", "6", "-c:v", "libx264", "-c:a", "aac", original);
    const file = new File([await fs.readFile(original)], "example.mp4", { type: "video/mp4" });
    const localVideoIdentifier = await localVideoIdentifierForFile(file);
    const videoRef = { file, localVideoIdentifier };
    const sources = new Map([[sourceKey(clip), { sourceDurationMs: 6000, sourceId: crypto.randomUUID(), videoRef }]]);
    const [item, plain] = preparePlaylistDelivery({ title: "Review", items: [
      { clip, edits: { drawings: [...shapes(localVideoIdentifier),
        { sourceId:localVideoIdentifier,tool:"arrow",atMs:2000,weight:"bold",geometry:{x1:20,y1:88,x2:80,y2:88,qx:50,qy:52} },
        { sourceId:localVideoIdentifier,tool:"area",atMs:2000,weight:"bold",geometry:{x1:67,y1:85,x2:91,y2:96,x3:85,y3:80,x4:66,y4:94} },
      ] } }, { clip: { ...clip, id: crypto.randomUUID() } },
    ] }, sources, [{ id: "test" }], "");
    assert.equal(item.pauseMs, 3000);
    assert.equal(plain.pauseMs, undefined);
    const win = { FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL: "http://127.0.0.1:" + port, btoa, crypto,
      fetch: (url, options) => fetch(url, { ...options, headers: { ...options.headers, origin: "https://footballscience.xyz" } }) };
    const attempt = {};
    await sharePlayerClip({ ...item, attempt, win, onStage() {}, repository: {
      saveExportManifest: () => ({ exportManifest: { id: crypto.randomUUID() } }),
      reservePortableMedia({ manifest }) {
        assert.equal(manifest.range.drawingPauseMs, 3000);
        assert.match(manifest.range.drawingSha256, /^[a-f0-9]{64}$/);
        return { asset: { id: crypto.randomUUID(), status: "ready", visibility: "targets", clipId: clip.id,
          targetCount: 1, manifest: { delivery: "player-clip", shareMode: "unit" } } };
      },
    } });
    const output = path.join(cacheDir, (await fs.readdir(cacheDir, { recursive: true })).find(name => name.endsWith("render.mp4")));
    const frame = time => encode("-ss", String(time), "-i", output, "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1");
    const difference = (a, b) => a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / a.length;
    const paused = frame(1.3);
    assert.ok(difference(paused, frame(2.7)) < 1);
    assert.ok(difference(paused, frame(3.7)) > 3);
    const pixel = (buffer, x, y) => buffer[(640 * y + x) * 3];
    assert.ok(pixel(paused, 320, 270) > 175);
    assert.ok(pixel(paused, 320, 216) > 165);
    assert.ok(pixel(paused, 320, 252) > 175, "The player export includes the curved run at its apex");
    assert.ok(pixel(paused, 486, 297) > 175, "The player export includes the slanted zone edge");
    const spotlight = frame(5.3);
    assert.ok(pixel(spotlight, 320, 270) - pixel(spotlight, 100, 270) > 35);
    assert.ok(difference(spotlight, frame(5.8)) < 1);
    assert.ok(difference(spotlight, frame(6.7)) > 3);
    const audio = encode("-i", output, "-ar", "8000", "-ac", "1", "-f", "s16le", "pipe:1");
    assert.ok(Math.abs(audio.length / 16000 - 7) < 0.1);
    const level = time => Math.max(...new Int16Array(audio.buffer, audio.byteOffset + time * 16000, 800));
    for (const t of [1.5, 5.5]) assert.ok(level(t) < 100);
    for (const t of [0.5, 3.5, 6.5]) assert.ok(level(t) > 1000);
  } finally {
    await companion.close();
    await fs.rm(cacheDir, { recursive: true, force: true });
  }
});
