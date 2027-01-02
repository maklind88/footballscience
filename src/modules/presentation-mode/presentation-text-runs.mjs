import { normalizeHexColor, normalizeFontSize } from "./presentation-style-values.mjs";

// UTF-16 offsets match native selectionStart and DOM Range. Never store markup,
// file data, or a second copy of the coaching text in the style record.
const properties = ["fontSize", "textColor", "textPalette", "fontWeight"];
export const textWeights = ["300", "400", "500", "600", "700", "800", "900"];
export function normalizeTextPalette(value) {
  return typeof value === "string" && /^(#[a-f0-9]{6}){3}$/.test(value) ? value : "";
}

function append(out, start, end, style) {
  if (end <= start) return;
  const next = { start, end };
  if (style.fontSize) next.fontSize = normalizeFontSize(style.fontSize);
  const color = normalizeHexColor(style.textColor, "");
  if (color) next.textColor = color;
  if (color && normalizeTextPalette(style.textPalette)) next.textPalette = style.textPalette;
  if (textWeights.includes(style.fontWeight)) next.fontWeight = style.fontWeight;
  if (!properties.some(key => next[key])) return;
  const previous = out.at(-1);
  if (previous?.end === start && properties.every(key => previous[key] === next[key])) previous.end = end;
  else out.push(next);
}

export function normalizeTextRuns(runs, length = 5000) {
  const out = [];
  if (!Array.isArray(runs)) return out;
  for (const run of runs) {
    if (!Number.isInteger(run?.start) || !Number.isInteger(run.end) ||
        run.start < (out.at(-1)?.end ?? 0) || run.start >= length) continue;
    append(out, run.start, Math.min(length, run.end), run);
  }
  return out;
}

export function styleAtRange(base, selection) {
  if (!selection || selection.start === selection.end) return base;
  const run = base.runs?.find(r => r.start <= selection.start && selection.start < r.end);
  return run ? { ...base, ...run, ...(run.textColor && { textColorExplicit: true }) } : base;
}

export function changeTextStyle(base, selection, key, value, length, palette = "") {
  if (key === "textAlign") return { ...base, textAlign: value };
  const partial = selection && selection.start < selection.end && (selection.start > 0 || selection.end < length);
  const runs = normalizeTextRuns(base.runs, length);
  const change = { [key]: value };
  if (key === "textColor") change.textPalette = palette;
  if (!partial) {
    // Applying one property to the box must leave other local formatting intact.
    return { ...base, ...change, ...(key === "textColor" && { textColorExplicit: true }),
      runs: normalizeTextRuns(runs.map(run => ({ ...run, [key]: "" })), length) };
  }
  const { start, end } = selection;
  const points = Array.from(new Set([start, end, ...runs.flatMap(r => [r.start, r.end])])).sort((a,b) => a - b);
  const out = [];
  let index = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const from = points[i], to = points[i + 1];
    while (runs[index]?.end <= from) index++;
    const style = runs[index]?.start <= from ? runs[index] : {};
    append(out, from, to, from >= start && to <= end ? { ...style, ...change } : style);
  }
  return { ...base, runs: out };
}

// Both styles and animations use the same UTF-16 offsets. The selection before
// input disambiguates edits within repeated words, e.g. "go" → "go go".
export function textEdit(before, after, selection) {
  const delta = after.length - before.length;
  if (selection && !selection.invalid) {
    let { start, end } = selection;
    if (start === end && delta < 0) {
      if (selection.inputType?.endsWith("Backward")) start += delta;
      else if (selection.inputType?.endsWith("Forward")) end -= delta;
    }
    if (start >= 0 && end <= before.length && end + delta >= start &&
        after.startsWith(before.slice(0, start)) && after.endsWith(before.slice(end))) {
      return { start, end, delta };
    }
  }
  let start = 0, end = before.length;
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) start++;
  while (end > start && end + delta > start && before[end - 1] === after[end + delta - 1]) end--;
  return { start, end, delta };
}

export function shiftTextRuns(runs, before, after, selection, edit) {
  if (!runs?.length || before === after) return runs || [];
  const { start, end, delta } = edit || textEdit(before, after, selection);
  const out = [];
  for (const run of runs) {
    append(out, run.start, Math.min(run.end, start), run);
    const inside = start < run.end && (run.start < start || (run.start === start && end > start && end <= run.end));
    const extending = selection?.insideRun && start === end && start === run.end;
    if (inside || extending) {
      append(out, start, end + delta, run);
    }
    append(out, Math.max(end, run.start) + delta, run.end + delta, run);
  }
  return out;
}

export function renderTextRuns(text, style, escapeHtml) {
  let html = "", cursor = 0;
  for (const run of normalizeTextRuns(style?.runs, text.length)) {
    const css = [];
    if (run.fontSize) css.push(`font-size:calc(${Number(run.fontSize) / 16} * var(--presentation-run-unit, 1rem) * var(--presentation-run-scale, 1))`);
    if (run.textColor) css.push("color:" + run.textColor);
    if (run.fontWeight) css.push("font-weight:" + run.fontWeight);
    html += escapeHtml(text.slice(cursor, run.start)) +
      `<span data-presentation-run style="${css.join(";")}">${escapeHtml(text.slice(run.start, run.end))}</span>`;
    cursor = run.end;
  }
  return html + escapeHtml(text.slice(cursor));
}
