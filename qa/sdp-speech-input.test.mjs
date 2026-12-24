import test from "node:test";
import assert from "node:assert/strict";
import { speechAvailability, startSpeech } from "../src/modules/sdp/speech-input.mjs";

function fixture() {
  const errors = [], text = [], calls = [];
  let device;
  class LocalVoice {
    static async available(options) { calls.push(["probe", options]); return "downloadable"; }
    constructor() { device = this; }
    set processLocally(value) { this.local = value; }
    get processLocally() { return this.local; }
    start() { calls.push("start"); }
    stop() { calls.push("stop"); }
    abort() { calls.push("abort"); }
  }
  const win = { SpeechRecognition: LocalVoice };
  const handlers = { onError: e => errors.push(e), onText: line => text.push(line), onStart: () => calls.push("ready") };
  return { win, LocalVoice, handlers, errors, text, calls, get device() { return device; } };
}

const part = (transcript, isFinal = true) => ({ isFinal, 0: { transcript } });

test("Language probes never install packs or open the microphone", async () => {
  const f = fixture();
  const options = { langs: ["sv-SE"], processLocally: true };
  assert.equal(await speechAvailability(f.win, "sv-SE"), "unavailable");
  assert.deepEqual(f.calls, [["probe", options]]);
  assert.equal(f.device, undefined);
  f.LocalVoice.available = async () => "available";
  assert.equal(await speechAvailability(f.win, "en-US"), "available");
  f.LocalVoice.available = async () => { throw new Error("policy"); };
  assert.equal(await speechAvailability(f.win, "en-US"), "unavailable");
});

test("Unsupported, non-local and denied speech implementations fail closed", async () => {
  const f = fixture();
  class Remote { static async available() { return "available"; } start() { f.calls.push("remote"); } }
  class IgnoresFlag extends f.LocalVoice { get processLocally() { return false; } set processLocally(_) {} }
  const legacy = { webkitSpeechRecognition: Remote };
  assert.equal(await speechAvailability(legacy, "en-US"), "unavailable");
  assert.equal(await speechAvailability(f.win, "fr-FR"), "unavailable");
  for (const win of [legacy, { SpeechRecognition: IgnoresFlag }, { ...f.win, isSecureContext: false }]) {
    startSpeech(win, "en-US", f.handlers);
    await Promise.resolve();
  }
  assert.equal(f.errors.length, 3);
  assert.ok(f.errors.every(e => e.includes("unavailable")));
  assert.ok(!f.calls.some(c => c === "remote" || c === "start"));
  f.LocalVoice.prototype.start = () => { throw new DOMException("private detail", "NotAllowedError"); };
  startSpeech(f.win, "sv-SE", f.handlers);
  await Promise.resolve();
  assert.match(f.errors.at(-1), /Allow microphone/);
  assert.doesNotMatch(f.errors.at(-1), /private detail/);
});

test("Continuous local recognition keeps each final utterance once, including words flushed by stop", async () => {
  const f = fixture();
  const session = startSpeech(f.win, "sv-SE", f.handlers);
  const d = f.device;
  assert.equal(d.lang, "sv-SE");
  assert.equal(d.processLocally, true);
  assert.equal(d.continuous, true);
  assert.equal(d.interimResults, false);
  d.onstart();
  d.onresult({ results: [part("  Nästa steg? "), part("kanske", false)] });
  d.onresult({ results: [part("Nästa steg?"), part("Ja"), part("Ja")] });
  assert.deepEqual(f.text, ["Nästa steg?", "Ja", "Ja"]);
  const pending = session.stop();
  assert.equal(session.stop(), pending);
  d.onresult({ results: [part("Nästa steg?"), part("Ja"), part("Ja"), part("På fredag.")] });
  d.onend();
  await pending;
  session.abort();
  assert.deepEqual(f.calls, ["start", "ready", "stop"]);
  assert.deepEqual(f.text, ["Nästa steg?", "Ja", "Ja", "På fredag."]);
  assert.deepEqual(f.errors, []);
});

test("Cancellation silences late callbacks, including during a pending stop", async () => {
  const f = fixture();
  const session = startSpeech(f.win, "en-US", f.handlers);
  const { onstart, onresult, onerror, onend } = f.device;
  const pending = session.stop();
  session.abort();
  session.abort();
  onstart();
  onresult({ results: [part("private")] });
  onerror({ error: "aborted" });
  onend();
  await pending;
  assert.deepEqual(f.calls, ["start", "stop", "abort"]);
  assert.deepEqual([f.errors, f.text], [[], []]);
});

test("Interruption reports once and never re-opens the microphone", async () => {
  const f = fixture();
  const session = startSpeech(f.win, "en-US", f.handlers);
  const { onend, onerror } = f.device;
  onend();
  onerror({ error: "network" });
  await session.stop();
  assert.deepEqual(f.calls, ["start"]);
  assert.equal(f.errors.length, 1);
  assert.match(f.errors[0], /unexpectedly/);
});

test("A device which never finishes is aborted before review", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture();
  const session = startSpeech(f.win, "en-US", f.handlers);
  const pending = session.stop();
  t.mock.timers.tick(2100);
  await pending;
  assert.deepEqual(f.calls, ["start", "stop", "abort"]);
  assert.match(f.errors[0], /last sentence/);
});
