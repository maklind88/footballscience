import { speechSegments } from "./voice-segments.mjs";
import { footballSpelling, footballVocabulary } from "./voice-football.mjs";

// Transformers.js 3.8.1 otherwise supplies English when no language is set.
// Let Whisper score the two language tokens on its first decoder step. Keep
// that choice for the overlapping chunks of this speech segment only.
export function bilingualDecoding(config, onSwedish) {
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
      if (language === sv && onSwedish) {
        // The multilingual decoder has identified Swedish. Finish immediately
        // instead of also producing a second full transcript of these words.
        onSwedish();
        logits.fill(-Infinity);
        logits[config.eos_token_id] = 0;
        return scores;
      }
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

const audioWindow = { chunk_length_s: 30, stride_length_s: 4 };

async function recognizePart(transcribe, segment, vocabulary, swedish) {
  let isSwedish = false;
  const options = bilingualDecoding(transcribe.model.generation_config,
    swedish && (() => { isSwedish = true; }));
  if (vocabulary) options.logits_processor.push(vocabulary);
  const result = await transcribe(segment, { ...options, ...audioWindow });
  return isSwedish ? null : result.text.trim();
}

export async function recognizeSpeech(transcribe, samples, { mixedFootball, onPart, swedish } = {}) {
  const svVocabulary = swedish && footballVocabulary(swedish.tokenizer);
  const vocabulary = mixedFootball && footballVocabulary(transcribe.tokenizer);
  const parts = [];
  const segments = mixedFootball ? speechSegments(samples) : [samples];
  let pending;

  // Adjacent Swedish phrases share context and one encoder pass. Restore
  // the original pauses between them, never crossing an English segment.
  async function finishSwedish() {
    if (!pending) return;
    const result = await swedish(pending, {
      ...audioWindow, language: "sv", task: "transcribe", logits_processor: [svVocabulary],
    });
    parts.push(result.text.trim());
    pending = null;
  }

  for (const [index, segment] of segments.entries()) {
    if (segments.length > 1) onPart?.(index + 1, segments.length);
    const text = await recognizePart(transcribe, segment, vocabulary, swedish);
    if (text !== null) {
      await finishSwedish();
      parts.push(text);
      continue;
    }
    if (pending) {
      const distance = (segment.byteOffset - pending.byteOffset) / samples.BYTES_PER_ELEMENT;
      const length = distance + segment.length;
      if (length <= 26 * 16000 && distance - pending.length <= 2.5 * 16000) {
        pending = new Float32Array(samples.buffer, pending.byteOffset, length);
        continue;
      }
      await finishSwedish();
    }
    pending = segment;
  }
  await finishSwedish();
  return parts.filter(Boolean).map(text => mixedFootball ? footballSpelling(text) : text).join(" ");
}
