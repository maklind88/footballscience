import test from "node:test";
import assert from "node:assert/strict";
import { voiceEngine } from "../src/modules/season-review/voice-engine.mjs";

function fixture({ offline, missing, failed, delay } = {}) {
  const calls = [], workers = [];
  class Worker {
    constructor(path) {
      workers.push(this);
      this.assets = path.endsWith("voice-download.mjs");
    }
    postMessage(message) {
      calls.push(message.type ?? message);
      const reply = data => queueMicrotask(() => this.onmessage?.({ data }));
      if (this.assets) {
        assert.equal(typeof message, "string");
        if (message === "check-reflection" && missing) return reply({ type: "permission" });
        if (message === "download-reflection" && failed) return reply({ type: "error" });
        const weights = { "config.json": new ArrayBuffer(2) };
        if (message.endsWith("-reflection")) weights["sv/config.json"] = new ArrayBuffer(2);
        return reply({ type: "files", files: weights });
      }
      if (message.type === "load" && !delay) reply({ type: "ready" });
    }
    terminate() { this.closed = true; }
  }
  const engine = voiceEngine({ Worker, navigator: { onLine: !offline }, setTimeout, clearTimeout },
    { reflection: true });
  return { engine, calls, workers, controller: new AbortController() };
}

test("Opening a reflection checks local weights once and the next recording reuses both recognizers", async () => {
  const { engine, calls, workers, controller } = fixture();
  assert.equal(await engine.prepare(false, controller.signal), true);
  assert.equal(await engine.prepare(false, controller.signal), true);
  assert.equal(engine.previousModel, false);
  assert.deepEqual(calls, ["check-reflection", "load"]);
  assert.equal(workers[0].closed, true);
  engine.clear();
  assert.ok(workers.every(w => w.closed));
});

test("If offline or an upgrade fails, the previous verified cache can still transcribe", async () => {
  for (const offline of [true, false]) {
    const { engine, calls, controller } = fixture({ offline, missing: true, failed: true });
    assert.equal(await engine.prepare(false, controller.signal), offline);
    if (!offline) assert.equal(await engine.prepare(true, controller.signal), true);
    assert.deepEqual(calls, ["check-reflection", ...(offline ? [] : ["download-reflection"]), "check", "load"]);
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
  assert.deepEqual(calls, ["check-reflection", "load"]);
});
