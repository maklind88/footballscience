import { escapeLineupHtml as esc } from './presentation-lineup-board.mjs';
export const motionLabels = { 'fade-in': 'Fade in', 'slide-in': 'Slide in', 'zoom-in': 'Zoom in', 'fade-out': 'Fade out', move: 'Move' };
const paths = {
  'fade-in': '<rect x="7" y="5" width="12" height="14" rx="3" opacity=".25"/><path d="M3 12h10m-4-4 4 4-4 4"/>',
  'slide-in': '<rect x="12" y="5" width="9" height="14" rx="2"/><path d="M2 12h13m-4-4 4 4-4 4"/>',
  'zoom-in': '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 16 16 8m-6 0h6v6"/>',
  'fade-out': '<rect x="3" y="5" width="12" height="14" rx="3" opacity=".25"/><path d="M11 12h10m-4-4 4 4-4 4"/>',
  move: '<circle cx="5" cy="17" r="2"/><circle cx="19" cy="7" r="2"/><path d="M5 15v-3a5 5 0 0 1 5-5h7" stroke-dasharray="2 3"/>',
  play: '<path d="m8 5 11 7-11 7z"/>', up: '<path d="m6 14 6-6 6 6"/>', down: '<path d="m6 10 6 6 6-6"/>', remove: '<path d="m6 6 12 12M6 18 18 6"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
const durationOptions = value => [...new Set([300, 600, 1000, value])].sort((a,b) => a-b).map(n => `<option value="${n}" ${value === n ? 'selected' : ''}>${n/1000}s</option>`).join('');
function renderTextScope(text, scope, running) {
  if (!text || running) return "";
  const button = (id, label, enabled) => `<button type="button" data-motion-scope="${id}" aria-pressed="${scope === id}" ${enabled ? "" : "disabled"}>${label}</button>`;
  const excerpt = text.range ? text.text.slice(text.range.start, text.range.end).trim() : "";
  return `<div class="presentation-motion-text">
    <div role="group" aria-label="Animate text" class="presentation-motion-scope">
      ${button("whole", "Whole text", true)}
      ${button("selection", "Selection", !!excerpt)}
      ${button("lines", "By line", text.lines.length > 1)}
    </div>
    ${scope === "selection" ? `<span class="presentation-motion-excerpt">${excerpt ? "“" + esc(excerpt) + "”" : "Select text on the slide"}</span>` : ""}
    ${scope === "lines" ? `<span class="presentation-motion-excerpt">${text.lines.length} lines · One per click</span>` : ""}
  </div>`;
}

export function renderMotionPanel({ targets, selected, steps, name, duration, pending, atLimit, playback, text, scope }) {
  const running = playback.preview;
  const partial = text && scope !== "whole";
  const disabled = !selected || atLimit || pending || running || (scope === "selection" && !text?.range);
  const effects = keys => keys.map(key => `<button type="button" data-motion-add="${key}" ${disabled ? 'disabled' : ''}>${icon(key)}<span>${motionLabels[key]}</span></button>`).join('');
  return `<label class="presentation-motion-object"><span>Object</span><select data-motion-target aria-label="Animation object" ${running ? 'disabled' : ''}><option value="">Choose an object</option>${targets.map(target => `<option value="${esc(target.field)}" ${target.field === selected ? 'selected' : ''}>${esc(target.name)}</option>`).join('')}</select></label>
    ${renderTextScope(text, scope, running)}
    ${pending ? '<div class="presentation-motion-notice" role="status">Drag to set the destination.<button type="button" data-motion-cancel>Cancel</button></div>' : atLimit ? '<p role="status">Maximum 24 steps per object.</p>' : ''}
    ${partial ? `<section class="presentation-motion-group"><h3>On click</h3><div class="presentation-motion-effect-grid is-pair">${effects(['fade-in','fade-out'])}</div></section>` : `
    <section class="presentation-motion-group"><h3>Appear</h3><div class="presentation-motion-effect-grid">${effects(['fade-in','slide-in','zoom-in'])}</div></section>
    <section class="presentation-motion-group"><h3>Action & exit</h3><div class="presentation-motion-effect-grid is-pair">${effects(['move','fade-out'])}</div></section>`}
    <label class="presentation-motion-duration"><span>Duration</span><select data-motion-duration aria-label="Animation duration" ${running ? 'disabled' : ''}>${durationOptions(duration)}</select></label>
    <section class="presentation-motion-sequence"><header><h3>Click order</h3><span>${steps.length} ${steps.length === 1 ? 'step' : 'steps'}</span></header>
      ${steps.length ? `<ol>${steps.map((s,i) => `<li class="${running && i === playback.cursor-1 ? 'is-current' : ''}"><span class="presentation-motion-step-number">${i+1}</span><div class="presentation-motion-step-copy"><strong>${esc(motionLabels[s.effect])}</strong><span>${esc(name(s))}</span></div><select data-motion-step-duration="${i}" aria-label="Duration for animation ${i+1}" ${running ? 'disabled' : ''}>${durationOptions(s.duration)}</select><div class="presentation-motion-step-actions"><button type="button" data-motion-up="${i}" aria-label="Move animation ${i+1} earlier" ${i && !running ? '' : 'disabled'}>${icon('up')}</button><button type="button" data-motion-down="${i}" aria-label="Move animation ${i+1} later" ${i < steps.length-1 && !running ? '' : 'disabled'}>${icon('down')}</button><button type="button" data-motion-delete="${i}" aria-label="Remove animation ${i+1}" ${running ? 'disabled' : ''}>${icon('remove')}</button></div></li>`).join('')}</ol>` : '<div class="presentation-motion-empty">No animations yet</div>'}
    </section>
    <footer class="presentation-motion-preview-controls">${running ? `<div role="status" class="presentation-motion-progress">${playback.cursor >= playback.total ? 'Preview complete' : `Click ${playback.cursor} of ${playback.total}`}</div><button type="button" data-motion-stop>Stop preview</button><button type="button" data-motion-next ${playback.cursor >= playback.total ? 'disabled' : ''}>Next click →</button>` : `<button type="button" data-motion-preview ${steps.length && !pending ? '' : 'disabled'}>${icon('play')} Preview</button>`}</footer>`;
}
