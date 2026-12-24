import { speechSegments } from "./voice-segments.mjs";
import { footballSpelling, footballVocabulary } from "./voice-football.mjs";

// Transformers.js 3.8.1 otherwise supplies English when no language is set.
// Let Whisper score the two language tokens on its first decoder step. Keep
// that choice for the overlapping chunks of this speech segment only.
export function bilingualDecoding(config, onSwedish, swedishMargin = 0) {
  const sv = config.lang_to_id["<|sv|>"];
  const en = config.lang_to_id["<|en|>"];
  const transcribe = config.task_to_id.transcribe;
  const noTimestamps = config.no_timestamps_token_id;
  let language;

  function prefix([tokens], scores) {
    const logits = scores.data;
    const position = tokens.length;
    if (position === 1) {
      language ??= logits[sv] + swedishMargin > logits[en] ? sv : en;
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

// One multilingual pass for the provisional line. Never use this shortcut
// for the editable text, which keeps the module's Swedish model and context.
export async function previewSpeech(transcribe, samples, onText) {
  // Very short Swedish fragments often score just behind English. Keep
  // confident English turns intact. The final pass uses its own thresholds.
  const options = bilingualDecoding(transcribe.model.generation_config, null, samples.length < 4 * 16000 ? 2 : 0);
  options.logits_processor.push(footballVocabulary(transcribe.tokenizer));
  // Publish a few tokens at a time while the decoder is still running.
  options.logits_processor.push(([tokens], scores) => {
    if (tokens.length >= 6 && tokens.length % 3 === 0) {
      const line = transcribe.tokenizer.decode(tokens.slice(4), { skip_special_tokens: true }).trim();
      if (line && !line.includes("[") && !line.includes("\uFFFD")) onText(line);
    }
    return scores;
  });
  const result = await transcribe(samples, { ...options, max_new_tokens: 72 });
  return footballSpelling(result.text.trim());
}

const audioWindow = { chunk_length_s: 30, stride_length_s: 4 };

// A confident language token can still be followed by very uncertain
// English words. Track the mean negative log probability of the greedy
// choices. No speech or token history is stored.
function wordConfidence() {
  let total = 0, count = 0;
  function observe([tokens], scores) {
    if (tokens.length < 4) return scores;
    const logits = scores.data;
    let best = -Infinity;
    for (let i = 0; i < logits.length; i++) best = Math.max(best, logits[i]);
    if (!Number.isFinite(best)) return scores;
    let sum = 0;
    for (let i = 0; i < logits.length; i++) sum += Math.exp(logits[i] - best);
    total += Math.log(sum);
    count++;
    return scores;
  }
  // Recheck only when the geometric mean token probability is below half.
  return { observe, weak: () => count >= 4 && total / count > Math.LN2 };
}

// Recheck only disputed short English fragments against their surrounding
// speech. Stop after the first token, without generating a second text.
async function swedishContext(transcribe, samples) {
  const config = transcribe.model.generation_config;
  let swedish = false;
  function languageOnly(_, scores) {
    const sv = config.lang_to_id["<|sv|>"];
    const en = config.lang_to_id["<|en|>"];
    swedish = scores.data[sv] > scores.data[en];
    scores.data.fill(-Infinity);
    scores.data[config.eos_token_id] = 0;
    return scores;
  }
  await transcribe(samples, {
    decoder_input_ids: [config.decoder_start_token_id],
    begin_suppress_tokens: null, logits_processor: [languageOnly],
  });
  return swedish;
}

async function recognizePart(transcribe, segment, vocabulary, swedish, checkContext, accurate) {
  let isSwedish = false;
  // Tiny language samples often flip to English on one Swedish word.
  // Prefer the Swedish decoder on uncertain calls. A clear English
  // phrase still switches, and other modules keep the neutral selector.
  const margin = accurate && swedish ? (checkContext && segment.length < 4 * 16000 ? 3.5 : 2) : 0;
  const options = bilingualDecoding(transcribe.model.generation_config,
    swedish && (() => { isSwedish = true; }), margin);
  if (vocabulary) options.logits_processor.push(vocabulary);
  const confidence = checkContext && segment.length < 6 * 16000 && wordConfidence();
  if (confidence) options.logits_processor.push(confidence.observe);
  const result = await transcribe(segment, { ...options, ...audioWindow });
  if (isSwedish) return null;
  if (confidence && confidence.weak() && await checkContext(segment)) return null;
  return result.text.trim();
}

export async function recognizeSpeech(transcribe, samples, { mixedFootball, onPart, swedish, accurate = Boolean(swedish) } = {}) {
  const svVocabulary = swedish && footballVocabulary(swedish.tokenizer, { swedish: accurate });
  const vocabulary = mixedFootball && footballVocabulary(transcribe.tokenizer);
  const parts = [];
  const segments = mixedFootball ? speechSegments(samples) : [samples];
  const preservePauses = accurate && samples.length <= 26 * 16000;
  let pending, dominant, longPause = false;
  const checkContext = accurate && swedish && segments.length > 1 && (segment => {
    const span = 26 * 16000;
    if (samples.length <= span) return dominant ??= swedishContext(transcribe, samples);
    const offset = (segment.byteOffset - samples.byteOffset) / samples.BYTES_PER_ELEMENT;
    const start = Math.max(0, Math.min(offset - span / 2, samples.length - span));
    return swedishContext(transcribe, samples.subarray(start, start + span));
  });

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
    const text = await recognizePart(transcribe, segment, vocabulary, swedish, checkContext, accurate);
    if (text !== null) {
      await finishSwedish();
      parts.push(text);
      continue;
    }
    if (pending) {
      const distance = (segment.byteOffset - pending.byteOffset) / samples.BYTES_PER_ELEMENT;
      const length = distance + segment.length;
      const gap = distance - pending.length;
      // A short recording can fit in a single window even when the coach
      // stops to think. Keep the silence, and never cross an English turn.
      if (length <= 26 * 16000 && (gap <= 2.5 * 16000 || preservePauses)) {
        if (gap > 2.5 * 16000) longPause = true;
        pending = new Float32Array(samples.buffer, pending.byteOffset, length);
        continue;
      }
      await finishSwedish();
    }
    pending = segment;
  }
  // Preserve natural edges as well when the whole window was Swedish.
  if (longPause && pending && !parts.length) pending = samples;
  await finishSwedish();
  return parts.filter(Boolean).map(text => mixedFootball ? footballSpelling(text, accurate) : text).join(" ");
}
