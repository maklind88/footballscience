import { expect, test } from "@playwright/test";
import { localVideoIdentifierForFile } from "../src/modules/video-analysis/services/localVideoBridgeService.js";
import { sharePlayerClip } from "../src/modules/video-analysis/services/playerClipDeliveryService.js";
import {
  prepareLocalPlayerClipSource,
  renderLocalMediaExport,
} from "../src/modules/video-analysis/services/localMediaExportService.js";

let bridgeNumber = 0;
const reuse = "reuse-clip-export-source";
const reuse1080 = "reuse-clip-export-source-1080p";

function sourceId(index) {
  return `80000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function exportSpec(request) {
  return JSON.parse(Buffer.from(request.headers.get("x-football-science-export-spec"), "base64url"));
}

async function mockBridge({ capabilities = [reuse, reuse1080], onRegister = () => {}, onPoll = () => null } = {}) {
  const calls = [];
  const failures = [];
  let registrations = 0;
  let jobs = 0;
  const bridgeUrl = `http://127.0.0.1:${41_000 + ++bridgeNumber}`;
  const win = {
    btoa, crypto, setTimeout,
    FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL: bridgeUrl,
    async fetch(url, init = {}) {
      const { pathname } = new URL(url, bridgeUrl);
      calls.push({ pathname, headers: new Headers(init.headers), body: init.body });
      if (pathname === "/session") {
        return Response.json({ sessionToken: "test-session", expiresAt: "2099-01-01T00:00:00Z" });
      }
      if (pathname === "/capabilities") {
        return Response.json({ capabilities: ["render-export", ...capabilities] });
      }
      if (pathname === "/sources/clip-export") {
        const number = ++registrations;
        const replacement = await onRegister(init);
        return replacement || Response.json({ sourceId: sourceId(number) });
      }
      if (pathname === "/jobs/render-export") {
        const status = failures.shift();
        if (status) return Response.json({ error: "Export request could not be accepted." }, { status });
        return Response.json({ statusUrl: `/jobs/${++jobs}` });
      }
      if (pathname.startsWith("/jobs/")) {
        const job = onPoll() || { status: "succeeded", result: { artifactId: "done" } };
        return Response.json({ job });
      }
      throw new Error(`Unexpected local video request ${pathname}`);
    },
  };
  const file = new File(["example source"], "Match video.mp4", { type: "video/mp4", lastModified: 42 });
  const localVideoIdentifier = await localVideoIdentifierForFile(file);
  const videoRef = { file, localVideoIdentifier };
  const manifest = {
    exportId: "player-clip-test",
    range: { startMs: 50_000, endMs: 75_000 },
    preset: "analysis-1080p",
    source: { localVideoIdentifier },
  };
  const requests = (pathname) => calls.filter((request) => request.pathname === pathname);
  return { calls, failures, options: { win, videoRef, manifest }, file, requests };
}

test("player and unit shares request 1080p throughout rendering, registration and reservation", async () => {
  const clip = { id: sourceId(10), matchId: sourceId(11), videoId: sourceId(12) };
  for (const share of [
    { recipientId: "player-a" },
    { recipientId: "player-a", coachMessage: "Watch the run" },
    { unitRecipientIds: ["player-a", "player-b"] },
    { unitRecipientIds: ["player-a"], coachMessage: "Watch the run" },
  ]) {
    const { options: { win, videoRef }, requests } = await mockBridge({
      capabilities: [reuse, reuse1080, "exact-player-clip-range"],
      onPoll: () => ({ status: "succeeded", result: { sizeBytes: 10_000, fileName: "clip.mp4", sha256: "f".repeat(64) } }),
    });
    const range = { startMs: 3_000, endMs: 15_000 };
    await sharePlayerClip({
      ...share, clip, title: "Match clip", range, sourceId: sourceId(13), videoRef, win, onStage() {},
      repository: {
        async saveExportManifest(input) {
          expect(input.preset).toBe("analysis-1080p");
          return { exportManifest: { id: sourceId(14) } };
        },
        async reservePortableMedia(input) {
          expect(input.manifest.preset).toBe("analysis-1080p");
          return { asset: {
            id: sourceId(15), clipId: clip.id, status: "ready", visibility: "targets",
            targetCount: input.shareTargets.length, manifest: { delivery: input.delivery, shareMode: input.shareMode },
          } };
        },
      },
    });
    const jobs = requests("/jobs/render-export");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].headers.get("x-football-science-source-id")).toBe(sourceId(1));
    expect(exportSpec(jobs[0])).toMatchObject({ ...range, preset: "analysis-1080p" });
  }
});

test("player clip warmup and rendering share one verified original per session", async () => {
  const allowRegistration = Promise.withResolvers();
  let polls = 0;
  const { calls, options, file, requests } = await mockBridge({
    onRegister: () => allowRegistration.promise,
    onPoll: () => (++polls === 1 ? { status: "running", stage: "processing", progress: { ratio: 0.5 } } : null),
  });
  expect(await prepareLocalPlayerClipSource({ ...options, background: true })).toBe(false);
  expect(calls).toHaveLength(0);

  const warmupWaiting = Promise.withResolvers();
  const renderWaiting = Promise.withResolvers();
  const progress = [];
  const warming = prepareLocalPlayerClipSource({ win: options.win, videoRef: options.videoRef, onProgress: warmupWaiting.resolve });
  const rendering = renderLocalMediaExport({ ...options, onProgress(update) {
    progress.push(update);
    if (update.stage === "preparing-source") renderWaiting.resolve();
  } });
  await Promise.all([warmupWaiting.promise, renderWaiting.promise]);
  allowRegistration.resolve();
  await expect(warming).resolves.toBe(true);
  await expect(rendering).resolves.toMatchObject({ artifactId: "done" });
  expect(await prepareLocalPlayerClipSource({ ...options, background: true })).toBe(true);
  await renderLocalMediaExport(options);

  expect(requests("/session")).toHaveLength(1);
  const registration = requests("/sources/clip-export");
  expect(registration).toHaveLength(1);
  expect(registration[0].body).toBe(file);
  expect(registration[0].headers.get("x-football-science-source-identifier")).toBe(options.videoRef.localVideoIdentifier);
  expect(registration[0].headers.get("x-football-science-file-name")).toBe("Match%20video.mp4");
  const jobs = requests("/jobs/render-export");
  expect(jobs).toHaveLength(2);
  for (const job of jobs) {
    expect(job.body).toBeUndefined();
    expect(job.headers.get("x-football-science-source-id")).toBe(sourceId(1));
    expect(job.headers.get("x-football-science-session")).toBe("test-session");
    expect(exportSpec(job)).toMatchObject({
      exportId: "player-clip-test", preset: "analysis-1080p", startMs: 50_000, endMs: 75_000,
      sourceIdentifier: options.videoRef.localVideoIdentifier,
    });
  }
  expect(progress).toEqual([
    { stage: "preparing-source", ratio: 0 }, { stage: "waiting-to-render", ratio: 0 },
    { stage: "rendering", ratio: 0.5 }, { stage: "succeeded", ratio: 0 },
  ]);
});

test("a stale original is registered again only once per render request", async () => {
  const { failures, options, requests } = await mockBridge();
  expect(await prepareLocalPlayerClipSource(options)).toBe(true);
  failures.push(404);
  await renderLocalMediaExport(options);
  expect(requests("/jobs/render-export").map(({ headers }) => headers.get("x-football-science-source-id"))).toEqual([
    sourceId(1), sourceId(2),
  ]);
  failures.push(404, 404);
  await expect(renderLocalMediaExport(options)).rejects.toThrow("Export request could not be accepted.");
  expect(requests("/sources/clip-export")).toHaveLength(3);
  expect(requests("/jobs/render-export")).toHaveLength(4);
});

test("registrations for different originals wait for the same companion", async () => {
  const started = Promise.withResolvers();
  const allowRegistration = Promise.withResolvers();
  const { options, requests } = await mockBridge({ onRegister() {
    started.resolve();
    return allowRegistration.promise;
  } });
  const firstOriginal = prepareLocalPlayerClipSource(options);
  await started.promise;
  const file = new File(["other source"], "Next match.mp4", { type: "video/mp4", lastModified: 43 });
  const localVideoIdentifier = await localVideoIdentifierForFile(file);
  const secondOriginalWaiting = Promise.withResolvers();
  const secondOriginal = prepareLocalPlayerClipSource({
    ...options, videoRef: { file, localVideoIdentifier }, onProgress: secondOriginalWaiting.resolve,
  });
  await secondOriginalWaiting.promise;
  expect(requests("/sources/clip-export")).toHaveLength(1);
  allowRegistration.resolve();
  await expect(Promise.all([firstOriginal, secondOriginal])).resolves.toEqual([true, true]);
  expect(requests("/sources/clip-export").map(({ headers }) => headers.get("x-football-science-source-identifier"))).toEqual([
    options.videoRef.localVideoIdentifier, localVideoIdentifier,
  ]);
});

test("without both reuse capabilities, 1080p verifies the original and sends it only once", async () => {
  for (const capabilities of [[], [reuse], [reuse, "exact-player-clip-range"], [reuse1080]]) {
    const { options, file, requests } = await mockBridge({ capabilities });
    expect(await prepareLocalPlayerClipSource({ win: options.win, videoRef: options.videoRef })).toBe(false);
    const mismatch = { ...options.manifest, source: { localVideoIdentifier: "wrong-original" } };
    await expect(renderLocalMediaExport({ ...options, manifest: mismatch })).rejects.toThrow("does not match the clip’s original video");
    expect(requests("/jobs/render-export")).toHaveLength(0);
    await renderLocalMediaExport(options);
    expect(requests("/sources/clip-export")).toHaveLength(0);
    expect(requests("/jobs/render-export")).toHaveLength(1);
    const [request] = requests("/jobs/render-export");
    expect(request.body).toBe(file);
    expect(request.headers.has("x-football-science-source-id")).toBe(false);
    expect(exportSpec(request).preset).toBe("analysis-1080p");
  }
});

test("an explicit 720p player export still reuses a prepared source on older companions", async () => {
  const { options, requests } = await mockBridge({ capabilities: [reuse] });
  await renderLocalMediaExport({ ...options, manifest: { ...options.manifest, preset: "review-720p" } });
  const [job] = requests("/jobs/render-export");
  expect(job.headers.get("x-football-science-source-id")).toBe(sourceId(1));
  expect(job.body).toBeUndefined();
  expect(exportSpec(job).preset).toBe("review-720p");
});

test("general exports keep the binary render path", async () => {
  const { options, file, requests } = await mockBridge();
  await renderLocalMediaExport({ ...options, manifest: { ...options.manifest, exportId: "staff-review" } });
  expect(requests("/sources/clip-export")).toHaveLength(0);
  const [job] = requests("/jobs/render-export");
  expect(job.body).toBe(file);
  expect(job.headers.has("x-football-science-source-id")).toBe(false);
});

test("source validation failures never queue a render or fall back to a second upload", async () => {
  const { options, requests } = await mockBridge({ onRegister: () => Response.json({ sourceId: "bad/id" }) });
  const mismatch = { ...options.manifest, source: { localVideoIdentifier: "wrong-original" } };
  await expect(renderLocalMediaExport({ ...options, manifest: mismatch })).rejects.toThrow("does not match the clip’s original video");
  expect(requests("/sources/clip-export")).toHaveLength(0);
  await expect(renderLocalMediaExport(options)).rejects.toThrow("could not prepare the original video");
  expect(requests("/sources/clip-export")).toHaveLength(1);
  expect(requests("/jobs/render-export")).toHaveLength(0);

  const unreachable = await mockBridge();
  unreachable.options.win.fetch = async () => { throw new TypeError("Failed to fetch"); };
  await expect(renderLocalMediaExport(unreachable.options)).rejects.toThrow("Open it on this computer and try again.");
});
