import test from "node:test";
import assert from "node:assert/strict";
import { recordingParts } from "../src/modules/season-review/voice-clips.mjs";

function fixture() {
  const reads = [];
  class OfflineAudioContext {
    async decodeAudioData(buffer) {
      const id = new Uint8Array(buffer)[0];
      reads.push(id);
      return { numberOfChannels: 1, length: 1600, duration: .1,
        getChannelData: () => new Float32Array(1600).fill(id / 16) };
    }
  }
  const parts = recordingParts({ OfflineAudioContext });
  const add = id => parts.add(new Blob([new Uint8Array([id])]));
  return { parts, add, reads, signal: new AbortController().signal };
}

test("A long conversation processes one clip at a time, ignoring silence and an empty final tail", async () => {
  const { parts, add, reads, signal } = fixture();
  const calls = [];
  for (let i = 1; i <= 60; i++) add(i % 10 ? i : 0);
  parts.add(null);
  let active = false;
  const text = await parts.read(signal, async samples => {
    assert.equal(active, false);
    active = true;
    const id = samples[0] * 16;
    calls.push(id);
    assert.equal(reads.length, id);
    await Promise.resolve();
    active = false;
    return "Line " + id;
  });
  assert.equal(parts.length, 60);
  assert.equal(reads.length, 60);
  assert.equal(calls.length, 54);
  assert.equal(text, calls.map(id => "Line " + id).join("\n"));
});

test("Retry after failed inference keeps completed words once and never skips a part", async () => {
  const { parts, add, reads, signal } = fixture();
  add(1);
  const recognize = samples => ["", "Fråga?", "Answer.", "Beslut."][samples[0] * 16];
  await parts.read(signal, recognize);
  add(2);
  add(3);
  await assert.rejects(parts.read(signal, () => { throw new Error("offline"); }), /offline/);
  assert.deepEqual(reads, [1, 2]);
  const retry = await parts.read(signal, recognize);
  assert.equal(retry, "Fråga?\nAnswer.\nBeslut.");
  assert.equal(await parts.read(signal, recognize), retry);
  assert.deepEqual(reads, [1, 2, 2, 3]);
});

test("An aborted transcription cannot add a late result or send another clip to the worker", async () => {
  const { parts, add, reads, signal } = fixture();
  add(1);
  add(2);
  const task = new AbortController();
  await assert.rejects(parts.read(task.signal, async () => {
    task.abort();
    return "late";
  }), { name: "AbortError" });
  assert.deepEqual(reads, [1]);
  assert.equal(await parts.read(signal, samples => String(samples[0] * 16)), "1\n2");
});

test("Audio added while an earlier part is being processed stays ordered in the same recording only", async () => {
  const { parts, add, signal } = fixture();
  const other = fixture();
  add(1);
  other.add(3);
  const words = await parts.read(signal, async samples => {
    if (samples[0] === 1 / 16) add(2);
    return String(samples[0] * 16);
  });
  assert.equal(words, "1\n2");
  assert.equal(await other.parts.read(other.signal, samples => String(samples[0] * 16)), "3");
});

test("Retry transcribes the recording again after the model returned empty text", async () => {
  const { parts, add, signal, reads } = fixture();
  add(1);
  assert.equal(await parts.read(signal, () => ""), "");
  parts.retryEmpty();
  assert.equal(await parts.read(signal, () => "Next step"), "Next step");
  assert.deepEqual(reads, [1, 1]);
});
