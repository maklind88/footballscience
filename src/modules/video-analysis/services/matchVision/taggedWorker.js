import { matchSamples } from "./matchSamples.js";

// Windows are half-open. Never decode a second time for another tag on
// the same play. Clip edits invalidate only time that is no longer tagged.
export function remainingRanges(ranges, covered) {
  const missing = [];
  let j = 0;
  for (const [start, end] of ranges) {
    let cursor = start;
    while (j < covered.length && covered[j][1] <= start) j++;
    for (let i = j; i < covered.length && covered[i][0] < end; i++) {
      const [from, to] = covered[i];
      if (from > cursor) missing.push([cursor, from]);
      cursor = Math.max(cursor, to);
    }
    if (cursor < end) missing.push([cursor, end]);
  }
  return missing;
}

export function sourceFile(file) {
  if (!file.url) return file;
  const { size, url } = file;
  return { size, slice(start, end) {
    const last = Math.min(size, end) - 1;
    return { async arrayBuffer() {
      const response = await fetch(url, { headers: { Range: "bytes=" + start + "-" + last },
        credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (response.status !== 206 || response.headers.get("content-range") !==
          "bytes " + start + "-" + last + "/" + size) {
        await response.body?.cancel();
        throw new Error("Reconnect the original video in FS Companion.");
      }
      return response.arrayBuffer();
    } };
  } };
}

const length = ranges => ranges.reduce((sum, [start, end]) => sum + end - start, 0);

export function taggedWorker(send) {
  let revision, index, measure, waiting, ctx;
  let rows = [], covered = [];
  const readFrame = (id, ms) => new Promise((resolve, reject) => {
    waiting = { resolve, reject };
    send({ type: "seek", id, ms });
  });

  async function run({ id, ranges, enabled, file, training }) {
    revision = id;
    waiting?.reject(new Error("Cancelled"));
    waiting = null;
    const check = () => { if (revision !== id) throw new Error("Cancelled"); };
    const status = (ratio, running, error = "") =>
      send({ type: "tags", id, count: rows.length, ratio, running, error });
    const total = length(ranges);
    let cursor = 0;
    rows.sort((a, b) => a[0] - b[0]);
    covered.sort((a, b) => a[0] - b[0]);
    rows = rows.filter(([ms]) => {
      while (cursor < ranges.length && ranges[cursor][1] <= ms) cursor++;
      return cursor < ranges.length && ranges[cursor][0] <= ms;
    });
    const missing = remainingRanges(ranges, covered);
    covered = remainingRanges(ranges, missing);
    let done = length(covered);
    if (!enabled || !missing.length) return status(total ? done / total : 0, false);
    status(done / total, true);
    try {
      const { container, decodeMatch } = await import("./decodeMatch.js");
      check();
      const original = sourceFile(file);
      if (index === undefined) {
        const parsed = globalThis.VideoDecoder ? await container(original).catch(() => null) : null;
        check();
        index = parsed;
      }
      measure ??= matchSamples({ training });
      for (const [from, to] of missing) {
        // Short batches let new tags, edits and pausing take priority.
        for (let start = from; start < to;) {
          const end = Math.min(to, (Math.floor(start / 8000) + 1) * 8000);
          const batch = [];
          const sample = (ms, image) => {
            check();
            batch.push(measure(ms, image));
          };
          if (index) {
            await decodeMatch(original, "motion", sample, check, { index, start, end });
          } else {
            // Browser-native fallback for WebM and other playable containers.
            for (let ms = start; ms < end; ms += 200) {
              const frame = await readFrame(id, ms);
              try {
                check();
                const height = Math.round(640 * frame.height / frame.width);
                if (height < 1 || height > 1440) throw new Error("Unsupported video dimensions.");
                ctx ??= new OffscreenCanvas(640, height).getContext("2d", { willReadFrequently: true });
                ctx.drawImage(frame, 0, 0, 640, height);
                sample(ms, ctx.getImageData(0, 0, 640, height));
              } finally { frame.close(); }
            }
          }
          check();
          if (rows.length + batch.length > 100000) throw new Error("Too many tagged samples.");
          rows.push(...batch);
          covered.push([start, end]);
          done += end - start;
          start = end;
          status(done / total, true);
          await new Promise(resolve => setTimeout(resolve, 20));
          check();
        }
      }
      covered = ranges;
      status(1, false);
    } catch (error) {
      if (revision === id) status(done / total, false, error.message || "Clip analysis failed.");
    }
  }

  return {
    run,
    rows: () => rows.slice().sort((a, b) => a[0] - b[0]),
    frame({ id, frame }) {
      if (id !== revision || !waiting) return frame?.close();
      if (frame) waiting.resolve(frame);
      else waiting.reject(new Error("Cannot read tagged clips. Reconnect the original video."));
      waiting = null;
    },
  };
}
