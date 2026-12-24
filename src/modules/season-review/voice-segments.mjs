// Mono 16 kHz PCM, 20 ms frames. Long uninterrupted speech retains the
// model's overlapping windows. Only split the audio in a measured pause.
const rate = 16000;
const frame = rate / 50;
const frames = ms => ms / 20;

function levels(samples) {
  const rms = [];
  for (let i = 0; i < samples.length; i += frame) {
    const end = Math.min(samples.length, i + frame);
    let power = 0;
    for (let j = i; j < end; j++) power += samples[j] * samples[j];
    rms.push(Math.sqrt(power / (end - i)));
  }
  return rms;
}

function pauses(rms) {
  const sorted = [...rms].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * .1)];
  const voice = sorted[Math.floor(sorted.length * .95)];
  const quiet = Math.max(.001, Math.min(.12 * voice, Math.max(floor * 2.5, .035 * voice)));
  const gaps = [];
  let first, last;
  for (let i = 0; i < rms.length; i++) {
    if (rms[i] < quiet) continue;
    first ??= i;
    if (last !== undefined && i - last - 1 >= frames(140)) {
      gaps.push({ left: last + 1, right: i, length: i - last - 1 });
    }
    last = i;
  }
  for (const [i, gap] of gaps.entries()) {
    gap.before = gap.left - (gaps[i - 1]?.right ?? first);
    gap.after = (gaps[i + 1]?.left ?? last + 1) - gap.right;
  }
  return { gaps, first, last };
}

// Several short, stressed words between two fluent stretches can be a
// change of language. Keep that phrase together, including internal pauses.
function markPhrases(gaps) {
  for (const [i, start] of gaps.entries()) {
    if (start.before < frames(1200) || start.after >= frames(900)) continue;
    let internalPause = false;
    for (let j = i + 1; j < gaps.length; j++) {
      const next = gaps[j];
      if (next.left - start.right > frames(6000)) break;
      if (next.after >= frames(900)) {
        if (next.after >= frames(1200) && internalPause && next.left - start.right >= frames(900)) {
          start.boundary = true;
          next.boundary = true;
        }
        break;
      }
      if (next.length >= frames(320)) internalPause = true;
    }
  }
}

function splitRanges({ first, last, gaps }, limit) {
  const ranges = [{ start: first, end: last + 1 }];
  markPhrases(gaps);
  gaps.sort((a, b) => Number(Boolean(b.boundary)) - Number(Boolean(a.boundary)) || b.length - a.length);
  for (const { left, right, before, after, length, boundary } of gaps) {
    const index = ranges.findIndex(({ start, end }) => left - start >= frames(500) && end - right >= frames(500));
    if (index < 0) continue;
    const { start, end } = ranges[index];
    if (!boundary && length < frames(600)) {
      if (Math.min(left - start, end - right) < frames(1300)) continue;
      if (end - start < frames(15000) && (length < frames(380) || Math.min(before, after) < frames(900))) continue;
    }
    ranges.splice(index, 1, { start, end: left }, { start: right, end });
  }
  groupShortTerms(ranges);
  // Apply the cap after collecting phrases. Capping raw pauses earlier can
  // attach the final term in a list to the following sentence.
  while (ranges.length > limit) {
    let join = 0;
    for (let i = 1; i < ranges.length - 1; i++) {
      if (ranges[i + 1].end - ranges[i].start < ranges[join + 1].end - ranges[join].start) join = i;
    }
    ranges[join].end = ranges[join + 1].end;
    ranges.splice(join + 1, 1);
  }
  return ranges;
}

function groupShortTerms(ranges) {
  // Lists of short terms benefit from shared context. Each additional pass
  // has the cost of a 30-second encoder window, even for a single word.
  for (let i = 0; i < ranges.length; i++) {
    const first = ranges[i];
    if (first.end - first.start >= frames(1700)) continue;
    let last = i;
    while (last + 1 < ranges.length) {
      const next = ranges[last + 1];
      if (next.end - next.start >= frames(1700) || next.start - ranges[last].end >= frames(2000)
        || next.end - first.start > frames(18000)) break;
      last++;
    }
    if (last - i >= 2 || (last > i && ranges.length > 3)) {
      first.end = ranges[last].end;
      ranges.splice(i + 1, last - i);
    }
  }
}

export function speechSegments(samples) {
  if (!samples.length) return [];
  const rms = levels(samples);
  const speech = pauses(rms);
  if (speech.first === undefined) return [];
  // Each encoder pass pads its input to 30s. Cap passes on hesitant speech.
  const limit = Math.min(14, 3 + Math.floor(samples.length / (rate * 3.5)));
  const ranges = splitRanges(speech, limit);
  const pad = frames(240);
  return ranges.map(({ start, end }, index) => {
    const previous = ranges[index - 1];
    const next = ranges[index + 1];
    const from = previous ? Math.floor((previous.end + start) / 2) : 0;
    const to = next ? Math.floor((end + next.start) / 2) : rms.length;
    return samples.subarray(Math.max(from, start - pad) * frame, Math.min(to, end + pad) * frame);
  });
}
