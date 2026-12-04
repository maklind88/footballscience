import { renderLayoutPreview } from './presentation-layout-gallery.mjs';

const footballLayouts = new Set(['match-squad', 'starting-xi', 'set-piece', 'leaderboard']);
const guidance = {
  title: 'A single headline. Edit the text directly on the slide.',
  'title-subtitle': 'A headline and a supporting line, both editable on the slide.',
  text: 'A title and a free writing area for your meeting notes.',
  bullets: 'A title and three editable talking points to get started.',
  media: 'Choose an image on the slide, then resize it and edit the notes.',
  split: 'Write on the left and choose an image on the right.',
  video: 'Choose a video on the slide. Playback controls are included; the file stays on this device.',
  blank: 'An empty canvas. Add text, images, players or shapes with Insert.',
  'match-squad': 'Choose the squad players on the slide. Your roster remains unchanged.',
  'starting-xi': 'Choose a formation and assign a player to each position on the slide.',
  'set-piece': 'Choose the routine and variant to present. Playback follows the saved routine.',
  leaderboard: 'Shows the leaderboard for the presentation month. Standings update from the team leaderboard.',
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Kept outside the rendered slide tree: background refreshes must not discard
// the selected layout, source reference, or a name the coach is still typing.
export function openPresentationSlideDialog({ documentRef, templates, initialLayout = 'bullets', getDefaultTitle, catalog = [], onSubmit, onDone }) {
  const dialog = documentRef.createElement('dialog');
  dialog.className = 'presentation-slide-dialog presentation-slide-chooser';
  dialog.setAttribute('aria-labelledby', 'presentation-create-title');
  dialog.innerHTML = `<form>
    <header class="presentation-chooser-header"><div><p>BUILD YOUR MEETING</p><h2 id="presentation-create-title">New slide</h2><span>Choose a layout. Make it yours.</span></div><button type="button" data-cancel aria-label="Cancel new slide">×</button></header>
    <div class="presentation-chooser-body">
      <div class="presentation-chooser-library" aria-label="Slide layouts">
        ${[['Essentials', false], ['Football', true]].map(([label, isFootball]) => `<section aria-label="${label}"><h3>${label}</h3><div class="presentation-chooser-grid">${templates.filter(t => footballLayouts.has(t.value) === isFootball).map(t => `<button type="button" data-presentation-add-info="${escape(t.value)}" aria-pressed="false"><span class="presentation-layout-thumbnail">${renderLayoutPreview(t.value)}</span><span>${escape(t.label)}</span><i aria-hidden="true">✓</i></button>`).join('')}</div></section>`).join('')}
      </div>
      <section class="presentation-chooser-inspector" aria-label="Selected layout">
        <div class="presentation-chooser-preview" data-preview aria-hidden="true"></div>
        <div class="presentation-chooser-description"><p>LAYOUT PREVIEW</p><h3 data-layout-title></h3><p data-guidance></p></div>
        <label data-name-label>Slide name<input name="title" aria-label="Slide name" maxlength="90" required autocomplete="off"></label>
        <div class="presentation-chooser-source" data-source hidden><label>Routine<select name="routine" aria-label="Routine"><option value="">Choose a routine…</option>${catalog.map(play => `<option value="${escape(play.id)}">${escape(play.title)}</option>`).join('')}</select></label><label>Variant<select name="variant" aria-label="Variant"></select></label><p data-source-hint></p></div>
        <p class="presentation-chooser-error" role="alert" data-error></p>
      </section>
    </div>
    <footer><span>Added after the current slide</span><div><button type="button" data-cancel>Cancel</button><button type="submit">Add slide <span aria-hidden="true">↗</span></button></div></footer>
  </form>`;
  const input = dialog.querySelector('input');
  const routine = dialog.querySelector('[name="routine"]');
  const variant = dialog.querySelector('[name="variant"]');
  const submit = dialog.querySelector('[type="submit"]');
  const error = dialog.querySelector('[data-error]');
  const previousFocus = documentRef.activeElement;
  let selected = templates.some(t => t.value === initialLayout) ? initialLayout : templates[0]?.value;
  let customName = false, closed = false, submitting = false;
  const updateSource = () => {
    const play = catalog.find(item => item.id === routine.value);
    const chosen = play?.variants.find(item => item.id === variant.value);
    const linked = selected === 'set-piece';
    submit.disabled = linked && !chosen;
    dialog.querySelector('[data-source-hint]').textContent = !catalog.length
      ? 'No saved routines yet. Create a routine in Set Pieces, then add it here.'
      : chosen ? `${chosen.phaseCount} phases · Linked to Set Pieces` : 'Choose a routine and variant before adding the slide.';
  };
  const selectLayout = layout => {
    if (!templates.some(t => t.value === layout)) return;
    selected = layout;
    const linked = selected === 'set-piece';
    dialog.querySelectorAll('[data-presentation-add-info]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.presentationAddInfo === selected)));
    dialog.querySelector('[data-preview]').innerHTML = renderLayoutPreview(selected);
    dialog.querySelector('[data-layout-title]').textContent = templates.find(t => t.value === selected).label;
    dialog.querySelector('[data-guidance]').textContent = guidance[selected];
    dialog.querySelector('[data-name-label]').hidden = linked;
    dialog.querySelector('[data-source]').hidden = !linked;
    input.disabled = linked;
    if (!customName) input.value = getDefaultTitle(selected);
    error.textContent = '';
    updateSource();
  };
  const close = (created = false) => {
    if (closed) return;
    closed = true;
    dialog.close();
    dialog.remove();
    if (created) onDone?.();
    else (previousFocus?.isConnected ? previousFocus : documentRef.querySelector('[data-presentation-add-info-menu]'))?.focus();
  };
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.querySelectorAll('[data-cancel]').forEach(button => button.addEventListener('click', () => close()));
  dialog.querySelectorAll('[data-presentation-add-info]').forEach(button => button.addEventListener('click', () => selectLayout(button.dataset.presentationAddInfo)));
  routine.addEventListener('change', () => {
    const play = catalog.find(item => item.id === routine.value);
    variant.innerHTML = (play?.variants || []).map(item => `<option value="${escape(item.id)}">${escape(item.title)}</option>`).join('');
    updateSource();
  });
  variant.addEventListener('change', updateSource);
  dialog.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    if (submitting || closed || submit.disabled) return;
    const play = catalog.find(item => item.id === routine.value);
    const chosen = play?.variants.find(item => item.id === variant.value);
    const value = selected === 'set-piece' ? `${play?.title} · ${chosen?.title}` : input.value.trim();
    if (!value) { input.setCustomValidity('Enter a slide name.'); input.reportValidity(); return; }
    submitting = true;
    try {
      onSubmit({ layout: selected, title: value, playId: play?.id, variantId: chosen?.id });
      close(true);
    } catch {
      error.textContent = 'The slide could not be saved. Your choices are still here. Try again, or reopen New Slide if the presentation or routine changed.';
      submitting = false;
    }
  });
  input.addEventListener('input', () => { customName = true; input.setCustomValidity(''); });
  documentRef.body.appendChild(dialog);
  selectLayout(selected);
  dialog.showModal();
  dialog.querySelector('[aria-pressed="true"]')?.focus();
  return close;
}
