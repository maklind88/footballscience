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
function secondsInput(attribute, label, ms, disabled) {
  return `<span class="presentation-motion-seconds"><input type="text" inputmode="decimal" autocomplete="off" ${attribute} aria-label="${label}" value="${ms / 1000}" ${disabled ? "disabled" : ""}><span aria-hidden="true">s</span></span>`;
}

function renderStep(step, i, count, name, running) {
  const order = i + 1;
  const options = [["click", "On click"], ...(i
    ? [["with", "With previous"], ["after", "After previous"]]
    : [[step.trigger || "after", "On slide open"]])];
  const trigger = step.trigger || "click";
  const grip = '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3.5"/>';
  return `<li data-motion-step="${i}">
    <div class="presentation-motion-step-head">
      <button type="button" data-motion-drag="${i}" aria-label="Reorder animation ${order}" title="Drag to reorder · Alt + ↑ / ↓" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" ${running || count < 2 ? "disabled" : ""}>
        <svg aria-hidden="true" viewBox="0 0 24 24">${grip}</svg>
      </button>
      <span class="presentation-motion-step-number">${order}</span>
      <div class="presentation-motion-step-copy"><strong>${esc(motionLabels[step.effect])}</strong><span title="${esc(name)}">${esc(name)}</span></div>
      <div class="presentation-motion-step-actions">
        <button type="button" data-motion-up="${i}" aria-label="Move animation ${order} earlier" ${i && !running ? '' : 'disabled'}>${icon('up')}</button>
        <button type="button" data-motion-down="${i}" aria-label="Move animation ${order} later" ${i < count-1 && !running ? '' : 'disabled'}>${icon('down')}</button>
        <button type="button" data-motion-delete="${i}" aria-label="Remove animation ${order}" ${running ? 'disabled' : ''}>${icon('remove')}</button>
      </div>
    </div>
    <div class="presentation-motion-timing">
      <label><span>Start</span><select data-motion-trigger="${i}" aria-label="Start for animation ${order}" ${running ? 'disabled' : ''}>
        ${options.map(([id,label]) => `<option value="${id}" ${id === trigger ? "selected" : ""}>${label}</option>`).join("")}
      </select></label>
      <label><span>Delay</span>${secondsInput(`data-motion-step-delay="${i}"`, `Delay for animation ${order}`, step.delay || 0, running)}</label>
      <label><span>Duration</span>${secondsInput(`data-motion-step-duration="${i}"`, `Duration for animation ${order}`, step.duration, running)}</label>
    </div>
  </li>`;
}

function progress(state, steps) {
  if (steps.some(step => step.followers)) {
    let cursor = 0, remaining = state.cursor;
    for (const step of steps) {
      remaining -= 1 + (step.followers?.length || 0);
      if (remaining < 0) break;
      cursor++;
    }
    state = { ...state, cursor, total: steps.length };
  }
  if (state.pending) return `Waiting for step ${state.cursor + 1}`;
  if (state.cursor >= state.total) return 'Preview complete';
  return `${state.groups === state.total ? 'Click' : 'Step'} ${state.cursor} of ${state.total}`;
}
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

function renderDelivery(delivery) {
  if (!delivery) return "";
  return `<div role="group" aria-label="New effect playback" class="presentation-motion-scope presentation-motion-delivery">
    <button type="button" data-motion-delivery="together" aria-pressed="${delivery === "together"}">Together</button>
    <button type="button" data-motion-delivery="sequence" aria-pressed="${delivery === "sequence"}" title="In selection order">One per click</button>
  </div>`;
}

export function renderMotionPanel({ targets, selected, steps, name, duration, delivery, pending, atLimit, playback, text, scope }) {
  const running = playback.preview;
  const partial = text && scope !== "whole";
  const disabled = !selected || atLimit || pending || running || (scope === "selection" && !text?.range);
  const effects = keys => keys.map(key => `<button type="button" data-motion-add="${key}" ${disabled ? 'disabled' : ''}>${icon(key)}<span>${motionLabels[key]}</span></button>`).join('');
  return `<label class="presentation-motion-object"><span>Object</span><select data-motion-target aria-label="Animation object" ${running ? 'disabled' : ''}><option value="">Choose an object</option>${targets.map(target => `<option value="${esc(target.field)}" ${target.field === selected ? 'selected' : ''}>${esc(target.name)}</option>`).join('')}</select></label>
    ${renderTextScope(text, scope, running)}
    ${!running && !pending ? renderDelivery(delivery) : ""}
    ${pending ? '<div class="presentation-motion-notice" role="status">Drag to set the destination.<button type="button" data-motion-cancel>Cancel</button></div>' : atLimit ? `<p role="status">${esc(atLimit)}</p>` : ''}
    <section class="presentation-motion-group">
      <label class="presentation-motion-duration"><span>New effect duration</span>${secondsInput("data-motion-duration", "Animation duration", duration, running)}</label>
      <div class="presentation-motion-effect-grid ${partial ? 'is-pair' : ''}">
        ${effects(partial ? ['fade-in','fade-out'] : ['fade-in','slide-in','zoom-in','move','fade-out'])}
      </div>
    </section>
    <section class="presentation-motion-sequence"><header><h3>Build order</h3><span>${steps.length} ${steps.length === 1 ? 'step' : 'steps'}</span></header>
      ${steps.length ? `<ol>${steps.map((step,i) => renderStep(step,i,steps.length,name(step),running)).join('')}</ol>` : '<div class="presentation-motion-empty">No animations yet</div>'}
    </section>
    <footer class="presentation-motion-preview-controls">${running ? `<div role="status" class="presentation-motion-progress">${progress(playback, steps)}</div><button type="button" data-motion-stop>Stop preview</button><button type="button" data-motion-next ${playback.cursor >= playback.total ? 'disabled' : ''}>${playback.pending ? "Finish group" : "Next click →"}</button>` : `<button type="button" data-motion-preview ${steps.length && !pending ? '' : 'disabled'}>${icon('play')} Preview</button>`}</footer>`;
}
