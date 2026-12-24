import test from "node:test";
import assert from "node:assert/strict";
import { recognizeSpeech } from "../src/modules/season-review/voice-language.mjs";
import { speechSegments } from "../src/modules/season-review/voice-segments.mjs";
import { footballVocabulary, footballSpelling } from "../src/modules/season-review/voice-football.mjs";

// Controlled frame energy, no recorded audio or model downloads.
function recording(...intervals) {
  const samples = new Float32Array(intervals.reduce((total, [ms]) => total + ms * 16, 0));
  let at = 0;
  for (const [ms, level] of intervals) {
    samples.fill(level, at, at + ms * 16);
    at += ms * 16;
  }
  return samples;
}

test("Natural pauses separate languages without dropping or duplicating voiced samples", () => {
  const samples = recording([200, 0], [2000, .1], [500, .001], [1800, .08], [700, 0], [1800, .06]);
  const parts = speechSegments(samples);
  assert.equal(parts.length, 3);
  let last = 0, total = 0;
  for (const part of parts) {
    assert.equal(part.buffer, samples.buffer);
    assert.ok(part.byteOffset >= last);
    last = part.byteOffset + part.byteLength;
    total += part.filter(x => x > .01).length;
  }
  assert.equal(total, 5600 * 16);
});

test("Brief hesitations inside terms stay together, silence is skipped and repeated pauses are bounded", () => {
  assert.deepEqual(speechSegments(new Float32Array(12000)), []);
  const phrase = recording([2300, .05], [200, 0], [620, .08], [400, 0], [500, .09], [100, 0], [1700, .07]);
  assert.equal(speechSegments(phrase).length, 1);
  const long = recording(...Array.from({ length: 60 }, () => [[1200, .035], [800, .0002]]).flat());
  const parts = speechSegments(long);
  assert.ok(parts.length <= 14);
  assert.equal(parts.reduce((sum, part) => sum + part.filter(x => x > .01).length, 0), 60 * 1200 * 16);
});

const config = {
  decoder_start_token_id: 1, lang_to_id: { "<|en|>": 2, "<|sv|>": 3 },
  task_to_id: { transcribe: 4 }, no_timestamps_token_id: 5,
};
const tokenizer = {
  eos_token_id: 0,
  encode(term, options) {
    assert.deepEqual(options, { add_special_tokens: false });
    if (term === " pressing triggers") return [7, 8];
    if (term === " pressing trigger") return [7, 9];
    return [11, 12];
  },
};

test("The vocabulary helps near ties without forcing words, stacking, altering language or overriding stop", () => {
  const help = footballVocabulary(tokenizer);
  const scores = () => ({ data: Float32Array.from([0, 0, 0, 0, 0, 0, 0, 2, 1, -Infinity, 4, -1, 1]) });
  const start = [1n, 3n, 4n, 5n];
  assert.deepEqual(help([[1n]], scores()), scores());
  const first = help([start], scores()).data;
  assert.ok(first[7] > 2 && first[7] < 3);
  assert.equal(first[8], 1);
  assert.equal(first[11], -1);
  const next = help([[...start, 7n]], scores()).data;
  assert.ok(next[8] > 2 && next[8] < 3);
  assert.equal(next[9], -Infinity);
  assert.equal(next[10], 4);
  assert.equal(help([[...start, 7n, 10n]], scores()).data[8], 1);
});

test("One recording re-evaluates Swedish, English and Swedish in order and keeps the original language", async () => {
  const progress = [], seen = [];
  const samples = recording([1800, .1], [720, 0], [1800, .06], [660, 0], [1800, .09]);
  const transcribe = Object.assign(async (_, { logits_processor: processors }) => {
    const en = seen.length === 1;
    const scores = { data: Float32Array.from([0, 0, en ? 5 : 2, 3, 0, 0]) };
    assert.equal(processors.length, 2);
    seen.push(processors[0]([[1n]], scores).data.findIndex(Number.isFinite));
    assert.equal(processors[0]([[1n, 3n]], scores).data.findIndex(Number.isFinite), 4);
    return { text: ["Vår rest defense.", "Pressing triggers in a mid-block.", "Bra i final third."][seen.length - 1] };
  }, { tokenizer, model: { generation_config: config } });
  const text = await recognizeSpeech(transcribe, samples, {
    mixedFootball: true, onPart: (part, total) => progress.push([part, total]),
  });
  assert.equal(text, "Vår rest defence. Pressing triggers in a mid block. Bra i final third.");
  assert.deepEqual(seen, [3, 2, 3]);
  assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]]);
});

test("Default consumers keep a single unmodified pass with no football conditioning", async () => {
  const samples = recording([2300, .09], [750, 0], [1800, .07]);
  const transcribe = Object.assign(async (audio, options) => {
    assert.equal(audio, samples);
    assert.equal(options.logits_processor.length, 1);
    return { text: "Rest defense." };
  }, { model: { generation_config: config } });
  assert.equal(await recognizeSpeech(transcribe, samples), "Rest defense.");
});

test("Spelling is limited to familiar football terms, preserving ordinary English and Swedish", () => {
  assert.equal(footballSpelling("Vår build up, counter pressing och half spaces."),
    "Vår build-up, counterpressing och half-spaces.");
  const original = "I build up trust. Vi pratar om hur vi ska spela. Our midfield matters.";
  assert.equal(footballSpelling(original), original);
});

test("A pair of stressed words remains one phrase between two fluent stretches of speech", () => {
  const samples = recording([2600, .12], [180, 0], [420, .05], [420, 0],
    [500, .06], [200, 0], [2700, .1]);
  const parts = speechSegments(samples);
  assert.equal(parts.length, 3);
  assert.equal(parts[1].filter(value => value > .01).length, 920 * 16);
  assert.equal(parts[0].filter(value => value > .01).length, 2600 * 16);
  assert.equal(parts[2].filter(value => value > .01).length, 2700 * 16);
});

test("A list of short football terms shares one pass between two full sentences", () => {
  const phrases = Array.from({ length: 7 }, () => [[1000, .05], [820, 0]]).flat();
  const parts = speechSegments(recording([2300, .03], [740, 0], ...phrases, [2300, .07]));
  assert.equal(parts.length, 3);
  assert.equal(parts[1].filter(x => x > .01).length, 7 * 16000);
});

test("Swedish switches to KB before text decoding and English stays in the multilingual decoder", async () => {
  const samples = recording([2500, .1], [720, 0], [2600, .08], [680, 0], [2400, .1]);
  const chosen = [];
  const primary = Object.assign(async (input, { logits_processor: processors }) => {
    const english = chosen.length === 1;
    const scores = { data: Float32Array.from([0, 0, english ? 8 : 1, 4, 0, 0]) };
    const token = processors[0]([[1n]], scores).data.findIndex(Number.isFinite);
    chosen.push(token);
    assert.equal(processors.length, 3);
    return { text: token === 2 ? "Keep the mid block." : "" };
  }, { tokenizer, model: { generation_config: { ...config, eos_token_id: 0 } } });
  let runs = 0;
  const swedish = Object.assign(async (input, options) => {
    assert.equal(options.language, "sv");
    assert.equal(options.task, "transcribe");
    assert.equal(options.logits_processor.length, 1);
    return { text: ++runs === 1 ? "Bra rest defence." : "Vi följer upp." };
  }, { tokenizer });
  const text = await recognizeSpeech(primary, samples, { mixedFootball: true, swedish });
  assert.equal(text, "Bra rest defence. Keep the mid block. Vi följer upp.");
  assert.equal(runs, 2);
  assert.deepEqual(chosen, [0, 2, 0]);
});

test("Compact conversations retain the original pause boundaries, short reflections preserve all spoken context", async () => {
  const samples = recording([2900, .1], [760, 0], [2400, .06], [3300, 0], [1600, .05]);
  const chosen = [];
  const primary = Object.assign(async (audio, { logits_processor: [language] }) => {
    language([[1n]], { data: Float32Array.from([0, 0, 1, 4, 0, 0]) });
    return { text: "" };
  }, { tokenizer, model: { generation_config: { ...config, eos_token_id: 0 } } });
  const swedish = Object.assign(async audio => {
    chosen.push(audio);
    return { text: chosen.length === 1 ? "Vi tränade i dag." : "Bra." };
  }, { tokenizer });
  assert.equal(await recognizeSpeech(primary, samples, { mixedFootball: true, swedish, accurate: false }), "Vi tränade i dag. Bra.");
  assert.equal(chosen.length, 2);
  assert.equal(chosen[0].buffer, samples.buffer);
  assert.deepEqual(chosen[0], samples.subarray(0, (2900 + 760 + 2400 + 240) * 16));
  assert.equal(chosen[1].filter(x => x > .01).length, 1600 * 16);
  chosen.length = 0;
  await recognizeSpeech(primary, samples, { mixedFootball: true, swedish, accurate: true });
  assert.equal(chosen.length, 1);
  assert.equal(chosen[0], samples);
});

test("Ambiguous short speech inside a Swedish reflection keeps context, clear English can still switch", async () => {
  const samples = recording([2800, .04], [800, 0], [2400, .08], [700, 0], [2500, .05]);
  const languages = [];
  const primary = Object.assign(async (_, { logits_processor: [decide] }) => {
    const en = [1, 5, 10][languages.length];
    const scores = { data: Float32Array.from([0, 0, en, 3, 0, 0]) };
    languages.push(decide([[1n]], scores).data.findIndex(Number.isFinite));
    return { text: "Keep the high press." };
  }, { tokenizer, model: { generation_config: { ...config, eos_token_id: 0 } } });
  const swedish = Object.assign(async audio => {
    assert.equal(audio.filter(x => x > .01).length, (2800 + 2400) * 16);
    return { text: "Vi fick en bra start och vann boll." };
  }, { tokenizer });
  const text = await recognizeSpeech(primary, samples, { mixedFootball: true, swedish });
  assert.deepEqual(languages, [0, 0, 2]);
  assert.equal(text, "Vi fick en bra start och vann boll. Keep the high press.");
});

test("Football spelling is contextual and does not rewrite ordinary Swedish names, nouns or negations", () => {
  assert.equal(footballSpelling("Vår bildup fungerade inte i final therd."), "Vår build-up fungerade inte i final third.");
  assert.equal(footballSpelling("[BLANK_AUDIO]"), "");
  const phrase = "Vår bildapp heter Bild. Vi hade inte tre spelare där. Hon spelar för United.";
  assert.equal(footballSpelling(phrase), phrase);
});

test("Only the reflection profile repairs a misheard half-space after a Swedish side marker", () => {
  const spoken = "Spela inte i höger hak space. Vi vill nå vänstra hak-space.";
  assert.equal(footballSpelling(spoken), "Spela inte i höger half-space. Vi vill nå vänstra half-space.");
  assert.equal(footballSpelling(spoken, false), spoken);
  const other = "Hak Space spelar till höger. Vi söker ett hak i vänster kant.";
  assert.equal(footballSpelling(other), other);
});

test("The Swedish vocabulary can rescue a plausible English phrase and still respects an end token", () => {
  const boost = footballVocabulary(tokenizer, { swedish: true });
  const scores = { data: Float32Array.from([1, 0, 0, 0, 0, 0, 0, 1, 2, -Infinity, 4, -1, 1]) };
  const result = boost([[1n, 3n, 4n, 5n, 7n]], scores).data;
  assert.ok(result[8] > result[10]);
  assert.equal(result[7], 1);
  assert.equal(result[9], -Infinity);
});

test("Uncertain English words get one language recheck per window without overwriting a confident switch", async () => {
  const samples = recording([2400, .08], [820, 0], [2500, .06], [680, 0], [2600, .1]);
  for (const dominantSwedish of [true, false]) {
    let probes = 0, phrases = 0, swedishPasses = 0;
    const primary = Object.assign(async (audio, { logits_processor: processors }) => {
      const control = processors[0];
      if (audio === samples) {
        probes++;
        const scores = { data: Float32Array.from([0, 0, 4, dominantSwedish ? 7 : 0, 0]) };
        assert.equal(control([[1n]], scores).data.findIndex(Number.isFinite), 0);
        return { text: "" };
      }
      const clear = ++phrases === 3;
      const first = { data: Float32Array.from([0, 0, 12, 1, 0]) };
      assert.equal(control([[1n]], first).data.findIndex(Number.isFinite), 2);
      for (let n = 4; n < 10; n++) {
        const scores = { data: new Float32Array(16) };
        if (clear) scores.data[6] = 20;
        const original = scores.data.slice();
        processors.at(-1)([Array(n).fill(1n)], scores);
        assert.deepEqual(scores.data, original);
      }
      return { text: clear ? "Keep the high press." : "First pass." };
    }, { tokenizer, model: { generation_config: { ...config, eos_token_id: 0 } } });
    const swedish = Object.assign(async audio => {
      swedishPasses++;
      assert.equal(audio.filter(x => x > .01).length, 4900 * 16);
      return { text: "Vi vann boll." };
    }, { tokenizer });
    assert.equal(await recognizeSpeech(primary, samples, { mixedFootball: true, swedish }),
      (dominantSwedish ? "Vi vann boll." : "First pass. First pass.") + " Keep the high press.");
    assert.equal(probes, 1);
    assert.equal(swedishPasses, Number(dominantSwedish));
  }
});
