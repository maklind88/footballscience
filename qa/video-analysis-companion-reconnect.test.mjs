import assert from "node:assert/strict";
import test from "node:test";
import { createLocalVideoReference, revokeLocalVideoReference } from "../src/modules/video-analysis/services/localVideoBridgeService.js";
import { inspectLocalTrackingProvider, trackLocalObjects } from "../src/modules/video-analysis/services/localTrackingService.js";

let port = 48030;
const prompts = ["one", "two"].map(id => ({ id, startMs: 0, endMs: 1000 }));

function companion() {
  const base = `http://127.0.0.1:${++port}`;
  const calls = [];
  let sessionNumber = 0, currentSession, denial = 0;
  const win = {
    FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL: base,
    btoa: globalThis.btoa,
    fetch: async (url, options = {}) => {
      const path = new URL(url).pathname;
      const token = options.headers?.["x-football-science-session"];
      calls.push([path, token]);
      if (path === "/session") {
        currentSession = `session-${++sessionNumber}`;
        return Response.json({ sessionToken: currentSession, expiresAt: "2099-01-01T00:00:00Z" }, { status: 201 });
      }
      if (path === "/capabilities") {
        const status = denial || (token === currentSession ? 200 : 401);
        return Response.json({ capabilities: ["track-object", "track-objects"] }, { status });
      }
      if (path === "/jobs/track-objects") {
        assert.equal(token, currentSession);
        return Response.json({ statusUrl: `${base}/jobs/pair` }, { status: 202 });
      }
      if (path === "/jobs/pair") {
        assert.equal(token, currentSession);
        return Response.json({ job: { status: "succeeded", result: { trackingUrl: `${base}/tracking/pair.json` } } });
      }
      if (path === "/tracking/pair.json") {
        return Response.json({ tracks: prompts.map(prompt => ({ ...prompt, metadata: { promptId: prompt.id } })) });
      }
      assert.fail(`Unexpected Companion request: ${path}`);
    },
  };
  return { win, calls, restart() { currentSession = null; }, deny(status) { denial = status; } };
}

test("player selection becomes available after Companion restarts without reloading FS Player", async () => {
  const app = companion();
  assert.equal((await inspectLocalTrackingProvider(app.win)).batchAvailable, true);
  app.restart();
  assert.equal((await inspectLocalTrackingProvider(app.win)).batchAvailable, true);
  assert.deepEqual(app.calls.slice(2), [["/capabilities", "session-1"], ["/session", undefined], ["/capabilities", "session-2"]]);
});

test("a restart after player selection uses a fresh session and submits only one tracking job", async () => {
  const app = companion();
  await inspectLocalTrackingProvider(app.win);
  app.restart();
  const tracks = await trackLocalObjects({ win: app.win, prompts, clipId: "clip", videoId: "video", sourceArtifactId: "source" });
  assert.deepEqual(tracks.map(track => track.id), ["one", "two"]);
  assert.deepEqual(app.calls.filter(([path]) => path.startsWith("/jobs/")), [
    ["/jobs/track-objects", "session-2"], ["/jobs/pair", "session-2"],
  ]);
});

test("the Companion capability check retries 401 only once and does not retry 403", async () => {
  for (const [denial, requests] of [[401, 4], [403, 2]]) {
    const app = companion();
    app.deny(denial);
    assert.equal((await inspectLocalTrackingProvider(app.win)).batchAvailable, false);
    assert.equal(app.calls.length, requests);
  }
});

test("a previous Companion cannot trigger a full-file fallback for a selection", async () => {
  const { win, calls } = companion();
  Object.assign(win, { URL, document: { createElement: () => ({ canPlayType: () => "probably" }) } });
  const videoRef = await createLocalVideoReference(new File(["avc1"], "match.mp4", { type: "video/mp4" }), win);
  try {
    await assert.rejects(trackLocalObjects({ win, prompts, motionOnly: true, videoRef }), /Update FS Companion/);
    assert.equal(calls.some(([path]) => path.startsWith("/jobs/")), false);
  } finally {
    revokeLocalVideoReference(videoRef, win);
  }
});

test("multiple windows reuse only the exact file, retry expired references and reject changed bytes", async () => {
  const { win } = companion();
  Object.assign(win,{URL,document:{createElement:()=>({canPlayType:()=>"probably"})}});
  const first = new File(["avc1"],"match.mp4",{type:"video/mp4",lastModified:1});
  const second = new File(["avc2"],"match.mp4",{type:"video/mp4",lastModified:1});
  const sources = await Promise.all([first,second].map(file=>createLocalVideoReference(file,win)));
  const requests = [];
  const fetch = win.fetch;
  let expired=false, hash="a".repeat(64);
  win.fetch = async (url,opts) => {
    if (url.endsWith("/jobs/track-objects")) {
      requests.push(opts.body || opts.headers["x-football-science-tracking-source-id"]);
      if (expired && !opts.body) return Response.json({},{status:404});
    }
    if (url.endsWith("/jobs/pair")) return Response.json({job:{status:"succeeded",result:{
      sourceSha256:hash, sourceArtifactId:"prior",trackingUrl:new URL("/tracking/pair.json",url).href,
    }}});
    return fetch(url,opts);
  };
  const analyze = i=>trackLocalObjects({win,prompts,clipId:"clip",videoId:"video",videoRef:sources[i],reuseOriginal:true});
  try {
    await analyze(0); await analyze(0); await analyze(1);
    expired=true;
    await analyze(0);
    assert.deepEqual(requests,[first,"prior",second,"prior",first]);
    expired=false; hash="b".repeat(64);
    await assert.rejects(analyze(0),/Original video changed/);
  } finally {
    sources.forEach(source=>revokeLocalVideoReference(source,win));
  }
});
