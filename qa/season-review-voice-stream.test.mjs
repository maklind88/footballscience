import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createSpeechStream } from "../src/modules/season-review/voice-stream.mjs";
import { startCapture } from "../src/modules/season-review/voice-capture.mjs";

const tick = () => new Promise(resolve => setImmediate(resolve));

async function fixture({ transcribe, rate = 16000, delay = 0, load, live } = {}) {
  const controller = new AbortController();
  const stream = { getTracks: () => [{ stop: () => events.stops++ }] };
  const events = { mics: 0, stops: 0, closed: 0, portClosed: 0, windows: [] };
  const original = [];
  let context, port;
  let now = 0;
  class AudioContext {
    constructor({ sampleRate }) {
      assert.equal(sampleRate, 16000);
      context = this;
      this.sampleRate = rate;
      this.state = "running";
      this.audioWorklet = { addModule: async url => {
        assert.equal(url, "/src/modules/season-review/voice-stream-frames.mjs");
        await load?.();
      } };
    }
    async close() { events.closed++; }
    async resume() {}
    createMediaStreamSource(input) {
      assert.equal(input, stream);
      return { connect() {}, disconnect() {} };
    }
  }
  class AudioWorkletNode {
    constructor(input, processor, options) {
      assert.equal(input, context);
      assert.equal(processor, "season-review-speech");
      assert.equal(options.channelCount, 1);
      port = this.port = { close() { events.portClosed++; } };
    }
    connect() {}
    disconnect() {}
  }
  const view = {
    AudioContext, AudioWorkletNode, performance: { now: () => now }, setTimeout, clearTimeout, Blob,
    navigator: { mediaDevices: { getUserMedia: async () => { events.mics++; return stream; } } },
    MediaRecorder: class {
      constructor(input) { assert.equal(input, stream); }
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        this.ondataavailable({ data: new Blob(["captured"]) });
        this.onstop();
      }
    },
  };
  const { signal } = controller;
  const speech = createSpeechStream(view, { signal, ...live, transcribe: async input => {
    events.windows.push(structuredClone(input, { transfer: [input.buffer] }));
    return transcribe ? transcribe() : "part " + events.windows.length;
  } });
  assert.equal(events.mics, 0);
  const capture = await startCapture(view, { signal, onEnded() {}, onStream: speech.attach });
  now = delay;
  await tick();

  // Controlled blocks of PCM levels in 100 ms increments.
  function feed(count, level) {
    for (let n = 0; n < count; n++) {
      const data = new Float32Array(1600).fill(level);
      original.push(data);
      port?.onmessage?.({ data });
    }
  }
  function decoded() {
    const samples = new Float32Array(original.length * 1600);
    original.forEach((block, index) => samples.set(block, index * 1600));
    return samples;
  }
  return { events, capture, speech, controller, feed, decoded, context, port };
}

test("The same microphone starts recognition before Stop, retaining the decoded final words exactly once", async () => {
  const { events, capture, speech, feed, decoded } = await fixture();
  feed(196, .04); feed(5, 0);
  await tick();
  assert.equal(events.mics, 1);
  assert.equal(events.windows.length, 1);
  feed(23, .08);
  const clip = decoded();
  await capture.stop();
  assert.equal(events.stops, 1);
  const finished = speech.finish(clip);
  assert.equal(speech.finish(clip), finished);
  assert.equal(await finished, "part 1 part 2");
  assert.equal(events.windows.length, 2);
  const [first, tail] = events.windows;
  assert.deepEqual(first, clip.slice(0, first.length));
  assert.deepEqual(tail, clip.slice(first.length));
  assert.deepEqual(clip, decoded()); // the fallback recording remains intact
  assert.equal(events.portClosed, 1);
  assert.equal(events.closed, 1);
  assert.equal(events.stops, 1);
});

test("Recognition is serialized even if the device is busy, and trailing silence gets no model pass", async () => {
  let release;
  const blocker = new Promise(resolve => { release = resolve; });
  const { events, speech, feed, decoded } = await fixture({ transcribe: () => blocker });
  feed(200, .03); feed(6, 0);
  feed(200, .05); feed(8, 0);
  await tick();
  assert.equal(events.windows.length, 1);
  const finished = speech.finish(decoded());
  release("Ready");
  assert.equal(await finished, "Ready Ready");
  assert.equal(events.windows.length, 2);
});

test("Short recordings, uninterrupted speech and unsupported devices use the full clip", async () => {
  for (const [rate, blocks] of [[16000, 20], [16000, 360], [48000, 122]]) {
    const { events, speech, feed, decoded } = await fixture({ rate });
    feed(blocks, .05); feed(1, 0);
    assert.equal(await speech.finish(decoded()), null);
    assert.equal(events.windows.length, 0);
    assert.equal(events.closed, 1);
  }
  const noWorklet = createSpeechStream({}, { signal: new AbortController().signal });
  assert.equal(await noWorklet.finish(), null);
});

test("Unavailable inference, interrupted capture and mismatched recordings never return partial text", async () => {
  for (const failure of ["model", "error", "suspended", "gap", "mismatch"]) {
    const { events, speech, context, port, feed, decoded } = await fixture({
      transcribe: () => {
        if (failure === "model") return null;
        if (failure === "error") throw new Error("Worker unavailable");
        return "Partial text";
      },
    });
    feed(200, .03); feed(6, 0); feed(10, .04);
    await tick();
    if (failure === "suspended") { context.state = "interrupted"; context.onstatechange(); }
    if (failure === "gap") port.onmessage({ data: null });
    const clip = decoded();
    if (failure === "mismatch") clip.fill(.02);
    assert.equal(await speech.finish(clip), null);
    assert.equal(events.windows.length, 1);
    assert.equal(events.closed, 1);
    assert.equal(events.portClosed, 1);
  }
});

test("Closing the reflection drops a late transcript and discards queued windows", async () => {
  let release;
  const { controller, speech, events, feed, decoded } = await fixture({
    transcribe: () => new Promise(resolve => { release = resolve; }),
  });
  feed(200, .03); feed(6, 0); feed(200, .03); feed(6, 0);
  await tick();
  const finished = speech.finish(decoded());
  controller.abort();
  release("Discard this");
  assert.equal(await finished, null);
  assert.equal(events.windows.length, 1);
  assert.equal(events.portClosed, 1);
});

test("The local worklet copies mono frames in order, stays silent and reports discontinuities", () => {
  let Processor;
  const data = [];
  const context = {
    currentFrame: 0, Float32Array,
    AudioWorkletProcessor: class { port = { postMessage(message) { data.push(message); } }; },
    registerProcessor(name, processor) { assert.equal(name, "season-review-speech"); Processor = processor; },
  };
  const code = readFileSync(new URL("../src/modules/season-review/voice-stream-frames.mjs", import.meta.url), "utf8");
  runInNewContext(code, context);
  const node = new Processor();
  // A silent initialization frame can precede a clock reset on connection.
  node.process([[new Float32Array(128)]]);
  context.currentFrame += 640;
  assert.deepEqual(data, []);
  const output = new Float32Array(128);
  for (let i = 0; i < 25; i++) {
    node.process([[new Float32Array(128).fill(i)]], [[output]]);
    context.currentFrame += 128;
  }
  assert.deepEqual(output, new Float32Array(128));
  assert.equal(data.length, 2);
  assert.equal(data[0].at(-1), 12);
  assert.equal(data[1][0], 12);
  assert.equal(data[1].at(-1), 24);
  context.currentFrame += 128;
  assert.equal(node.process([[new Float32Array(128)]]), false);
  assert.equal(data[2], null);
});

test("Mac start waits for the worklet without opening a microphone and always has a deadline", async () => {
  for (const outcome of ["loaded", "stalled", "unavailable"]) {
    let load, fail, timeout, cleared = false, ready = false;
    const view = {
      AudioContext: class {
        sampleRate = 16000;
        audioWorklet = { addModule: () => new Promise((resolve, reject) => { load = resolve; fail = reject; }) };
        async resume() {}
        async close() {}
      },
      AudioWorkletNode: class {},
      setTimeout(fn, ms) { assert.equal(ms, 600); timeout = fn; return 1; },
      clearTimeout(id) { assert.equal(id, 1); cleared = true; },
    };
    const controller = new AbortController();
    const speech = createSpeechStream(view, { signal: controller.signal });
    const started = speech.prime().then(() => { ready = true; });
    await tick();
    assert.equal(ready, false);
    if (outcome === "loaded") load();
    if (outcome === "stalled") timeout();
    if (outcome === "unavailable") fail(new Error("offline"));
    await started;
    assert.equal(cleared, true);
    assert.equal(speech.available, outcome !== "unavailable");
    controller.abort();
    load();
    await tick();
    assert.equal(speech.available, false);
  }
});

test("A worklet that would skip the first words falls back to the complete clip", async () => {
  let ready;
  const { speech, events, feed, decoded } = await fixture({
    delay: 500, load: () => new Promise(resolve => { ready = resolve; }),
  });
  ready();
  await tick();
  feed(200, .03); feed(6, 0); feed(10, .04);
  const live = decoded();
  const clip = new Float32Array(8000 + live.length);
  clip.fill(.05, 0, 8000);
  clip.set(live, 8000);
  assert.equal(await speech.finish(clip), null);
  assert.equal(events.windows.length, 1);
  assert.equal(events.closed, 1);
});

test("An unavailable worklet never blocks recording or takes ownership of the microphone", async () => {
  const { capture, events, speech } = await fixture({ load: async () => { throw new Error("Unavailable"); } });
  assert.equal(events.mics, 1);
  assert.equal(events.stops, 0);
  assert.equal(await (await capture.stop()).text(), "captured");
  assert.equal(await speech.finish(new Float32Array(1600)), null);
  assert.equal(events.stops, 1);
  assert.equal(events.closed, 1);
});

test("A shifted recorder clock can reuse complete speech when the same pause is confirmed", async () => {
  const { speech, events, feed, decoded } = await fixture();
  feed(3, 0); feed(167, .05);
  for (let i = 0; i < 15; i++) {
    feed(1, .018); feed(1, .06);
  }
  feed(6, 0); feed(12, .035);
  const clip = decoded();
  // The encoded recording trimmed a quiet start, shifting its pause 200 ms.
  const shifted = clip.slice(3200);
  const result = await speech.finish(shifted);
  assert.equal(result, "part 1 part 2");
  assert.equal(events.windows.length, 2);
  assert.equal(events.windows[1].filter(v => v > .01).length, 12 * 1600);
});

test("A pause in a short reflection keeps the surrounding speech together in one recording", async () => {
  const { speech, events, feed, decoded } = await fixture();
  feed(51, .04); feed(8, 0);
  await tick();
  assert.equal(events.windows.length, 0);
  feed(135, .07); feed(7, 0);
  assert.equal(await speech.finish(decoded()), "part 1");
  assert.equal(events.windows[0].filter(x => x > .01).length, 186 * 1600);
});

test("Provisional speech refreshes during uninterrupted audio without queueing or reaching final text", async () => {
  let release, previews = 0;
  const seen = [];
  const { speech, feed, decoded, events } = await fixture({ live: {
    preview: async (samples, update) => {
      previews++;
      update("First");
      return new Promise(resolve => { release = resolve; });
    },
    onText: (part, stable, draft) => seen.push([part, stable, draft]),
  } });
  feed(23, .03);
  await tick();
  assert.deepEqual(seen, [[0, "", "First"]]);
  feed(80, .035);
  await tick();
  assert.equal(previews, 1);
  release("Revised");
  await tick();
  assert.deepEqual(seen.at(-1), [0, "", "Revised"]);
  feed(8, .04);
  await tick();
  assert.equal(previews, 2);
  const result = speech.finish(decoded());
  release("Too late");
  assert.equal(await result, null);
  assert.ok(!seen.flat().includes("Too late"));
  assert.equal(events.windows.length, 0);
});

test("Delayed decoding keeps a short phrase aligned despite a long trailing silence", async () => {
  let ready = false;
  const { speech, feed, decoded, events } = await fixture({ live: {
    conversation: true, ready: () => ready, preview: async () => "Temporary",
  } });
  feed(28, .04); feed(82, 0);
  await tick();
  ready = true;
  feed(5, 0);
  await tick();
  assert.equal(events.windows.length, 1);
  assert.ok(events.windows[0].length < 4 * 16000);
  const clip = decoded().slice(0, 4 * 16000);
  assert.equal(await speech.finish(clip), "part 1");
  assert.equal(events.windows.length, 1);
});

test("A recorder rotation keeps the microphone, handles late blobs, and checks the next clip independently", async () => {
  const { speech, feed, decoded, events, capture } = await fixture({ live: { conversation: true } });
  feed(32, .04); feed(7, 0);
  await tick();
  const first = decoded();
  speech.rotate();
  feed(2, 0); feed(35, .025); feed(8, 0);
  await tick();
  const second = decoded().slice(first.length);
  assert.equal(await speech.finish(first, 0), "part 1");
  assert.equal(events.closed, 0);
  assert.equal(events.stops, 0);
  await capture.stop();
  assert.equal(await speech.finish(second, 1), "part 2");
  assert.equal(events.windows.length, 2);
  assert.equal(events.mics, 1);
  assert.equal(events.stops, 1);
  assert.equal(events.closed, 1);
});

test("Waiting for the speaker never spends a preview on leading silence and a fraction of a word", async () => {
  const windows = [];
  const { speech, feed } = await fixture({ live: {
    preview: async samples => { windows.push(samples); return "Live"; },
  } });
  feed(100, 0); feed(3, .04);
  await tick();
  assert.equal(windows.length, 0);
  feed(15, .04);
  await tick();
  assert.equal(windows.length, 1);
  assert.equal(windows[0].filter(x => x > .01).length, 18 * 1600);
  assert.ok(windows[0].filter(x => x === 0).length < .5 * 16000);
  speech.cancel();
});

test("A slow model opens on the current phrase rather than the first few words", async () => {
  let release, samples;
  const loading = new Promise(resolve => { release = resolve; });
  const { speech, feed } = await fixture({ live: {
    waitForPreview: () => loading,
    preview: async input => { samples = input; return "Live"; },
  } });
  feed(20, .04);
  await tick();
  feed(40, .0625);
  release(true);
  await tick();
  assert.equal(samples.length, 6 * 16000);
  assert.equal(samples.at(-1), .0625);
  speech.cancel();
});

test("A slow Mac preview cannot swallow the next two pauses or drop the last words on Stop", async () => {
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const { events, speech, feed, decoded, capture } = await fixture({ live: {
    native: () => true, ready: () => true, preview: () => blocked,
  } });
  feed(170, .04);
  await tick();
  feed(10, .04);
  feed(7, 0);
  feed(180, .06);
  feed(7, 0);
  feed(15, .1);
  await tick();
  assert.equal(events.windows.length, 0);
  await capture.stop();
  const original = decoded();
  const final = speech.finish(original);
  release("Stale draft");
  assert.equal(await final, "part 1 part 2 part 3");
  assert.deepEqual(events.windows.map(chunk => chunk.find(sample => sample > 0)),
    [.04, .06, .1].map(Math.fround));
  assert.ok(events.windows.at(-1).length < 2 * 16000);
  assert.equal(events.windows.at(-1).at(-1), original.at(-1));
});

for (const conversation of [false, true]) {
  test(`Mac ${conversation ? "SDP" : "Season Review"} keeps the first long turn and only decodes the tail at Stop`, async () => {
    const { events, capture, speech, feed, decoded } = await fixture({ live: {
      conversation, native: () => true, ready: () => true, preview: async () => "draft",
    } });
    feed(320, .04);
    feed(8, 0);
    await tick();
    assert.equal(events.windows.length, 1);
    feed(190, .07);
    feed(8, 0);
    await tick();
    assert.equal(events.windows.length, 2);
    feed(18, .12);
    const input = decoded();
    await capture.stop();
    assert.equal(await speech.finish(input), "part 1 part 2 part 3");
    const [first, middle, last] = events.windows;
    assert.deepEqual(first, input.slice(0, first.length));
    assert.equal(middle.find(v => v > 0), Math.fround(.07));
    assert.ok(last.length < 2.5 * 16000);
    assert.equal(last.at(-1), input.at(-1));
  });
}

for (const conversation of [false, true]) {
  const name = conversation ? "SDP" : "Season Review";
  test(name + " retries a short Mac phrase once on a pause without looping in silence", async () => {
    const windows = [], shown = [];
    const { speech, feed } = await fixture({ live: {
      conversation, native: () => true, ready: () => true,
      preview: async input => { windows.push(input); return windows.length > 1 ? "full phrase" : ""; },
      onText: (_, stable, draft) => shown.push([stable, draft]),
    } });
    feed(16, .04);
    await tick();
    feed(8, .0625);
    feed(7, 0);
    await tick();
    feed(65, 0);
    await tick();
    assert.equal(windows.length, 2);
    assert.equal(windows[1].at(-4000), .0625);
    assert.deepEqual(shown, [["", "full phrase"]]);
    speech.cancel();
  });

  test(name + " prioritises a confirmed pause over an unfinished native preview", async () => {
    let release, cancelled = 0;
    const { events, speech, feed, decoded, capture } = await fixture({ live: {
      conversation, native: () => true, ready: () => true,
      preview: () => new Promise(resolve => { release = resolve; }),
      stopPreview: () => { cancelled++; release("obsolete"); },
    } });
    feed(168, .04);
    await tick();
    feed(12, .06);
    feed(7, 0);
    await tick();
    assert.equal(cancelled, 1);
    assert.equal(events.windows.length, 1);
    feed(8, .1);
    await capture.stop();
    assert.equal(await speech.finish(decoded()), "part 1 part 2");
    assert.equal(events.windows.at(-1).at(-1), Math.fround(.1));
    assert.equal(cancelled, 1);
  });
}
