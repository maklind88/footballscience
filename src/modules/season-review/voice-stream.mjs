const rate = 16_000;
const frame = rate / 50; // 20 ms

function rms(samples) {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

// MediaRecorder may add encoder delay or drift from the worklet clock.
// Compare four seconds of frame levels, then join only in a confirmed pause.
function envelope(input) {
  const levels = [];
  for (let i = 0; i + frame <= input.length; i += frame) {
    levels.push(rms(input.subarray(i, i + frame)));
  }
  return levels;
}

function alignedEnd(decoded, expected, levels) {
  const radius = 25; // 500 ms either side
  const start = expected - (levels.length + radius) * frame;
  const window = envelope(decoded.subarray(start, expected + radius * frame));
  const power = levels.reduce((sum, x) => sum + x * x, 0);
  let best = 0, end;
  for (let i = 0; i + levels.length <= window.length; i++) {
    const at = start + (i + levels.length) * frame;
    if (rms(decoded.subarray(at - rate * .05, at + rate * .05)) > .004) continue;
    let overlap = 0, norm = 0;
    for (let j = 0; j < levels.length; j++) {
      const value = window[i + j];
      norm += value * value;
      overlap += value * levels[j];
    }
    const score = overlap / Math.sqrt(power * norm);
    if (score > best) {
      best = score;
      end = at;
    }
  }
  return best >= .85 ? end : null;
}

// Submit only complete phrases. Uninterrupted speech stays in the recorded
// clip for the normal overlapping-window decoder rather than cutting a word.
function phraseBuffer(emit) {
  const pcm = new Float32Array(rate * 28);
  let start = 0, length = 0, voiced = 0, quiet = 0;

  function append(block) {
    for (let i = 0; i < block.length; i += frame) {
      if (length >= pcm.length) return;
      const values = block.subarray(i, i + frame);
      pcm.set(values, length);
      length += frame;
      if (rms(values) > .003) {
        voiced += frame;
        quiet = 0;
        continue;
      }
      quiet += frame;
      // Start early on a clear first pause. Keep short lists together.
      const early = !start && length >= 5 * rate && quiet >= .76 * rate && voiced >= 2 * rate;
      if ((!early && length < 12 * rate) || voiced < .12 * rate) continue;
      if (quiet < (length < 20 * rate ? .48 : .28) * rate) continue;
      const cut = length - Math.min(.24 * rate, Math.floor(quiet / 2));
      start += cut;
      emit(pcm.slice(0, cut), start);
      pcm.copyWithin(0, cut, length);
      length -= cut;
      quiet = length;
      voiced = 0;
    }
  }
  return { append, clear: () => pcm.fill(0) };
}

// This is an optional fast path. A late worklet, missing model, capture
// interruption or unexpected silence must never yield a partial reflection.
export function createSpeechStream(view, { transcribe, signal }) {
  let context, source, processor, buffer, opening, result;
  let pending = Promise.resolve();
  let stopped = false, failed = false, boundary = 0, offset = 0;
  const pieces = [];
  let levels;

  function disconnect() {
    stopped = true;
    if (processor) {
      processor.onprocessorerror = processor.port.onmessage = processor.port.onmessageerror = null;
      processor.port.close();
      processor.disconnect();
    }
    source?.disconnect();
    if (context) {
      context.onstatechange = null;
      context.close().catch(() => {});
    }
    processor = source = context = null;
    buffer?.clear();
    buffer = null;
  }

  function cancel() {
    failed = true;
    signal.removeEventListener("abort", cancel);
    pieces.length = 0;
    levels = null;
    disconnect();
  }

  async function recognize(samples) {
    if (failed) return;
    const text = await transcribe(samples);
    if (!text?.trim()) cancel();
    else if (!failed) pieces.push(text.trim());
  }

  function enqueue(samples, end) {
    boundary = offset + end;
    levels = envelope(samples.subarray(-4 * rate));
    // Serialize all work on the same inference worker, including the tail.
    pending = pending.then(() => recognize(samples)).catch(cancel);
  }

  function receive({ data }) {
    if (stopped) return;
    if (!(data instanceof Float32Array) || data.length !== rate / 10) return cancel();
    buffer.append(data);
  }

  function connect(stream, started) {
    if (stopped) return;
    try {
      if (context.state !== "running") return cancel();
      context.onstatechange = () => { if (!stopped && context.state !== "running") cancel(); };
      buffer = phraseBuffer(enqueue);
      source = context.createMediaStreamSource(stream);
      processor = new view.AudioWorkletNode(context, "season-review-speech", {
        channelCount: 1, channelCountMode: "explicit",
      });
      processor.port.onmessage = receive;
      processor.onprocessorerror = processor.port.onmessageerror = cancel;
      offset = Math.round((view.performance.now() - started) * rate / 1000);
      if (offset > rate) return cancel();
      source.connect(processor);
      processor.connect(context.destination);
    } catch { cancel(); }
  }

  function attach(stream) {
    if (stopped) return;
    const started = view.performance.now();
    opening.then(() => connect(stream, started), cancel);
  }

  async function complete(decoded) {
    disconnect();
    await pending;
    if (failed || !boundary || !decoded || boundary >= decoded.length) return null;
    // If the graph started late, or the recorders disagree on a boundary,
    // discard the speculative text and let the caller transcribe the full clip.
    if (offset && rms(decoded.subarray(0, offset)) > .003) return null;
    const end = alignedEnd(decoded, boundary, levels);
    if (end == null) return null;
    const tail = decoded.subarray(end);
    // Match decodeSpeech's minimum audibility check, even for quiet endings.
    let audible = 0;
    for (const sample of tail) {
      if (Math.abs(sample) > .003 && ++audible >= .05 * rate) {
        await recognize(tail.slice()); // the worker takes ownership of its input
        break;
      }
    }
    return failed ? null : pieces.join(" ");
  }

  function finish(decoded) {
    return result ??= complete(decoded).catch(() => null).finally(cancel);
  }

  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel, { once: true });
    context = new view.AudioContext({ sampleRate: rate });
    if (context.sampleRate !== rate || !context.audioWorklet || !view.AudioWorkletNode) cancel();
    else {
      opening = Promise.all([context.resume(), context.audioWorklet.addModule(
        "/src/modules/season-review/voice-stream-frames.mjs",
      )]);
      opening.catch(cancel);
    }
  } catch { cancel(); }
  return { attach, finish, cancel };
}
