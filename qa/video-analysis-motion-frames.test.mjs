import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { motionTimes } from "../src/modules/video-analysis/services/motionFrames.js";
import { inspectLocalTrackingProvider } from "../src/modules/video-analysis/services/localTrackingService.js";
import { MOTION_FRAMES, MOTION_FRAME_BYTES } from "../src/modules/video-analysis/services/bodyMotionContract.mjs";
import { createLocalVideoServer } from "../desktop/local-video-app/local-video-server/server.mjs";
import { createLocalVideoServerConfig } from "../desktop/local-video-app/local-video-server/config.mjs";
import { isMotionSelection } from "../desktop/local-video-app/local-video-server/motion-selection.mjs";

const prompt = {
  id: "A", entityType: "player", bodyMotion: true, motionFrames: MOTION_FRAMES,
  startMs: 9000, endMs: 12000, promptAtMs: 10000,
  sourceStartMs: 6180000, sourceEndMs: 6183000, sourcePromptAtMs: 6181000,
  box: { left: .1, top: .2, width: .1, height: .2 },
};

test("every sampled time stays within the chosen camera range, including a late anchor", () => {
  const start = prompt.sourceStartMs;
  for (const length of [3000, 5000, 10000, 15000, 30000]) {
    const end = start + length;
    for (const at of [start, start+21, start+88, start+2771, end-3, end]) {
      const times = motionTimes({ ...prompt, sourceEndMs: end, sourcePromptAtMs: at });
      assert.ok(times.includes(Math.min(end-1, at)));
      assert.ok(times.length <= 242);
      assert.ok(times.every((ms, i) => ms >= start && ms < end && (!i || (ms > times[i-1] && ms-times[i-1] <= 125))));
    }
  }
  assert.throws(() => motionTimes({ ...prompt, sourceEndMs: start+30001 }));
  assert.throws(() => isMotionSelection([prompt], "stored-original", 0));
  assert.throws(() => isMotionSelection([prompt], "", MOTION_FRAME_BYTES+1));
  assert.throws(() => isMotionSelection([prompt, { ...prompt, motionFrames: undefined }], "", 100));
});

test("temporary inputs disappear on success, failure and cancellation, including the queue", async t => {
  const cacheDir = await mkdtemp(path.join(os.tmpdir(), "fs-motion-test-"));
  const config = { ...createLocalVideoServerConfig({}, { homeDir: cacheDir }), cacheDir, maxConcurrentJobs: 1 };
  const local = createLocalVideoServer({
    config, trackingEngine: { available: () => false },
    bodyMotion: {
      available: async () => true,
      async selection(input, targets, signal) {
        if (targets[0].id === "hold") await delay(10000, null, { signal });
        if (targets[0].id === "bad") return [[]];
        return targets.map(() => [9000, 9125, 9625].map(atMs => ({
          atMs, x: .5, y: .5, width: .1, height: .2, confidence: .8,
          joints: [[11,.5,.4], [12,.54,.4], [13,.48,.5]],
        })));
      },
    },
  });
  t.after(async () => { await local.close(); await rm(cacheDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${(await local.listen(0)).port}`;
  const origin = "https://footballscience.xyz";
  const session = await (await fetch(base+"/session", { method: "POST", headers: { origin } })).json();
  const headers = { origin, "x-football-science-session": session.sessionToken };
  const provider = await inspectLocalTrackingProvider({
    FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL: base,
    fetch: (url, init) => fetch(url, { ...init, headers: { ...init.headers, origin } }),
  });
  assert.equal(provider.motionFramesAvailable, true);
  assert.equal(provider.available, false);
  assert.equal(provider.bodyMotionAvailable, false);
  assert.equal(provider.batchAvailable, false);
  const original = await fetch(base+"/jobs/track-object", {
    method: "POST", body: "original", headers: {
      ...headers, "x-football-science-tracking-prompt": Buffer.from(JSON.stringify({ ...prompt, motionFrames: undefined })).toString("base64url"),
    },
  });
  assert.equal(original.status, 501);
  async function post(id, pair = false) {
    const p = { ...prompt, id, bodyMotion: !pair };
    const suffix = pair ? "s" : "";
    const value = pair ? [p, { ...p, id: "B" }] : p;
    const response = await fetch(base+"/jobs/track-object"+suffix, {
      method: "POST", body: "test packet", headers: {
        ...headers, ["x-football-science-tracking-prompt"+suffix]: Buffer.from(JSON.stringify(value)).toString("base64url"),
      },
    });
    const data = await response.json();
    assert.equal(response.status, 202, data.error);
    return data.job.id;
  }
  async function wait(id, status) {
    for (let i=0; i<200; i++) {
      const job = local.jobs.get(id);
      if (job.status === status) return job;
      await delay(10);
    }
    assert.fail(JSON.stringify(local.jobs.get(id)));
  }
  for (const pair of [false, true]) {
    const id = await post("A", pair);
    const { result } = await wait(id, "succeeded");
    assert.equal(result.sourceArtifactId, "");
    assert.equal(result.trackCount, pair ? 2 : 1);
    assert.equal(result.segmentCount, pair ? 4 : 2);
    assert.deepEqual(await readdir(path.join(cacheDir,id)), [pair ? "tracks.json" : "track.json"]);
  }
  const bad = await post("bad");
  await wait(bad, "failed");
  const active = await post("hold");
  const queued = await post("next");
  await wait(queued, "queued");
  for (const id of [queued, active]) {
    assert.equal((await fetch(base+"/jobs/"+id, { method: "DELETE", headers })).status, 202);
    await wait(id, "cancelled");
  }
  for (const id of [bad, active, queued]) assert.ok(!(await readdir(cacheDir)).includes(id));
});
