import assert from "node:assert/strict";
import test from "node:test";
import { decodeSpeech, startCapture } from "../src/modules/season-review/voice-capture.mjs";

function fixture() {
  const controller = new AbortController();
  const events = { releases: 0, unexpected: 0, starts: 0 };
  const track = new EventTarget();
  track.stop = () => { events.releases++; };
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
  const open = options => startCapture(view, {
    ...options,
    signal: controller.signal, onEnded(error) { events.unexpected++; events.warning = error; },
  });
  return { open, events, controller, view, track };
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

test("Mac requests permission during Record and starts with the worklet unless dismissed", async () => {
  for (const cancel of [true, false]) {
    const { view, open, controller, events } = fixture();
    let permissions = 0, ready;
    const original = view.navigator.mediaDevices.getUserMedia;
    view.navigator.mediaDevices.getUserMedia = options => { permissions++; return original(options); };
    const pending = open({ primed: new Promise(resolve => { ready = resolve; }) });
    assert.equal(permissions, 1);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(events.starts, 0);
    if (cancel) {
      controller.abort();
      assert.equal(events.releases, 1);
      ready();
      await assert.rejects(pending, { name: "AbortError" });
      assert.equal(events.starts, 0);
    } else {
      ready();
      await pending;
      assert.equal(events.starts, 1);
      controller.abort();
    }
    assert.equal(events.releases, 1);
  }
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
  await assert.rejects(decodeSpeech(view, input), { code: "NO_SPEECH", message: /No clear audio/ });
  decoded.duration = 122;
  await assert.rejects(decodeSpeech(view, input), /too large/);
});

function conversation() {
  const setup = fixture();
  const { view, open, events } = setup;
  const timers = new Map();
  const segments = [];
  let clock = 0;
  let permissions = 0;
  const request = view.navigator.mediaDevices.getUserMedia;
  view.navigator.mediaDevices.getUserMedia = options => {
    assert.equal(++permissions, 1);
    return request(options);
  };
  view.performance = { now: () => clock };
  view.setTimeout = (fn, delay) => {
    const id = Symbol();
    timers.set(id, { fn, at: clock + delay });
    return id;
  };
  view.clearTimeout = id => timers.delete(id);
  function advance(ms) {
    const end = clock + ms;
    for (const [id, { fn, at }] of timers) {
      if (at > end) continue;
      timers.delete(id);
      clock = at;
      fn();
    }
    clock = end;
    return events.recorder;
  }
  return { ...setup, timers, advance, segments, start: retainedBytes => open({ onSegment: blob => segments.push(blob), retainedBytes }) };
}

test("Three minutes on one stream produces complete ordered clips and a separate final blob", async () => {
  const { events, start, segments, advance, timers } = conversation();
  const capture = await start();
  const first = events.recorder;
  first.chunk("one");
  const second = advance(90_000);
  assert.equal(first.state, "inactive");
  assert.equal(second.state, "recording");
  first.chunk("!");
  first.onstop();
  second.chunk("two");
  const last = advance(90_000);
  assert.equal(events.starts, 3);
  assert.equal(events.releases, 0);
  assert.equal(second.state, "inactive");
  last.chunk("three");
  advance(1000);
  const final = capture.stop();
  assert.equal(capture.stop(), final);
  assert.equal(events.releases, 1);
  last.chunk("!");
  last.onstop();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(segments.length, 1);
  second.chunk("!");
  second.onstop();
  assert.equal(await (await final).text(), "three!");
  assert.deepEqual(await Promise.all(segments.map(blob => blob.text())), ["one!", "two!"]);
  assert.equal(timers.size, 0);
  assert.equal(events.unexpected, 0);
});

test("Only stopping at rollover permits an empty last clip", async () => {
  for (const elapsed of [0, 90_000, 92_000]) {
    const { events, start, segments, advance } = conversation();
    const capture = await start();
    if (elapsed) {
      const first = events.recorder;
      first.chunk("full");
      advance(elapsed);
      first.onstop();
    }
    const final = capture.stop();
    events.recorder.onstop();
    if (elapsed === 90_000) {
      assert.equal(await final, null);
      assert.equal(await segments[0].text(), "full");
    } else await assert.rejects(final, /microphone/);
    assert.equal(events.releases, 1);
  }
});

test("Conversation cancellation ignores late permission and closing clips", async () => {
  for (const when of ["permission", "rotating", "stopping"]) {
    const { controller, start, events, advance, segments, timers } = conversation();
    const pending = start();
    if (when === "permission") {
      controller.abort();
      await assert.rejects(pending, { name: "AbortError" });
      assert.equal(events.starts, 0);
    } else {
      const capture = await pending;
      const first = events.recorder;
      first.chunk("discard");
      const next = advance(90_000);
      if (when === "stopping") capture.stop();
      controller.abort();
      assert.equal(next.state, "inactive");
      first.onstop();
      next.chunk("late");
      next.onstop();
      await assert.rejects(capture.stop(), { name: "AbortError" });
    }
    assert.equal(timers.size, 0);
    assert.equal(events.releases, 1);
    assert.equal(events.unexpected, 0);
    assert.deepEqual(segments, []);
  }
});

test("Track loss stops immediately but preserves all available audio and reports the interruption once", async () => {
  for (const event of ["mute", "ended", "recorder-first"]) {
    const { start, events, advance, segments, timers, track } = conversation();
    const capture = await start();
    const first = events.recorder;
    first.chunk("first");
    const current = advance(90_000);
    current.chunk("last");
    if (event === "recorder-first") {
      current.chunk("!");
      current.onstop();
    } else track.dispatchEvent(new Event(event));
    assert.equal(current.state, "inactive");
    assert.equal(events.releases, 1);
    assert.equal(events.unexpected, 1);
    assert.match(events.warning.message, /microphone/);
    const result = capture.stop();
    track.dispatchEvent(new Event("ended"));
    current.chunk("!");
    current.onstop();
    first.onstop();
    assert.equal(await (await result).text(), "last!");
    assert.equal(await segments[0].text(), "first");
    assert.equal(events.unexpected, 1);
    assert.equal(events.releases, 1);
    assert.equal(timers.size, 0);
  }
});

test("A lost track without any closing event can be handled after the timeout", async () => {
  const { start, events, advance, timers, track } = conversation();
  const capture = await start();
  track.dispatchEvent(new Event("mute"));
  assert.equal(events.releases, 1);
  advance(5000);
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(capture.stop(), /microphone/);
  assert.equal(events.unexpected, 1);
  assert.equal(timers.size, 0);
});

test("Recorder failure or a missing stop event end the conversation exactly once", async () => {
  for (const event of ["error", "timeout", "restart"]) {
    const { start, events, view, advance, timers, track } = conversation();
    const capture = await start();
    if (event === "restart") view.MediaRecorder = class { start() { throw Error("restart failed"); } };
    if (event === "error") events.recorder.onerror();
    else advance(95_000);
    await new Promise(resolve => setImmediate(resolve));
    track.dispatchEvent(new Event("ended"));
    events.recorder.onstop();
    await assert.rejects(capture.stop(), event === "restart" ? /restart failed/ : /microphone/);
    assert.equal(events.unexpected, 1);
    assert.equal(events.releases, 1);
    assert.equal(timers.size, 0);
  }
});

test("Conversation byte limit applies across independently valid clips", async () => {
  const { start, events, advance, timers } = conversation();
  const capture = await start();
  for (let i = 0; i < 10; i++) {
    const current = events.recorder;
    current.ondataavailable({ data: { size: 12 * 1024 * 1024 } });
    advance(90_000);
    current.onstop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(events.releases, 0);
  }
  events.recorder.ondataavailable({ data: { size: 6 * 1024 * 1024 } });
  await assert.rejects(capture.stop(), /too large/);
  assert.equal(events.unexpected, 1);
  assert.equal(events.releases, 1);
  assert.equal(timers.size, 0);
});

test("Resuming a conversation counts the audio already retained in that editor", async () => {
  const { start, events } = conversation();
  const capture = await start(120 * 1024 * 1024);
  events.recorder.ondataavailable({ data: { size: 6 * 1024 * 1024 } });
  await assert.rejects(capture.stop(), /too large/);
  assert.equal(events.releases, 1);
});
