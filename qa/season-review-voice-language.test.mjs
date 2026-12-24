import assert from "node:assert/strict";
import test from "node:test";
import { bilingualDecoding } from "../src/modules/season-review/voice-language.mjs";

const config = {
  decoder_start_token_id: 1, lang_to_id: { "<|en|>": 2, "<|sv|>": 3 },
  task_to_id: { transcribe: 4 }, no_timestamps_token_id: 5, begin_suppress_tokens: [6, 7],
};
const process = (options, length, en, sv) => {
  // A third language has the highest score but is outside the selected pair.
  const scores = { data: Float32Array.from([100, 1, en, sv, 1, 2, 3, 4]) };
  return options.logits_processor[0]([Array(length)], scores).data;
};
const choose = (options, length, en, sv) =>
  process(options, length, en, sv).findIndex(Number.isFinite);

test("Whisper selects the stronger language per recording, preserving it across overlapping chunks", () => {
  const first = bilingualDecoding(config);
  assert.deepEqual(first.decoder_input_ids, [1]);
  assert.equal(choose(first, 1, -5, -2), 3);
  assert.equal(choose(first, 1, 9, 3), 3);
  const second = bilingualDecoding(config);
  assert.equal(choose(second, 1, 9, 3), 2);
  assert.equal(choose(second, 1, 2, 4), 2);
  assert.equal(choose(bilingualDecoding(config), 1, 2, 4), 3);
});

test("The selected language is transcribed without translation, timestamps or a leading blank", () => {
  const options = bilingualDecoding(config);
  assert.equal(choose(options, 1, 5, 6), 3);
  assert.equal(choose(options, 2, 5, 6), 4);
  assert.equal(choose(options, 3, 5, 6), 5);
  assert.deepEqual([...process(options, 4, 5, 6)], [100, 1, 5, 6, 1, 2, -Infinity, -Infinity]);
  assert.deepEqual([...process(options, 5, 5, 6)], [100, 1, 5, 6, 1, 2, 3, 4]);
});
