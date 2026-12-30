const rate = 16_000;
const frame = rate / 50; // 20 ms
const firstDraft = 1.6 * rate;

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
  const start = Math.max(0, expected - (levels.length + radius) * frame);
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

// Each independently playable clip has its own sample clock. Short previews
// may change. Only a pause matched against the encoded clip can commit text.
export function speechPhrases({ transcribe, preview, stopPreview, onText, conversation, signal, ready, native, waitForPreview }, offset) {
  const maxSamples = (conversation ? 90 : 120) * rate;
  let pcm = new Float32Array(rate * 28);
  const pieces = [];
  let start = 0, length = 0, voiced = 0, quiet = 0, gap = false;
  let boundary = 0, levels, finished, closed = false, failed = false;
  let pending = Promise.resolve(), active = 0, generation = 0, nextPreview = firstDraft;
  let previewing = false, lastVoice = 0, shortWindow = false;
  const current = () => !failed && !signal.aborted;
  const publish = (draft = "") => {
    if (!closed && current()) onText?.(pieces.join(" "), draft);
  };

  function submit(samples, end) {
    generation++;
    if (previewing && native?.()) stopPreview?.();
    lastVoice = 0;
    shortWindow = false;
    boundary = offset + end;
    levels = envelope(samples.subarray(-4 * rate));
    active++;
    pending = pending.then(async () => {
      if (!current()) return;
      const text = await transcribe(samples);
      if (!text?.trim()) return cancel();
      if (current()) {
        pieces.push(text.trim());
        publish();
      }
    }).catch(cancel).finally(() => active--);
  }

  // Drop superseded previews instead of queueing inference faster than the
  // device can keep up. A preview is replaced, never appended to final text.
  function draft() {
    if (!preview || active || voiced < .18 * rate) return;
    // Capture a short phrase's last words once when the speaker pauses
    // before the next regular update. Silence alone never queues retries.
    const atPause = native?.() && lastVoice > 0 && quiet >= .48 * rate && voiced - lastVoice >= .3 * rate;
    if (!atPause && length < nextPreview) return;
    if (native?.() && lastVoice === voiced && quiet >= .48 * rate) return;
    const version = generation;
    const valid = () => !closed && current() && version === generation;
    active++;
    pending = pending.then(async () => {
      if (!valid()) return;
      // During model startup the speaker may already have finished a
      // sentence. Snapshot the most recent context only when we can use it.
      if (waitForPreview && !await waitForPreview()) {
        nextPreview = length + rate;
        return;
      }
      if (!valid()) return;
      const end = length - Math.max(0, quiet - .24 * rate);
      if (end < .18 * rate) return;
      const window = shortWindow ? 5 : 10;
      const samples = pcm.slice(Math.max(0, end - window * rate), end);
      nextPreview = length + 2.6 * rate;
      lastVoice = voiced;
      previewing = true;
      try {
        const text = await preview(samples, line => { if (valid()) publish(line); }, valid);
        if (!valid()) return;
        if (text) publish(text);
        // After a missed preview limit only the next speculative pass.
        shortWindow = native?.() && !text;
      } finally {
        previewing = false;
      }
    }).catch(() => {}).finally(() => active--);
  }

  function append(block) {
    if (closed || !current()) return;
    for (let i = 0; i < block.length; i += frame) {
      // A speaker may talk beyond one model window. Keep collecting on
      // Mac until the next natural pause so later phrases still finish
      // during recording. Grow on demand, bounded by one recorder clip.
      if (length >= pcm.length && native?.() && !gap && length < maxSamples) {
        const larger = new Float32Array(Math.min(length * 2, maxSamples));
        larger.set(pcm);
        pcm.fill(0);
        pcm = larger;
      }
      if (length >= pcm.length) {
        // Continuous speech still gets a rolling preview. Never split a
        // word for the final pass. Decode from the last confirmed pause.
        if (!preview) return;
        pcm.copyWithin(0, rate);
        length -= rate;
        nextPreview -= rate;
        start += rate;
        if (voiced) gap = true;
      }
      const values = block.subarray(i, i + frame);
      pcm.set(values, length);
      length += frame;
      if (rms(values) > .003) {
        voiced += frame;
        quiet = 0;
        continue;
      }
      quiet += frame;
      // Start the preview clock at speech, not at microphone permission.
      // Otherwise a pause before the first word can produce a blank caption.
      if (!voiced && length >= .5 * rate) {
        const skip = length - .24 * rate;
        pcm.copyWithin(0, skip, length);
        start += skip;
        length -= skip;
        quiet = length;
      }
      // Keep the longer context in Season Review for Swedish and English
      // terminology. A busy device combines neighbouring phrases in SDP.
      const min = native?.() ? 17.5 : conversation ? 3 : 20;
      if (gap || offset > rate || (ready && !ready()) || length < min * rate || voiced < .12 * rate) continue;
      // While the Mac is busy, retain each complete phrase at its natural
      // pause. Otherwise a slow preview could turn several sentences into
      // one unbounded final pass. The clip still owns the serial queue.
      if (preview && active && !native?.()) continue;
      if (quiet < (length < 24 * rate ? .48 : .28) * rate) continue;
      // If the model was busy, silence may have accumulated. Keep the
      // voice in the alignment envelope rather than matching pure silence.
      const cut = length - quiet + Math.min(.24 * rate, Math.floor(quiet / 2));
      start += cut;
      submit(pcm.slice(0, cut), start);
      const retained = Math.max(cut, length - .24 * rate);
      start += retained - cut;
      pcm.copyWithin(0, retained, length);
      length -= retained;
      quiet = length;
      voiced = 0;
      nextPreview = firstDraft;
    }
    if (quiet < rate * .6 || (quiet < 7 * rate && (nextPreview === firstDraft || native?.()))) draft();
  }

  function seal() {
    closed = true;
    pcm?.fill(0);
    pcm = null;
  }
  function cancel() {
    failed = true;
    pieces.length = 0;
    levels = null;
    seal();
  }

  async function complete(decoded) {
    seal();
    await pending;
    if (!current() || !boundary || !decoded || boundary > decoded.length + .5 * rate) return null;
    if (offset && rms(decoded.subarray(0, offset)) > .003) return null;
    const end = alignedEnd(decoded, boundary, levels);
    if (end == null) return null;
    const tail = decoded.subarray(end);
    let audible = 0;
    for (const sample of tail) {
      if (Math.abs(sample) > .003 && ++audible >= .05 * rate) {
        const last = await transcribe(tail.slice());
        if (!last?.trim()) return null;
        pieces.push(last.trim());
        break;
      }
    }
    return current() ? pieces.join(" ") : null;
  }
  function finish(decoded) {
    return finished ??= complete(decoded).catch(() => null).finally(cancel);
  }
  return { append, seal, cancel, finish };
}
