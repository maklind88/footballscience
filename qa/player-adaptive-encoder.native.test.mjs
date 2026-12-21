import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import ffmpeg from "ffmpeg-static";
import { createFfmpegEngine } from "../desktop/local-video-app/local-video-server/ffmpeg-engine.mjs";
import { playerClipAdaptiveIndex } from "../api/_lib/video-analysis-player-adaptive.js";

const run = (...args) => promisify(execFile)(ffmpeg, ["-v", "error", "-xerror", ...args]);
const engine = createFfmpegEngine();
const player = { exportId: "player-clip-test", height: 1080, startMs: 0 };

async function fixture(t, size, seconds, audio = false) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fs-adaptive-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const input = path.join(dir, "input.mp4");
  await run("-f", "lavfi", "-i", `testsrc2=size=${size}:rate=10`,
    ...(audio ? ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-c:a", "aac"] : []),
    "-t", String(seconds), "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", input);
  return { input, dir, output: path.join(dir, "output.mp4") };
}

async function checkFrame(file, dimensions, audio) {
  const { stdout } = await run("-i", file, "-frames:v", "1", "-f", "framecrc", "pipe:1");
  assert.match(stdout, new RegExp(`#dimensions 0: ${dimensions}\\b`));
  assert.equal(stdout.includes("#media_type 1: audio"), audio);
}

test("an ordinary 1080p player MP4 also provides independently decodable, aligned HLS ranges", async t => {
  const { input, output, dir } = await fixture(t, "1920x1080", 7, true);
  const { adaptive } = await engine.renderExport(input, output, { ...player, startMs: 400, endMs: 6900 });
  const media = await fs.readFile(output);
  assert.ok(media.length <= 32 * 1024 * 1024);
  assert.deepEqual(adaptive.levels.map(l => l.height), [360, 480, 720, 1080]);
  assert.deepEqual(playerClipAdaptiveIndex(adaptive, media.length, 6500), adaptive);
  const firstLower = adaptive.levels[0].init[0];
  assert.equal(media.toString("ascii", firstLower - 4, firstLower), "free");
  assert.equal(media.readUInt32BE(firstLower - 8), media.length - firstLower + 8);
  await checkFrame(output, "1920x1080", true);
  await run("-i", output, "-f", "null", "-");
  for (const level of adaptive.levels) {
    assert.match(level.codecs, /^avc1\.[0-9a-f]{6},mp4a\.40\.2$/);
    assert.deepEqual(level.segments.map(s => s[0]), [3000, 3000, 500]);
    // A seek or switch needs only the level's initialization data and the requested fragment.
    const [start, initLength] = level.init;
    const [, offset, length] = level.segments[1];
    const fragment = path.join(dir, `${level.height}.mp4`);
    await fs.writeFile(fragment, Buffer.concat([
      media.subarray(start, start + initLength), media.subarray(offset, offset + length),
    ]));
    await checkFrame(fragment, `${level.width}x${level.height}`, true);
  }
});

test("silent, non-widescreen shares keep source dimensions and publish no AAC codec", async t => {
  const { input, output, dir } = await fixture(t, "960x720", 1);
  const { adaptive } = await engine.renderExport(input, output, { ...player, endMs: 1_000 });
  assert.deepEqual(adaptive.levels.map(l => [l.width, l.height]), [[480, 360], [640, 480], [960, 720]]);
  assert.ok(adaptive.levels.every(l => /^avc1\.[0-9a-f]{6}$/.test(l.codecs)));
  await checkFrame(output, "960x720", false);
  assert.deepEqual((await fs.readdir(dir)).sort(), ["input.mp4", "output.mp4"]);
});

test("low resolution and ordinary exports stay progressive, and cancellation does not retry", async t => {
  const { input, output, dir } = await fixture(t, "640x360", 2);
  for (const exportId of ["player-clip-test", "export-only"]) {
    const result = await engine.renderExport(input, output, { ...player, exportId, endMs: 1_500 });
    assert.equal(result.adaptive, undefined);
    await checkFrame(output, "640x360", false);
  }
  const cancelled = path.join(dir, "cancelled.mp4");
  await assert.rejects(engine.renderExport(input, cancelled, { ...player, endMs: 1_500 },
    { signal: AbortSignal.abort() }), { code: "ABORT_ERR" });
  await assert.rejects(fs.access(cancelled), { code: "ENOENT" });
});
