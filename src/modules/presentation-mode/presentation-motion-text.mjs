import { currentTextSelection, readEditableContent } from "./presentation-text-range.mjs";

export function usesInlineText(style) {
  return style?.runs?.length || style?.motion?.some(step => step.range);
}

// Text boxes expose the outer frame for object motion and the inner editor
// for text motion. Never include drag handles or template whitespace.
function textElement(el) {
  if (el?.hasAttribute("data-presentation-text-box-shell")) {
    return el.matches(".is-text") ? el.querySelector(".presentation-free-text-box") : null;
  }
  return el?.matches("[data-presentation-text-field], [data-presentation-motion-field]:not([data-presentation-shape], .presentation-info-media-panel)") ? el : null;
}

// Use the same plain text and offsets for object labels and animated excerpts.
// An empty editor is an intentional edit, distinct from a non-text object.
export function readMotionText(el) {
  const field = textElement(el);
  if (!field?.hasAttribute("data-presentation-text-field")) return null;
  const text = typeof field.value === "string" ? field.value : readEditableContent(field).text;
  return { field, text };
}

export function motionText(el) {
  const content = readMotionText(el);
  if (!content) return null;
  const { field, text } = content;
  const selection = currentTextSelection(field);
  const selected = selection?.end > selection?.start && selection.end <= text.length &&
    text.slice(selection.start, selection.end).trim();
  const lines = Array.from(text.matchAll(/[^\r\n]+/g)).filter(match => match[0].trim())
    .map(match => ({ start: match.index, end: match.index + match[0].length }));
  return { text, lines, range: selected ? { start: selection.start, end: selection.end } : null,
    invalid: selection?.invalid || (selection?.end > selection?.start && !selected) };
}

// Playback only. Split at both effect boundaries and existing formatting
// boundaries. A single click may affect several spans, even across lines.
export function mountTextFragments(el, steps) {
  const field = textElement(el);
  if (!field || !steps.length) return [];
  const nodes = [];
  const { text } = readEditableContent(field, null, (node, start) => nodes.push({ node, start }));
  const valid = steps.filter(({ range }) => range.end <= text.length && text.slice(range.start, range.end).trim());
  const points = [...new Set(valid.flatMap(({ range }) => [range.start, range.end]))].sort((a, b) => a - b);
  const targets = [];
  for (const { node, start } of nodes) {
    const end = start + node.length;
    if (!valid.some(({ range }) => range.start < end && start < range.end)) continue;
    const cuts = [start, ...points.filter(p => p > start && p < end), end];
    const doc = field.ownerDocument;
    const parts = doc.createDocumentFragment();
    for (let i = 1; i < cuts.length; i++) {
      const from = cuts[i - 1], to = cuts[i];
      const covering = valid.filter(({ range }) => range.start <= from && range.end >= to);
      const value = node.data.slice(from - start, to - start);
      if (!covering.length) { parts.append(value); continue; }
      const span = doc.createElement("span");
      span.dataset.motionFragment = String(from);
      span.textContent = value;
      parts.append(span);
      targets.push({ el: span, steps: covering, fragment: true });
    }
    node.replaceWith(parts);
  }
  return targets;
}

export function unmountTextFragments(targets) {
  const parents = new Set();
  for (const { el, fragment } of targets) {
    if (!fragment || !el.parentNode) continue;
    parents.add(el.parentNode);
    el.replaceWith(...el.childNodes);
  }
  for (const parent of parents) parent.normalize();
}
