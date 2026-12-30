import { textEdit } from "./presentation-text-runs.mjs";

// Keep inserts at either boundary outside the build. Typing inside extends
// it. Cutting or replacing the entire selection removes its click(s) rather
// than silently animating the next word or the whole field.
function shiftRange(range, { start, end, delta }) {
  if (end <= range.start) return { start: range.start + delta, end: range.end + delta };
  if (start >= range.end) return range;
  if (start <= range.start && end >= range.end) return null;
  return {
    start: start < range.start ? end + delta : range.start,
    end: end > range.end ? start : range.end + delta,
  };
}

// Replay deltas against the current deck when saving. This preserves changes
// to order, timing and whole-object animations made while text was in focus.
export function shiftTextMotion(motion, before, after, edits) {
  if (before === after || !motion?.some(step => step.range)) return motion;
  const changes = edits?.length ? edits : [textEdit(before, after)];
  return motion.flatMap(step => {
    let range = step.range;
    if (!range) return [step];
    if (range.end > before.length) return [];
    for (const change of changes) {
      range = shiftRange(range, change);
      if (!range) return [];
    }
    return range.end <= after.length && after.slice(range.start, range.end).trim() ? [{ ...step, range }] : [];
  });
}
