import { speechSegments } from "./voice-segments.mjs";
import { footballSpelling, footballVocabulary } from "./voice-football.mjs";

// Transformers.js 3.8.1 otherwise supplies English when no language is set.
// Let Whisper score the two language tokens on its first decoder step. Keep
// that choice for the overlapping chunks of this speech segment only.
export function bilingualDecoding(config) {
  const sv = config.lang_to_id["<|sv|>"];
  const en = config.lang_to_id["<|en|>"];
  const transcribe = config.task_to_id.transcribe;
  const noTimestamps = config.no_timestamps_token_id;
  let language;

  function prefix([tokens], scores) {
    const logits = scores.data;
    const position = tokens.length;
    if (position === 1) {
      language ??= logits[sv] > logits[en] ? sv : en;
    }
    if (position <= 3) {
      // Preserve the source language by always requesting transcription.
      const token = position === 1 ? language : position === 2 ? transcribe : noTimestamps;
      logits.fill(-Infinity);
      logits[token] = 0;
    } else if (position === 4) {
      // Suppress blanks at the first text token, after the generated prefix.
      for (const id of config.begin_suppress_tokens ?? []) logits[id] = -Infinity;
    }
    return scores;
  }

  return {
    decoder_input_ids: [config.decoder_start_token_id],
    begin_suppress_tokens: null,
    logits_processor: [prefix],
  };
}

export async function recognizeSpeech(transcribe, samples, { mixedFootball, onPart } = {}) {
  const vocabulary = mixedFootball && footballVocabulary(transcribe.tokenizer);
  const parts = [];
  const segments = mixedFootball ? speechSegments(samples) : [samples];
  for (const [index, segment] of segments.entries()) {
    if (segments.length > 1) onPart?.(index + 1, segments.length);
    const options = bilingualDecoding(transcribe.model.generation_config);
    if (vocabulary) options.logits_processor.push(vocabulary);
    const result = await transcribe(segment, {
      ...options, chunk_length_s: 30, stride_length_s: 4,
    });
    const text = result.text.trim();
    if (text) parts.push(mixedFootball ? footballSpelling(text) : text);
  }
  return parts.join(" ");
}
