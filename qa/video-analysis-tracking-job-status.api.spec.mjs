import { test, expect } from "@playwright/test";
import { fetchTrackingJobStatus } from "../src/modules/video-analysis/services/trackingJobStatusService.js";
import { trackLocalObjects } from "../src/modules/video-analysis/services/localTrackingService.js";
import { readFileSync } from "node:fs";

test("a reset while reading status retries the same job and session without submitting another job", async () => {
  const calls = [], waits = [];
  const response = await fetchTrackingJobStatus("http://127.0.0.1:47831/jobs/existing", "session", {
    wait: async ms => { waits.push(ms); },
    fetcher: async (url, options) => {
      calls.push({ url, method: options.method, headers: options.headers });
      if (calls.length < 3) throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
      return Response.json({ job: { status: "succeeded" } });
    },
  });
  expect(response.payload.job.status).toBe("succeeded");
  expect(waits).toEqual([450, 900]);
  expect(calls).toEqual(Array.from({ length: 3 }, () => ({ url: "http://127.0.0.1:47831/jobs/existing", method: "GET",
    headers: { "x-football-science-session": "session" } })));
});

test("a two-player batch returns both tracks after a failed status read without resubmitting", async () => {
  const baseUrl = "http://127.0.0.1:47831";
  const session = "tracking-session";
  const calls = [];
  const prompts = ["first", "second"].map(id => ({ id, startMs: 0, endMs: 1000 }));
  const win = {
    FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL: baseUrl,
    btoa: globalThis.btoa,
    fetch: async (url, options = {}) => {
      const path = new URL(url).pathname;
      if (path === "/session") return Response.json({ sessionToken: session, expiresAt: "2099-01-01T00:00:00.000Z" });
      if (path === "/capabilities") return Response.json({ capabilities: ["track-objects"] });
      calls.push([options.method || "GET", path]);
      if (path === "/jobs/track-objects") return Response.json({ statusUrl: baseUrl + "/jobs/pair" }, { status: 202 });
      if (path === "/jobs/pair") {
        expect(options.headers["x-football-science-session"]).toBe(session);
        if (calls.length === 2) return Response.json({}, { status: 503 });
        return Response.json({ job: { status: "succeeded", result: { trackingUrl: baseUrl + "/tracking/pair.json" } } });
      }
      if (path === "/tracking/pair.json") return Response.json({
        tracks: prompts.map(({ id, startMs, endMs }) => ({ id, startMs, endMs, metadata: { promptId: id } })),
      });
      throw new Error("Unexpected tracking request: " + path);
    },
  };
  const tracks = await trackLocalObjects({ win, prompts, clipId: "clip", videoId: "video", sourceArtifactId: "source" });
  expect(tracks.map(track => track.id)).toEqual(["first", "second"]);
  expect(calls).toEqual([["POST", "/jobs/track-objects"], ["GET", "/jobs/pair"], ["GET", "/jobs/pair"], ["GET", "/tracking/pair.json"]]);
});

test("temporary HTTP failures get a bounded retry, while authorization and missing-job failures do not", async () => {
  for (const status of [408, 429, 502, 503, 504, 400, 401, 403, 404, 409, 410, 500]) {
    let calls = 0;
    const temporary = [408, 429, 502, 503, 504].includes(status);
    const response = await fetchTrackingJobStatus("http://localhost/jobs/same", "same-session", {
      wait: async () => {}, fetcher: async () => { calls++; return Response.json({ error: "unavailable" }, { status }); },
    });
    expect(response.status).toBe(status);
    expect(calls).toBe(temporary ? 4 : 1);
  }
});

test("persistent transport errors stop after three retries", async () => {
  let calls = 0;
  await expect(fetchTrackingJobStatus("http://localhost/jobs/same", "session", { wait: async () => {},
    fetcher: async () => { calls++; throw new TypeError("offline"); },
  })).rejects.toThrow("offline");
  expect(calls).toBe(4);
});

test("a connection reset during the response body retries the same status read", async () => {
  let calls = 0;
  const result = await fetchTrackingJobStatus("http://localhost/jobs/same", "session", { wait: async () => {},
    fetcher: async () => {
      calls++;
      return calls === 1 ? { ok: true, status: 200, json: async () => { throw new TypeError("terminated"); } }
        : Response.json({ job: { status: "running" } });
    },
  });
  expect(calls).toBe(2);
  expect(result.payload.job.status).toBe("running");
});

test("body reads remain bounded and cancellable after response headers arrive", async () => {
  let calls = 0;
  await expect(fetchTrackingJobStatus("http://localhost/jobs/same", "session", { timeoutMs: 5, wait: async () => {},
    fetcher: async (_url, options) => {
      calls++;
      return { ok: true, status: 200, json: () => new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
      }) };
    },
  })).rejects.toMatchObject({ name: "TimeoutError" });
  expect(calls).toBe(4);
  const controller = new AbortController();
  await expect(fetchTrackingJobStatus("http://localhost/jobs/same", "session", { signal: controller.signal,
    fetcher: async () => ({ ok: true, status: 200, json: async () => { controller.abort(); throw controller.signal.reason; } }),
  })).rejects.toMatchObject({ name: "AbortError" });
});

test("malformed JSON and terminal HTTP failures do not consume the retry budget", async () => {
  let calls = 0;
  const result = await fetchTrackingJobStatus("http://localhost/jobs/same", "session", {
    fetcher: async () => { calls++; return new Response("not JSON", { status: 200 }); },
  });
  expect(result.payload).toEqual({});
  expect(calls).toBe(1);
  await expect(fetchTrackingJobStatus("http://localhost/jobs/same", "session", {
    fetcher: async () => {
      calls++;
      return { ok: false, status: 403, json: async () => { throw new TypeError("body terminated"); } };
    },
  })).rejects.toThrow("body terminated");
  expect(calls).toBe(2);
});

test("programming errors do not trigger connection retries", async () => {
  let calls = 0;
  await expect(fetchTrackingJobStatus("http://localhost/jobs/same", "session", { wait: async () => {},
    fetcher: async () => { calls++; throw new Error("unexpected implementation failure"); },
  })).rejects.toThrow("unexpected implementation failure");
  expect(calls).toBe(1);
});

test("cancelling during a status request aborts immediately without retry", async () => {
  const controller = new AbortController(); let calls = 0;
  const pending = fetchTrackingJobStatus("http://localhost/jobs/same", "session", {
    signal: controller.signal, wait: async () => { throw new Error("must not retry"); },
    fetcher: async (_url, options) => {
      calls++;
      return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true }));
    },
  });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(calls).toBe(1);
});

test("cancelling during backoff cannot make another status request", async () => {
  const controller = new AbortController(); let calls = 0;
  await expect(fetchTrackingJobStatus("http://localhost/jobs/same", "session", {
    signal: controller.signal, wait: async () => { controller.abort(); },
    fetcher: async () => { calls++; throw new TypeError("offline"); },
  })).rejects.toMatchObject({ name: "AbortError" });
  expect(calls).toBe(1);
});

test("hung status requests have per-attempt timeouts and a finite retry budget", async () => {
  let calls = 0;
  await expect(fetchTrackingJobStatus("http://localhost/jobs/same", "session", { timeoutMs: 5, wait: async () => {},
    fetcher: async (_url, options) => {
      calls++;
      return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true }));
    },
  })).rejects.toMatchObject({ name: "TimeoutError" });
  expect(calls).toBe(4);
});

test("only job status polling consumes the retry helper", () => {
  const source = readFileSync(new URL("../src/modules/video-analysis/services/localTrackingService.js", import.meta.url), "utf8");
  expect(source.match(/await fetchTrackingJobStatus\(/g)).toHaveLength(1);
  expect(source.slice(source.indexOf("async function queueTrackingJob"))).not.toContain("fetchTrackingJobStatus(");
});
