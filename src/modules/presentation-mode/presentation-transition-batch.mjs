import { normalizeTransition } from "./presentation-transition-settings.mjs";
import { renderTransitionPanel, bindTransitionPanel } from "./presentation-transition-panel.mjs";

const changed = "Slides or transitions have changed. Reopen Transition to review them.";
const failed = "Could not save transitions. Please try again.";
const settingsFor = (deck, id) => normalizeTransition(deck.slideTransitions?.[id]);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Cover, Overview and training blocks can have transitions even when they
// cannot be copied or deleted. The pinned birthday slide is read-only.
function prepareBatch(editor, keys) {
  const { decks, state, view } = editor;
  const { dateValue, meetingType, slides } = view.renderedModel;
  const session = view.meetingSession;
  const current = () => state.isOpen && !state.presenting && state.dragSlideIndex === null &&
    view.meetingSession === session && dateValue === state.dateValue && meetingType === state.meetingType &&
    (!editor.access || (!editor.access.viewing() && editor.access.canRender()));
  if (!current()) return;
  editor.text.textEditing.leave();
  const all = slides.filter(slide => !slide.readOnly).map(slide => slide.id);
  const selected = all.filter(id => keys.has(id));
  const sameOrder = deck => equal(all, editor.navigation.getResolvedSlideOrderForDate(deck, dateValue));
  // A change in Animate can be saved without repainting the slide strip.
  const initial = decks.getDeckForDate(dateValue, meetingType);
  if (!all.length || new Set(all).size !== all.length || selected.length !== keys.size || !sameOrder(initial) || !current()) return;
  const targets = selected.length ? selected : all;
  const active = slides[state.slideIndex]?.id;
  const source = targets.includes(active) ? active : targets[0];
  const settings = settingsFor(initial, source);

  function commit(ids, value) {
    if (!current()) return changed;
    const records = new Set(ids.map(id => `${dateValue}:${meetingType}:${id}`));
    if (editor.text.textEditing.hasPendingChanges() || editor.text.textEditing.hasUnresolvedDrafts(records)) {
      return "Resolve unsaved text before applying transitions.";
    }
    let before, expected;
    decks.writeDeckForDate(dateValue, deck => {
      // A conflict on even one target cancels the whole operation. Merge
      // unrelated edits from the current store, never from the old dialog.
      if (!sameOrder(deck) || ids.some(id => !equal(settingsFor(initial, id), settingsFor(deck, id)))) return deck;
      before = deck;
      const updates = Object.fromEntries(ids.map(id => [id, value]));
      expected = { ...deck, slideTransitions: { ...deck.slideTransitions, ...updates } };
      return expected;
    }, { meetingType, recordHistory: false });
    if (!expected) {
      decks.resetUndoHistory();
      editor.selection.syncHistoryControls();
      return changed;
    }
    const matches = other => decks.decksMatch(expected, other, dateValue, meetingType);
    if (!matches(decks.getDeckForDate(dateValue, meetingType))) return failed;
    if (!decks.decksMatch(initial, before, dateValue, meetingType)) decks.resetUndoHistory();
    if (!matches(before)) decks.pushUndoSnapshot(dateValue, before, meetingType);
    return "";
  }

  return {
    all, selected, settings, commit,
    sourceNumber: slides.findIndex(slide => slide.id === source) + 1,
    locked: slides.length - all.length,
    mixed: ids => ids.some(id => !equal(settingsFor(initial, id), settings)),
  };
}

function dialogContent(batch) {
  const { all, selected, settings } = batch;
  return `<form>
    <header><h2>Slide transition</h2>
      <button type="button" data-dismiss aria-label="Close transition settings">×</button>
    </header>
    <div class="presentation-transition-targets" role="group" aria-label="Apply to">
      ${selected.length ? `<button type="button" data-scope="selected">Selected <span>${selected.length}</span></button>` : ""}
      <button type="button" data-scope="all" ${selected.length ? "" : "disabled"}>All slides <span>${all.length}</span></button>
    </div>
    <div data-transition-summary aria-live="polite"></div>
    ${renderTransitionPanel({ settings, batch: true })}
    <footer>
      <button type="button" data-cancel-transition>Cancel</button>
      <button type="submit" data-apply-transition></button>
    </footer>
  </form>`;
}

export function openTransitionBatch(editor, keys = new Set(), onApplied) {
  const { documentRef, view } = editor;
  const dialog = documentRef.createElement("dialog");
  dialog.className = "presentation-batch-transition";
  dialog.setAttribute("aria-label", "Slide transition");
  function close() {
    if (view.cancelSlideDialog === close) view.cancelSlideDialog = null;
    dialog.close();
    dialog.remove();
  }
  view.cancelSlideDialog?.();
  view.cancelSlideDialog = close;
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
  let batch;
  try { batch = prepareBatch(editor, keys); } catch { /* Show a recoverable error below. */ }
  if (!batch) {
    if (view.cancelSlideDialog !== close) return;
    dialog.innerHTML = `<p role="alert">${changed}</p><button type="button" data-cancel-transition>Close</button>`;
    editor.stage.render();
  } else {
    dialog.innerHTML = dialogContent(batch);
    bindBatch(dialog, batch, count => {
      close();
      editor.stage.render();
      onApplied?.(count);
    });
    dialog.querySelector("[data-dismiss]").onclick = close;
  }
  dialog.querySelector("[data-cancel-transition]").onclick = close;
  documentRef.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('[data-transition-effect][aria-pressed="true"]')?.focus({ preventScroll: true });
  return close;
}

function bindBatch(dialog, batch, onSuccess) {
  const { selected, all, locked, sourceNumber } = batch;
  const apply = dialog.querySelector("[data-apply-transition]");
  const summary = dialog.querySelector("[data-transition-summary]");
  const scopes = dialog.querySelectorAll("[data-scope]");
  let targets, settings = batch.settings;
  function setScope(ids) {
    targets = ids;
    for (const button of scopes) button.setAttribute("aria-pressed", String(batch[button.dataset.scope] === ids));
    const details = [];
    if (batch.mixed(ids)) details.push(`Mixed settings · Starting from slide ${sourceNumber}`);
    if (ids === all && locked) details.push(`${locked} locked slide${locked === 1 ? "" : "s"} excluded`);
    summary.textContent = details.join(" · ");
    apply.textContent = `Apply to ${ids.length} slide${ids.length === 1 ? "" : "s"}`;
  }
  setScope(selected.length ? selected : all);
  for (const button of scopes) button.onclick = () => setScope(batch[button.dataset.scope]);
  bindTransitionPanel(dialog, {
    settings,
    save(value) { settings = value; return true; },
  });
  const form = dialog.querySelector("form");
  form.onsubmit = event => {
    event.preventDefault();
    // Some browsers keep the time input focused when a button is tapped.
    form.querySelector("input:focus")?.blur();
    if (!dialog.open || !form.reportValidity()) return;
    let error;
    try { error = batch.commit(targets, settings); } catch { error = failed; }
    if (error) dialog.querySelector("[data-transition-error]").textContent = error;
    else onSuccess(targets.length);
  };
}
