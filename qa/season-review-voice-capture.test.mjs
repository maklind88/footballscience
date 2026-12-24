import assert from "node:assert/strict";
import test from "node:test";
import { decodeSpeech, startCapture } from "../src/modules/season-review/voice-capture.mjs";

function fixture() {
  const controller = new AbortController();
  const events = { releases: 0, unexpected: 0, starts: 0 };
  const track = { stop() { events.releases++; } };
  const view = {
    Blob, setTimeout, clearTimeout,
    navigator: { mediaDevices: {
      async getUserMedia(options) {
        assert.deepEqual(options, { audio: true });
        return { getTracks: () => [track] };
      },
    } },
    MediaRecorder: class {
      start() { events.starts++; events.recorder = this; this.state = "recording"; }
      stop() { this.state = "inactive"; }
      chunk(text) { this.ondataavailable({ data: new Blob([text]) }); }
    },
  };
  const open = () => startCapture(view, {
    signal: controller.signal, onEnded: () => events.unexpected++,
  });
  return { open, events, controller };
}

test("Stop releases the microphone immediately and waits for the last chunk exactly once", async () => {
  const { open, events } = fixture();
  const capture = await open();
  events.recorder.chunk("first");
  const result = capture.stop();
  assert.equal(events.releases, 1);
  assert.equal(capture.stop(), result);
  events.recorder.chunk("last");
  events.recorder.onstop();
  assert.equal(await (await result).text(), "firstlast");
  assert.equal(events.unexpected, 0);
  assert.equal(events.releases, 1);
});

test("Microphone permission arriving after cancellation cannot start the recorder", async () => {
  const { open, events, controller } = fixture();
  const pending = open();
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.deepEqual(events, { releases: 1, starts: 0, unexpected: 0 });
});

for (const finishing of [false, true]) {
  test("Aborting a hidden editor discards " + (finishing ? "a pending result" : "an active recording"), async () => {
    const { open, events, controller } = fixture();
    const capture = await open();
    events.recorder.chunk("draft");
    if (finishing) capture.stop();
    controller.abort();
    assert.equal(events.releases, 1);
    assert.equal(events.recorder.state, "inactive");
    events.recorder.chunk("late");
    events.recorder.onstop();
    await assert.rejects(capture.stop(), { name: "AbortError" });
    assert.equal(events.unexpected, 0);
  });
}

test("A recorder error or oversized chunk releases the device and notifies the editor once", async () => {
  for (const oversized of [false, true]) {
    const { open, events } = fixture();
    const capture = await open();
    if (oversized) events.recorder.ondataavailable({ data: { size: 13 * 1024 * 1024 } });
    else events.recorder.onerror();
    events.recorder.onstop();
    await assert.rejects(capture.stop(), oversized ? /too large/ : /microphone/);
    assert.equal(events.releases, 1);
    assert.equal(events.unexpected, 1);
  }
});

test("The decoder rejects silence and excessively long clips before transcription", async () => {
  const decoded = { duration: 1, length: 16_000, numberOfChannels: 1, getChannelData: () => new Float32Array(16_000) };
  const view = { OfflineAudioContext: class {
    constructor(channels, length, rate) { assert.equal(rate, 16_000); }
    async decodeAudioData() { return decoded; }
  } };
  const input = new Blob(["mock"]);
  await assert.rejects(decodeSpeech(view, input), /No clear audio/);
  decoded.duration = 122;
  await assert.rejects(decodeSpeech(view, input), /too large/);
});
