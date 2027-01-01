import { escapeLineupHtml as escape } from './presentation-lineup-board.mjs';
import { renderLayoutPreview } from './presentation-layout-gallery.mjs';

const footballLayouts = new Set(['match-squad', 'starting-xi', 'lineups', 'build-up', 'set-piece', 'leaderboard']);
const guidance = {
  title: 'One headline, centre stage.',
  'title-subtitle': 'A headline with a supporting line.',
  text: 'A heading and space for your notes.',
  bullets: 'Three editable talking points.',
  media: 'A large image with a heading and caption.',
  split: 'Text on the left. Image on the right.',
  video: 'Video with playback controls and coaching notes.',
  blank: 'An empty canvas for your own composition.',
  'match-squad': 'Select players from your squad after adding the slide.',
  'starting-xi': 'Assign players to the eleven positions. Change formation on the slide.',
  lineups: 'Two teams with independent formations. Drag or select two positions to swap.',
  'build-up': 'Move players and the ball in each step. Advance one click at a time.',
  'set-piece': 'A live link to your saved routine and variant.',
  leaderboard: 'Current standings for the presentation month.',
};

// Kept outside the rendered slide tree: background refreshes must not discard
// the selected layout, source reference, or a name the coach is still typing.
export function openPresentationSlideDialog({ documentRef, templates, initialLayout = 'bullets', getDefaultTitle, catalog = [], renderPreview, onSubmit, onDone }) {
  const dialog = documentRef.createElement('dialog');
  dialog.className = 'presentation-slide-dialog presentation-slide-chooser';
  dialog.setAttribute('aria-labelledby', 'presentation-create-title');
  dialog.innerHTML = `<form>
    <header class="presentation-chooser-header"><h2 id="presentation-create-title">New slide</h2><button type="button" data-cancel aria-label="Cancel new slide">×</button></header>
    <div class="presentation-chooser-body">
      <div class="presentation-chooser-library" aria-label="Slide layouts">
        <div class="presentation-chooser-families" role="group" aria-label="Layout category"><button type="button" data-category="content" aria-pressed="true">Essentials</button><button type="button" data-category="football" aria-pressed="false">Football</button></div>
        ${[['Essentials', false], ['Football', true]].map(([label, isFootball]) => `<section aria-label="${label}" data-layout-category="${isFootball ? 'football' : 'content'}"><div class="presentation-chooser-grid">${templates.filter(t => footballLayouts.has(t.value) === isFootball).map(t => `<button type="button" data-presentation-add-info="${escape(t.value)}" aria-pressed="false"><span class="presentation-layout-thumbnail">${renderLayoutPreview(t.value)}</span><span>${escape(t.label)}</span><i aria-hidden="true">✓</i></button>`).join('')}</div></section>`).join('')}
      </div>
      <section class="presentation-chooser-inspector" aria-label="Selected layout">
        <div class="presentation-chooser-description"><h3 data-layout-title></h3><p data-guidance></p></div>
        <label data-name-label>Slide name<input name="title" aria-label="Slide name" maxlength="90" required autocomplete="off"></label>
        <label data-precision-option hidden><input type="checkbox" name="precision">Scale text boxes with the slide</label>
        <div class="presentation-chooser-source" data-source hidden><label>Routine<select name="routine" aria-label="Routine"><option value="">Choose a routine…</option>${catalog.map(play => `<option value="${escape(play.id)}">${escape(play.title)}</option>`).join('')}</select></label><label>Variant<select name="variant" aria-label="Variant"></select></label><p data-source-hint></p></div>
        <div class="presentation-chooser-preview" data-preview inert aria-hidden="true"><iframe title="Slide preview" tabindex="-1" sandbox="allow-same-origin" scrolling="no"></iframe><span data-preview-loading hidden>Loading preview…</span><span data-preview-empty hidden>Select a routine to preview it</span></div>
        <span class="presentation-chooser-preview-caption">Slide preview · Current theme</span>
        <p class="presentation-chooser-media-note" data-media-note hidden>Choose a file on the slide after adding it.</p>
        <p class="presentation-chooser-error" role="alert" data-error></p>
      </section>
    </div>
    <footer><span>Added at the end</span><div><button type="button" data-cancel>Cancel</button><button type="submit">Add slide</button></div></footer>
  </form>`;
  const input = dialog.querySelector('input');
  const routine = dialog.querySelector('[name="routine"]');
  const variant = dialog.querySelector('[name="variant"]');
  const submit = dialog.querySelector('[type="submit"]');
  const error = dialog.querySelector('[data-error]');
  const preview = dialog.querySelector('[data-preview]');
  const frame = preview.querySelector('iframe');
  const previousFocus = documentRef.activeElement;
  let selected = templates.some(t => t.value === initialLayout) ? initialLayout : templates[0]?.value;
  let closed = false, submitting = false, previewTimer;
  const names = new Map();
  const values = () => {
    const play = catalog.find(item => item.id === routine.value);
    const chosen = play?.variants.find(item => item.id === variant.value);
    return { layout: selected, title: selected === 'set-piece' ? `${play?.title || ''} · ${chosen?.title || ''}` : input.value.trim(),
      precisionCanvas: selected === 'blank' && dialog.querySelector('[name=precision]').checked,
      playId: play?.id, variantId: chosen?.id };
  };
  const updatePreview = () => {
    clearTimeout(previewTimer);
    const html = renderPreview?.(values()) || '';
    frame.hidden = !html;
    preview.querySelector("[data-preview-loading]").hidden = !html;
    preview.querySelector('[data-preview-empty]').hidden = Boolean(html);
    // The same renderer and styles as the slide; sandboxed, inert and never editable.
    frame.srcdoc = `<!doctype html><html><head><base href="/"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><link rel="stylesheet" href="/src/modules/set-pieces-room/set-pieces-room.css"><link rel="stylesheet" href="/src/modules/set-pieces-room/set-pieces-board.css"><link rel="stylesheet" href="/src/modules/presentation-mode/presentation-mode-set-pieces.css"><link rel="stylesheet" href="/src/modules/presentation-mode/presentation-mode-leaderboard.css"><link rel="stylesheet" href="/platform-team-logo.css"><style>html,body{margin:0!important;padding:0!important;width:1280px!important;height:720px!important;overflow:hidden!important;background:transparent!important}.presentation-slide{width:1280px!important;height:720px!important;max-width:none!important;max-height:none!important;--presentation-slide-width:1280px;--presentation-slide-height:720px;box-shadow:none;border-radius:0}.presentation-info-media-panel.is-empty{opacity:1}input,textarea{pointer-events:none}</style></head><body>${html}</body></html>`;
  };
  const setCategory = category => {
    dialog.querySelectorAll('[data-category]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.category === category)));
    dialog.querySelectorAll('[data-layout-category]').forEach(section => { section.hidden = section.dataset.layoutCategory !== category; });
  };
  const updateSource = () => {
    const play = catalog.find(item => item.id === routine.value);
    const chosen = play?.variants.find(item => item.id === variant.value);
    submit.disabled = selected === 'set-piece' && !chosen;
    dialog.querySelector('[data-source-hint]').textContent = !catalog.length
      ? 'No saved routines yet. Create a routine in Set Pieces, then add it here.'
      : chosen ? `${chosen.phaseCount} phases · Linked to Set Pieces` : 'Choose a routine and variant.';
    updatePreview();
  };
  const selectLayout = layout => {
    if (!templates.some(t => t.value === layout)) return;
    selected = layout;
    const linked = selected === 'set-piece';
    dialog.querySelectorAll('[data-presentation-add-info]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.presentationAddInfo === selected)));
    dialog.querySelector('[data-layout-title]').textContent = templates.find(t => t.value === selected).label;
    dialog.querySelector('[data-guidance]').textContent = guidance[selected];
    dialog.querySelector('[data-name-label]').hidden = linked;
    dialog.querySelector('[data-precision-option]').hidden = selected !== 'blank';
    dialog.querySelector('[data-source]').hidden = !linked;
    dialog.querySelector('[data-media-note]').hidden = !['media', 'split', 'video'].includes(selected);
    input.disabled = linked;
    input.value = names.get(selected) ?? getDefaultTitle(selected);
    input.setCustomValidity('');
    error.textContent = '';
    updateSource();
  };
  frame.addEventListener("load", () => { preview.querySelector("[data-preview-loading]").hidden = true; });
  const resize = () => { frame.style.transform = `scale(${preview.clientWidth / 1280})`; };
  const observer = new documentRef.defaultView.ResizeObserver(resize);
  const close = (created = false) => {
    if (closed) return;
    closed = true;
    clearTimeout(previewTimer); observer.disconnect();
    dialog.close(); dialog.remove();
    if (created) onDone?.();
    else (previousFocus?.isConnected ? previousFocus : documentRef.querySelector('[data-presentation-add-info-menu]'))?.focus();
  };
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.querySelectorAll('[data-cancel]').forEach(button => button.addEventListener('click', () => close()));
  dialog.querySelectorAll('[data-category]').forEach(button => button.addEventListener('click', () => {
    const category = button.dataset.category; setCategory(category);
    if (footballLayouts.has(selected) !== (category === 'football')) selectLayout(templates.find(t => footballLayouts.has(t.value) === (category === 'football'))?.value);
  }));
  dialog.querySelectorAll('[data-presentation-add-info]').forEach(button => button.addEventListener('click', () => selectLayout(button.dataset.presentationAddInfo)));
  routine.addEventListener('change', () => {
    const play = catalog.find(item => item.id === routine.value);
    variant.innerHTML = (play?.variants || []).map(item => `<option value="${escape(item.id)}">${escape(item.title)}</option>`).join('');
    updateSource();
  });
  variant.addEventListener('change', updateSource);
  dialog.querySelector('[name=precision]').addEventListener('change', updatePreview);
  dialog.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    if (submitting || closed || submit.disabled) return;
    const choice = values();
    if (!choice.title) { input.setCustomValidity('Enter a slide name.'); input.reportValidity(); return; }
    submitting = true;
    try { onSubmit(choice); close(true); }
    catch {
      error.textContent = 'The slide could not be saved. Your choices are still here. Try again, or reopen New Slide if the presentation or routine changed.';
      submitting = false;
    }
  });
  input.addEventListener('input', () => {
    names.set(selected, input.value); input.setCustomValidity('');
    clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 150);
  });
  documentRef.body.appendChild(dialog);
  setCategory(footballLayouts.has(selected) ? 'football' : 'content');
  selectLayout(selected);
  dialog.showModal(); observer.observe(preview); resize();
  dialog.querySelector('[data-presentation-add-info][aria-pressed="true"]')?.focus();
  return close;
}
