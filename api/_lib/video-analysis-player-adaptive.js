const codecsPattern = /^avc1\.[a-fA-F0-9]{6}(?:,mp4a\.40\.2)?$/;
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const dimension = (value, max) => integer(value, 2, max) && value % 2 === 0;

// One private MP4, no child objects or playlist URLs. Rebuild from approved fields
// both on reservation and on read so stored metadata never supplies a fetch target.
function playerClipAdaptiveIndex(index, sizeBytes, durationMs) {
  if (index?.version !== 1 || !Array.isArray(index.levels) || !integer(index.levels.length, 2, 4) ||
    !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || !durationMs) return null;

  const levels = [];
  const boundaries = [];
  const spans = [];
  for (const entry of index.levels) {
    const { width, height, init, segments, codecs } = entry || {};
    if (!dimension(width, 4096) || !dimension(height, 1080) || height <= (levels.at(-1)?.height || 0) ||
      !Array.isArray(init) || init.length !== 2 || !integer(init[0], 0, sizeBytes - 1) || !integer(init[1], 1, 65_536) ||
      !Array.isArray(segments) || !integer(segments.length, 1, 42) ||
      (levels.length && segments.length !== boundaries.length) ||
      (codecs !== undefined && (typeof codecs !== "string" || !codecsPattern.test(codecs)))) return null;

    const ranges = [];
    let end = init[0] + init[1];
    let elapsed = 0;
    for (const segment of segments) {
      if (!Array.isArray(segment) || segment.length !== 3) return null;
      const [ms, offset, length] = segment;
      if (!integer(ms, 1, 5_000) || offset !== end || !integer(length, 1, sizeBytes - offset)) return null;
      end += length;
      elapsed += ms;
      // Allow frame rounding but never switch to a different point in the clip.
      if (!levels.length) boundaries.push(elapsed);
      else if (Math.abs(elapsed - boundaries[ranges.length]) > 120) return null;
      ranges.push([ms, offset, length]);
    }
    if (Math.abs(elapsed - durationMs) > 300 || spans.some(span => init[0] < span.end && end > span.start)) return null;
    spans.push({ start: init[0], end });
    levels.push({ width, height, ...(codecs ? { codecs } : {}), init: [init[0], init[1]], segments: ranges });
  }
  // The highest rendition is also the ordinary MP4 for older players.
  return levels.at(-1).init[0] === 0 ? { version: 1, levels } : null;
}

module.exports = { playerClipAdaptiveIndex };
