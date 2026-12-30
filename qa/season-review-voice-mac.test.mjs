import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { voiceEngine } from "../src/modules/season-review/voice-engine.mjs";
import { withMacVoice } from "../src/modules/season-review/voice-mac.mjs";

function fixture(reply) {
  const calls = [], browser = [];
  const signal = new AbortController().signal;
  const handler = { async postMessage(message) {
    calls.push(message);
    const response = reply?.(message);
    if (response !== undefined) return response;
    return message.action === "open" ? { version: 1, ready: true } : { text: "vår bildup och mid-block" };
  } };
  const view = { location: { origin: "https://footballscience.xyz" }, setTimeout, clearTimeout,
    crypto: webcrypto, webkit: { messageHandlers: { footballScienceVoice: handler } } };
  view.top = view;
  const fallback = {
    prepare(download) { browser.push(download ? "download" : "cache"); return true; },
    clear() {}, transcribe(samples) { browser.push(samples.length); return "Fallback"; },
  };
  return { view, calls, signal, fallback, browser };
}

test("Only the Mac client on the trusted top-level page can select native speech", () => {
  for (const mode of ["web", "frame", "origin", "port"]) {
    const { view, fallback, calls } = fixture();
    if (mode === "web") delete view.webkit;
    if (mode === "frame") view.top = {};
    if (mode === "origin") view.location.origin += ".example";
    if (mode === "port") view.location.origin += ":8080";
    assert.equal(withMacVoice(view, fallback), fallback);
    assert.equal(calls.length, 0);
  }
});

test("Both editors send only mono samples and language boundaries after preparation", async () => {
  const { view, calls, signal } = fixture();
  for (const accurate of [true, false]) {
    const engine = voiceEngine(view, { reflection: true, accurate });
    const count = calls.length;
    await engine.prepare(false, signal);
    assert.equal(engine.native, true);
    assert.equal(calls.length, count + 1);
    const clip = new Float32Array(64000).fill(.125);
    clip.fill(0, 25000, 39000);
    const preview = await engine.preview(clip.slice(0, 25000), signal);
    assert.equal(preview, "vår build-up och mid block");
    assert.equal(await engine.transcribe(clip, signal, { mixedFootball: true }), preview);
    const run = calls.at(-1);
    assert.deepEqual(Object.keys(run).sort(), ["action", "cuts", "pcm", "preview", "session", "version"]);
    assert.equal(run.cuts.length, 1);
    const bytes = Buffer.from(run.pcm, "base64");
    assert.equal(bytes.readInt16LE(), 0);
    assert.equal(bytes.readInt16LE(8000 * 2), 4096);
    assert.equal(bytes.length, (clip.length + 16000) * 2);
    assert.equal(bytes.readInt16LE(bytes.length - 2), 0);
    assert.equal(Buffer.from(calls.at(-2).pcm, "base64").length, 25000 * 2);
    assert.equal(clip[0], .125);
    engine.clear();
    await Promise.resolve();
    assert.equal(calls.at(-1).action, "close");
  }
  assert.equal(new Set(calls.map(call => call.session)).size, 2);
});

test("A failed native run retains the entire input for a local, cache-only fallback", async () => {
  const { view, signal, fallback, browser } = fixture(message => {
    if (message.action === "run") throw new Error("Interrupted");
  });
  const engine = withMacVoice(view, fallback);
  assert.equal(await engine.prepare(false, signal), true);
  assert.equal(await engine.transcribe(new Float32Array(50000).fill(.2), signal), "Fallback");
  assert.deepEqual(browser, ["cache", 50000]);
  assert.equal(engine.native, false);
});

test("A cancelled preview cannot return a late partial or interfere with the last phrase", async () => {
  let release;
  const { view, calls, signal, fallback } = fixture(message => {
    if (message.preview) return new Promise(resolve => { release = resolve; });
  });
  const engine = withMacVoice(view, fallback);
  await engine.prepare(false, signal);
  const pending = engine.preview(new Float32Array(16000), signal, () => assert.fail("late text"));
  await new Promise(resolve => setImmediate(resolve));
  engine.stopPreview();
  engine.stopPreview();
  const nextTick = new Promise(resolve => setImmediate(() => resolve("blocked")));
  assert.equal(await Promise.race([pending, nextTick]), "");
  assert.equal(calls.filter(m => m.action === "cancel").length, 1);
  assert.equal(calls.at(-1).action, "cancel");
  assert.equal(await engine.transcribe(new Float32Array(16000).fill(.05), signal), "vår build-up och mid block");
  release({ text: "Late" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.at(-1).action, "run");
});

test("Closing or revoking access suppresses late local results and makes no fallback requests", async () => {
  let release;
  const { view, fallback, browser, calls } = fixture(message => {
    if (message.action === "run") return new Promise(resolve => { release = resolve; });
  });
  const engine = withMacVoice(view, fallback);
  const controller = new AbortController();
  await engine.prepare(false, controller.signal);
  const pending = engine.transcribe(new Float32Array(16000).fill(.25), controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  engine.clear();
  release({ text: "Stale" });
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(calls.at(-1).action, "close");
  assert.deepEqual(browser, []);
});

test("Closing during model startup does not close a subsequent session or load a browser model", async () => {
  let complete;
  const { view, calls, signal, browser, fallback } = fixture(message => {
    if (message.action === "open" && !complete) return new Promise(resolve => { complete = resolve; });
  });
  const engine = withMacVoice(view, fallback);
  const first = engine.prepare(false, signal);
  await new Promise(resolve => setImmediate(resolve));
  engine.clear();
  assert.equal(await engine.prepare(false, signal), true);
  complete({ version: 1, ready: true });
  await assert.rejects(first, /Expired/);
  assert.equal(engine.native, true);
  assert.deepEqual(browser, []);
  assert.deepEqual(calls.map(c => c.action), ["open", "close", "open"]);
  assert.notEqual(calls[0].session, calls[2].session);
  engine.clear();
});

test("A stalled draft is cancelled and the final pass still sees the original last word", async () => {
  const { view, calls, signal, browser, fallback } = fixture(message => {
    if (message.preview) return new Promise(() => {});
  });
  view.setTimeout = (fn, ms) => setTimeout(fn, ms === 6000 ? 1 : ms);
  const engine = withMacVoice(view, fallback);
  await engine.prepare(false, signal);
  const audio = new Float32Array(40000);
  audio[audio.length - 1] = .25;
  assert.equal(await engine.preview(audio, signal), "");
  assert.ok(await engine.transcribe(audio, signal));
  assert.deepEqual(calls.map(c => c.action), ["open", "run", "cancel", "run"]);
  assert.equal(Buffer.from(calls.at(-1).pcm, "base64").readInt16LE(audio.length * 2 - 2), 8192);
  assert.deepEqual(browser, []);
  engine.clear();
});

test("A stalled native final closes, a cache miss permits a fresh retry in the same editor", async () => {
  let stalled = true;
  const { view, calls, signal, fallback } = fixture(message => {
    if (message.action === "run" && stalled) return new Promise(() => {});
  });
  view.setTimeout = (fn, ms) => setTimeout(fn, ms === 60000 ? 1 : ms);
  fallback.prepare = () => false;
  const engine = withMacVoice(view, fallback);
  const samples = new Float32Array(16000).fill(.1);
  await engine.prepare(false, signal);
  await assert.rejects(engine.transcribe(samples, signal));
  assert.equal(calls.at(-1).action, "close");
  engine.clear();
  stalled = false;
  assert.ok(await engine.prepare(false, signal));
  assert.ok(await engine.transcribe(samples, signal));
  assert.deepEqual(calls.map(c => c.action), ["open", "run", "close", "open", "run"]);
  engine.clear();
});
