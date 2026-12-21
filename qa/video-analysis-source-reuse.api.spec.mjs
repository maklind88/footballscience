import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { pruneCache } from "../desktop/local-video-app/local-video-server/cache-manager.mjs";
import { createLocalVideoServerConfig } from "../desktop/local-video-app/local-video-server/config.mjs";
import { createFfmpegEngine } from "../desktop/local-video-app/local-video-server/ffmpeg-engine.mjs";
import { createLocalVideoServer } from "../desktop/local-video-app/local-video-server/server.mjs";

const origin = "https://footballscience.xyz";
const identifier = `local-video-${"a".repeat(40)}`;
const original = Buffer.from("synthetic original match file");
const spec = {
  exportId: "player-clip-test",
  title: "Player clip",
  startMs: 600_000,
  endMs: 625_000,
  preset: "review-720p",
  sourceIdentifier: identifier,
  analysis: { clipId: "075144b9-e0b9-4fd1-b70b-13ebc48d0144", compositeMode: "source-only" },
};

test("Companion reuses a sealed original over the native routes within its video session", async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), "fs-clip-export-source-"));
  // Native routes, cache and auth are real. The encoder stands in so the test needs no match film.
  const renders = [];
  let resumeRender;
  const pausedRender = new Promise((resolve) => { resumeRender = resolve; });
  const config = {
    ...createLocalVideoServerConfig({}, { homeDir: cacheDir }),
    cacheDir,
    maxInputBytes: 256,
    maxCacheBytes: 1_024,
  };
  const companion = createLocalVideoServer({
    config,
    trackingEngine: { available: () => false, info: () => ({ available: false }) },
    engine: {
      async renderExport(inputPath, outputPath, specification) {
        expect(await fs.readFile(inputPath)).toEqual(original);
        const { startMs, endMs, height } = specification;
        renders.push({ inputPath, startMs, endMs, height });
        if (renders.length === 1) await pausedRender;
        await fs.writeFile(outputPath, Buffer.from("synthetic rendered excerpt"));
        return { durationMs: specification.endMs - specification.startMs };
      },
    },
  });
  try {
    const { port } = await companion.listen(0);
    const base = `http://127.0.0.1:${port}`;
    async function authenticate() {
      const response = await fetch(`${base}/session`, { method: "POST", headers: { origin } });
      expect(response.status).toBe(201);
      return { origin, "x-football-science-session": (await response.json()).sessionToken };
    }
    const headers = await authenticate();
    const otherSession = await authenticate();
    const capabilities = await (await fetch(`${base}/capabilities`, { headers })).json();
    expect(capabilities.capabilities).toContain("reuse-clip-export-source");
    expect(capabilities.capabilities).toContain("reuse-clip-export-source-1080p");
    expect(capabilities.capabilities).toContain("exact-player-clip-range");
    const preflight = await fetch(`${base}/sources/clip-export`, { method: "OPTIONS", headers: { origin } });
    expect(preflight.headers.get("access-control-allow-headers").split(",")).toEqual(
      expect.arrayContaining(["x-football-science-source-identifier", "x-football-science-source-id"]),
    );
    const withSource = {
      "content-type": "video/mp4",
      "x-football-science-file-name": "synthetic.mp4",
      "x-football-science-source-identifier": identifier,
    };

    async function register(body, sessionHeaders = headers) {
      return fetch(`${base}/sources/clip-export`, {
        method: "POST", headers: { ...sessionHeaders, ...withSource }, body,
      });
    }

    expect((await register(original, { origin })).status).toBe(401);
    expect((await register(Buffer.alloc(257))).status).toBe(413);
    expect(await fs.readdir(cacheDir)).toEqual([]);
    const response = await register(original);
    expect(response.status).toBe(201);
    const { sourceId } = await response.json();
    expect(sourceId).toMatch(/^[a-f0-9-]{36}$/);
    const localSource = path.join(cacheDir, sourceId, "original-video");
    expect((await fs.stat(path.dirname(localSource))).mode & 0o777).toBe(0o700);
    expect((await fs.stat(localSource)).mode & 0o777).toBe(0o400);

    async function render({ sessionHeaders = headers, source = sourceId, specification = spec, body } = {}) {
      return fetch(`${base}/jobs/render-export`, {
        method: "POST",
        headers: {
          ...sessionHeaders,
          ...(source ? { "x-football-science-source-id": source } : {}),
          "x-football-science-export-spec": Buffer.from(JSON.stringify(specification)).toString("base64url"),
        },
        body,
      });
    }

    expect((await render({ sessionHeaders: otherSession })).status).toBe(404);
    expect((await render({ specification: { ...spec, sourceIdentifier: `local-video-${"b".repeat(40)}` } })).status).toBe(409);
    expect((await render({ specification: { ...spec, exportId: "presentation-export" } })).status).toBe(400);
    for (const preset of ["master-2160p", "unknown", undefined, null, ["analysis-1080p"]]) {
      expect((await render({ specification: { ...spec, preset } })).status).toBe(400);
    }
    const fullHD = { ...spec, preset: "analysis-1080p" };
    for (const analysis of [{ ...spec.analysis, compositeMode: "burn-in" }, { ...spec.analysis, clipId: "" }]) {
      expect((await render({ specification: { ...fullHD, analysis } })).status).toBe(400);
    }
    expect((await render({ body: original })).status).toBe(400);
    expect((await render({ specification: { ...spec, endMs: 600_999 } })).status).toBe(400);
    expect((await render({ specification: { ...spec, endMs: 720_001 } })).status).toBe(400);
    expect(renders).toEqual([]);

    const warm = await render();
    expect(warm.status).toBe(202);
    const first = await warm.json();
    await expect.poll(() => renders.length).toBe(1);
    await expect(pruneCache(cacheDir, { maxBytes: 0, protectedIds: companion.jobs.activeIds() }))
      .rejects.toMatchObject({ code: "CACHE_QUOTA_EXCEEDED" });
    expect(await fs.readFile(localSource)).toEqual(original);
    resumeRender();
    expect((await companion.jobs.wait(first.job.id)).status).toBe("succeeded");
    const next = await render({ specification: { ...fullHD, startMs: 700_136, endMs: 715_136 } });
    expect(next.status).toBe(202);
    expect((await companion.jobs.wait((await next.json()).job.id)).status).toBe("succeeded");
    expect(renders).toEqual([
      { inputPath: localSource, startMs: 600_000, endMs: 625_000, height: 720 },
      { inputPath: localSource, startMs: 700_136, endMs: 715_136, height: 1080 },
    ]);

    await fs.chmod(localSource, 0o600);
    expect((await render()).status).toBe(409);
    await fs.rm(path.dirname(localSource), { recursive: true });
    expect((await render()).status).toBe(404);
    const cold = await render({ source: "", body: original, specification: fullHD });
    expect(cold.status).toBe(202);
    expect((await companion.jobs.wait((await cold.json()).job.id)).status).toBe("succeeded");
    expect(renders[2].height).toBe(1080);
    expect(await fs.stat(renders[2].inputPath).catch(() => null)).toBeNull();
  } finally {
    resumeRender();
    await companion.close();
    await fs.rm(cacheDir, { recursive: true, force: true });
  }
});

test("player exports cap full resolution at 1080p without enlarging smaller originals", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "fs-player-clip-resolution-"));
  const run = promisify(execFile);
  const engine = createFfmpegEngine({ ffmpegPath });
  try {
    for (const [source, expected] of [
      ["1920x1080", "1920x1080"],
      ["2560x1440", "1920x1080"],
      ["1280x720", "1280x720"],
      ["960x720", "960x720"],
    ]) {
      const input = path.join(directory, `input-${source}.mp4`);
      const output = path.join(directory, `output-${source}.mp4`);
      await run(ffmpegPath, [
        "-v", "error", "-f", "lavfi", "-i", `testsrc2=size=${source}:rate=5:duration=1`,
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", input,
      ]);
      await engine.renderExport(input, output, {
        exportId: spec.exportId, startMs: 0, endMs: 1000, height: 1080,
      });
      // Inspect a decoded frame rather than trusting the requested height in the export metadata.
      const { stdout } = await run(ffmpegPath, [
        "-v", "error", "-i", output, "-frames:v", "1", "-f", "framecrc", "pipe:1",
      ]);
      expect(stdout, source).toContain(`#dimensions 0: ${expected}`);
      expect((await fs.stat(output)).size).toBeLessThanOrEqual(32 * 1024 * 1024);
    }
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
