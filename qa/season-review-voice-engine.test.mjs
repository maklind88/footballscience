import test from "node:test";
import assert from "node:assert/strict";
import { voiceEngine } from "../src/modules/season-review/voice-engine.mjs";

function fixture({ offline, missing, failed, delay, initialization, runtime, noPrevious } = {}) {
  const calls = [], workers = [];
  class Worker {
    constructor(path) {
      workers.push(this);
      this.assets = path.endsWith("voice-download.mjs");
    }
    postMessage(message, transfer) {
      calls.push(message.type ?? message);
      const reply = data => queueMicrotask(() => this.onmessage?.({ data }));
      if (this.assets) {
        assert.equal(typeof message, "string");
        if (message === "check-reflection" && noPrevious) return reply({ type: "permission" });
        if (message === "check-accurate-reflection" && missing) return reply({ type: "permission" });
        if (message === "download-accurate-reflection" && failed) return reply({ type: "error" });
        const weights = { "config.json": new ArrayBuffer(2) };
        if (message.endsWith("-reflection")) weights["sv/config.json"] = new ArrayBuffer(2);
        return reply({ type: "files", files: weights });
      }
      if (message.type === "load") {
        this.previous = !message.accurate;
        if (initialization && !this.previous) return reply({ type: "error" });
        if (!delay) reply({ type: "ready" });
      }
      if (message.type === "run") {
        const audio = structuredClone(message.samples, { transfer });
        if (runtime && !this.previous) return reply({ type: "error" });
        reply({ type: "result", text: Array.from(audio).join(" ") });
      }
    }
    terminate() { this.closed = true; }
  }
  const engine = voiceEngine({ Worker, navigator: { onLine: !offline }, setTimeout, clearTimeout },
    { reflection: true, accurate: true });
  return { engine, calls, workers, controller: new AbortController() };
}

test("Recording checks local weights once and the next recording reuses both recognizers", async () => {
  const { engine, calls, workers, controller } = fixture();
  assert.equal(await engine.prepare(false, controller.signal), true);
  assert.equal(await engine.prepare(false, controller.signal), true);
  assert.equal(engine.previousModel, false);
  assert.deepEqual(calls, ["check-accurate-reflection", "load"]);
  assert.equal(workers[0].closed, true);
  engine.clear();
  assert.ok(workers.every(w => w.closed));
});

test("If offline or an upgrade fails, the previous verified cache can still transcribe", async () => {
  for (const offline of [true, false]) {
    const { engine, calls, controller } = fixture({ offline, missing: true, failed: true });
    assert.equal(await engine.prepare(false, controller.signal), offline);
    if (!offline) assert.equal(await engine.prepare(true, controller.signal), true);
    assert.deepEqual(calls, ["check-accurate-reflection", ...(offline ? [] : ["download-accurate-reflection"]), "check-reflection", "load"]);
    assert.equal(engine.previousModel, true);
    engine.clear();
  }
});

test("Closing during warm-up retires both workers without a download or late activation", async () => {
  const { engine, workers, calls, controller } = fixture({ delay: true });
  const loading = engine.prepare(false, controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(loading);
  assert.ok(workers.every(w => w.closed));
  assert.deepEqual(calls, ["check-accurate-reflection", "load"]);
});

test("A large model failing to load or run falls back locally and retains the original audio exactly once", async () => {
  for (const initialization of [false, true]) {
    const { engine, calls, workers, controller } = fixture({ initialization, runtime: true });
    const { signal } = controller;
    await engine.prepare(false, signal);
    assert.equal(await engine.transcribe(new Float32Array([.5, .25]), signal), "0.5 0.25");
    assert.deepEqual(calls, ["check-accurate-reflection", "load", ...(initialization ? [] : ["run"]),
      "check-reflection", "load", "run"]);
    assert.equal(engine.previousModel, true);
    assert.equal(workers[1].closed, true);
    engine.clear();
    assert.ok(workers.every(w => w.closed));
  }
});

test("Only an existing verified cache can be used offline, including pre-bilingual installations", async () => {
  const { engine, controller, calls } = fixture({ offline: true, missing: true, noPrevious: true });
  assert.equal(await engine.prepare(false, controller.signal), true);
  assert.deepEqual(calls, ["check-accurate-reflection", "check-reflection", "check", "load"]);
  assert.equal(engine.previousModel, true);
  engine.clear();
});

test("The shared conversation recorder requests only its original compact bilingual model", async () => {
  const calls = [];
  class Worker {
    postMessage(message) {
      calls.push(message.type || message);
      if (message.type === "load" || message.type === "run") assert.ok(!message.accurate);
      const reply = message === "check-reflection" ? { type: "files", files: {} }
        : message.type === "load" ? { type: "ready" } : { type: "result", text: "Local" };
      queueMicrotask(() => this.onmessage({ data: reply }));
    }
    terminate() {}
  }
  const engine = voiceEngine({ Worker, setTimeout, clearTimeout }, { reflection: true, accurate: false });
  const { signal } = new AbortController();
  assert.equal(await engine.prepare(false, signal), true);
  assert.equal(engine.previousModel, false);
  assert.equal(await engine.transcribe(new Float32Array([.1]), signal, { mixedFootball: true }), "Local");
  assert.deepEqual(calls, ["check-reflection", "load", "run"]);
  engine.clear();
});

test("Finish bounds a stalled preview even if the local decoder never returns a final message", async () => {
  let shortTimer, worker;
  class Worker {
    constructor(path) { if (path.endsWith("voice-transcribe.mjs")) worker = this; }
    terminate() { this.retired = true; }
    postMessage(request) {
      const reply = data => queueMicrotask(() => this.onmessage?.({ data }));
      if (request === "check-reflection") return reply({ type: "files", files: {} });
      if (request.type === "load") return reply({ type: "ready" });
      assert.equal(request.preview, true);
      reply({ type: "partial", partial: "Working" });
    }
  }
  const engine = voiceEngine({
    Worker, clearTimeout, setTimeout(callback, delay) {
      if (delay < 5000) shortTimer = callback;
      return setTimeout(callback, delay);
    },
  }, { reflection: true });
  const { signal } = new AbortController();
  await engine.prepare(false, signal);
  const lines = [];
  const result = engine.preview(new Float32Array(16000), signal, line => lines.push(line));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(lines, ["Working"]);
  assert.equal(shortTimer, undefined);
  engine.stopPreview();
  shortTimer();
  await assert.rejects(result, /processing stopped/);
  assert.equal(worker.onmessage, null);
  engine.clear();
  assert.equal(worker.retired, true);
});
