import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { startLocalListener } from "../src/modules/sdp/local-listener.mjs";

const next = () => new Promise(resolve => setImmediate(resolve));

function fixture({ cached = true, permission, download = false } = {}) {
  const events = { text: [], errors: [], files: [], runs: [], progress: [], starts: 0, requests: 0,
    prompts: 0, releases: 0, workers: 0, closed: 0 };
  const track = new EventTarget();
  track.stop = () => { events.releases++; };
  const stream = { getTracks: () => [track] };
  let port;
  class Worker {
    constructor(path) {
      this.load = path.endsWith("/voice-download.mjs");
      events.workers++;
    }
    postMessage(data, transfer) {
      const reply = response => this.onmessage?.({ data: response });
      if (this.load) {
        events.files.push(data);
        if (!cached && data === "check") return reply({ type: "permission" });
        if (data === "download") reply({ type: "progress", mb: 101 });
        return reply({ type: "files", files: {} });
      }
      if (data.type === "load") return reply({ type: "ready" });
      events.runs.push({ payload: Object.keys(data).sort(), samples: data.samples.length,
        transferred: transfer[0] === data.samples.buffer,
        send: text => reply(text ? { type: "result", text } : { type: "error" }) });
    }
    terminate() { events.workers--; }
  }
  class AudioContext {
    constructor({ sampleRate }) {
      this.sampleRate = sampleRate;
      this.audioWorklet = { addModule: async path => { events.module = path; } };
      this.state = "running";
    }
    async resume() {}
    async close() { events.closed++; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  }
  class AudioWorkletNode {
    constructor() {
      this.port = port = { close() {}, postMessage: data => { events.stopMessage = data; } };
    }
    connect() {}
    disconnect() {}
  }
  const win = { Worker, AudioContext, AudioWorkletNode, setTimeout, clearTimeout, navigator: {
    mediaDevices: { async getUserMedia() { events.requests++; await permission; return stream; } },
  } };
  const control = startLocalListener(win, {
    onStart: () => { events.starts++; },
    onProgress: value => events.progress.push(value),
    onDownloadNeeded: () => { events.prompts++; },
    onError: value => events.errors.push(value),
    onText: value => events.text.push(value),
  }, download);
  function feed(value, blocks = 1) {
    for (let i = 0; i < blocks; i++) {
      port.onmessage?.({ data: value === null ? null : new Float32Array(2048).fill(value) });
    }
  }
  return { control, feed, track, events };
}

test("Download needs permission and the local worker receives only audio for language detection", async () => {
  const first = fixture({ cached: false });
  await next();
  assert.deepEqual(first.events.files, ["check"]);
  assert.equal(first.events.prompts, 1);
  assert.equal(first.events.requests, 0);
  assert.equal(first.events.workers, 0);
  const { control, feed, events } = fixture({ cached: false, download: true });
  await next();
  assert.deepEqual(events.files, ["download"]);
  assert.deepEqual(events.progress, [101]);
  assert.equal(events.starts, 1);
  feed(.1, 2);
  const stopped = control.stop();
  assert.equal(events.releases, 1);
  assert.equal(events.stopMessage, "stop");
  feed(.1);
  feed(null);
  assert.deepEqual(events.runs[0].payload, ["samples", "type"]);
  assert.equal(events.runs[0].samples, 6144);
  assert.equal(events.runs[0].transferred, true);
  events.runs[0].send("We agreed.");
  await stopped;
  assert.deepEqual(events.text, ["We agreed."]);
  assert.equal(events.workers, 0);
  assert.equal(events.closed, 1);
});

test("Long conversations ignore silence, serialize bounded windows and finish once", async () => {
  const { control, feed, events } = fixture();
  await next();
  feed(0, 400);
  assert.deepEqual(events.runs, []);
  for (let i = 0; i < 6; i++) {
    feed(.1, 188);
    assert.equal(events.runs.length, i + 1);
    assert.deepEqual(events.runs[i].payload, ["samples", "type"]);
    assert.ok(events.runs[i].samples <= 25 * 16_000);
    events.runs[i].send("Del " + i);
    await next();
  }
  feed(.2, 10);
  feed(0, 18);
  feed(.3, 5);
  const stop = control.stop();
  assert.equal(control.stop(), stop);
  feed(null);
  assert.equal(events.runs.length, 7);
  events.runs[6].send("Först.");
  await next();
  events.runs[7].send("Sedan.");
  await stop;
  assert.deepEqual(events.text.slice(-2), ["Först.", "Sedan."]);
  assert.equal(events.text.length, 8);
  assert.equal(events.releases, 1);
  assert.deepEqual(events.errors, []);
});

test("An aborted listener releases late permission and ignores late transcripts", async () => {
  let release;
  const pending = fixture({ permission: new Promise(resolve => { release = resolve; }) });
  await next();
  assert.equal(pending.events.requests, 1);
  pending.control.abort();
  release();
  await next();
  assert.equal(pending.events.starts, 0);
  assert.equal(pending.events.releases, 1);
  assert.equal(pending.events.workers, 0);
  const { events, control, feed } = fixture();
  await next();
  feed(.2, 10);
  const stop = control.stop();
  feed(null);
  control.abort();
  events.runs[0].send("Ignore this.");
  await stop;
  assert.deepEqual(events.text, []);
  assert.deepEqual(events.errors, []);
  assert.equal(events.workers, 0);
});

for (const failure of ["mute", "ended", "overrun", "inference"]) {
  test("Audio " + failure + " stops once, releases the microphone and drops incomplete results", async () => {
    const { control, feed, events, track } = fixture();
    await next();
    feed(.1, 188);
    if (failure === "overrun") feed(.3, 188 * 5);
    else if (failure === "inference") events.runs[0].send(null);
    else track.dispatchEvent(new Event(failure));
    await next();
    events.runs[0].send("Late");
    control.abort();
    assert.equal(events.releases, 1);
    assert.equal(events.workers, 0);
    assert.equal(events.errors.length, 1);
    assert.deepEqual(events.text, []);
  });
}

test("Audio worklet transfers ordered PCM and flushes only the valid tail before stop", () => {
  const source = readFileSync(new URL("../src/modules/sdp/listener-frames.mjs", import.meta.url), "utf8");
  const frames = [];
  let unit;
  runInNewContext(source, {
    AudioWorkletProcessor: class { port = { postMessage: data => frames.push(data) }; },
    registerProcessor(name, Processor) { assert.equal(name, "sdp-listener"); unit = new Processor(); },
  });
  for (let i = 0; i < 17; i++) unit.process([[new Float32Array(128).fill(i)]]);
  unit.port.onmessage({ data: "stop" });
  assert.deepEqual(frames.map(row => row?.length), [2048, 128, undefined]);
  assert.equal(frames[0][2047], 15);
  assert.equal(frames[1][127], 16);
  assert.equal(frames[2], null);
  assert.equal(unit.process([]), false);
});
