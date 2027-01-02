import { slideTitle } from "./presentation-slide-names.mjs";
import { normalizeTransition, withSlideTransition } from "./presentation-transition-settings.mjs";
import { renderTransitionPanel, bindTransitionPanel } from "./presentation-transition-panel.mjs";
import { previewTransition } from "./presentation-transition-visuals.mjs";
import { openTransitionBatch } from "./presentation-transition-batch.mjs";

export function createTransitionEditor(editor) {
  const { view, state } = editor;
  function tabs(panel, slide, busy) {
    if (busy || !slide || slide.readOnly || editor.access?.viewing()) return "";
    const transition = panel.dataset.tab === "transition";
    return `<div role="group" aria-label="Animation type" class="presentation-motion-tabs">
      <button type="button" data-motion-tab="effects" aria-pressed="${!transition}">Effects</button>
      <button type="button" data-motion-tab="transition" aria-pressed="${transition}">Transition</button>
    </div>`;
  }

  function mount(panel, tabs, model) {
    const session = view.meetingSession;
    const slide = model.slides[model.slideIndex];
    const next = model.slides[model.slideIndex + 1];
    const nextLabel = next ? slideTitle(next) || `Slide ${model.slideIndex + 2}` : "";
    let settings = normalizeTransition(slide.transition);
    panel.innerHTML = tabs + renderTransitionPanel({ settings, nextLabel });
    const matches = () => state.isOpen && !state.presenting && !editor.access?.viewing() &&
      view.meetingSession === session && state.dateValue === model.dateValue && state.meetingType === model.meetingType &&
      editor.model.buildModel().slides[state.slideIndex]?.id === slide.id;
    panel.querySelector("[data-transition-all]").onclick = () => {
      panel.querySelector("input:focus")?.blur();
      const invalid = panel.querySelector("input:invalid");
      if (invalid) invalid.reportValidity();
      else if (matches()) openTransitionBatch(editor);
    };
    bindTransitionPanel(panel, {
      settings,
      save(value) {
        if (!matches()) return false;
        try {
          editor.text.textEditing.leave();
          if (editor.text.textEditing.hasPendingChanges() || !matches()) return false;
          editor.decks.writeDeckForDate(model.dateValue, deck => {
            // Reject an edit against a stale menu, retaining unrelated changes.
            const stored = normalizeTransition(deck.slideTransitions?.[slide.id]);
            if (JSON.stringify(stored) !== JSON.stringify(settings)) return deck;
            return withSlideTransition(deck, slide.id, value);
          });
          const saved = normalizeTransition(editor.decks.getDeckForDate().slideTransitions?.[slide.id]);
          if (JSON.stringify(saved) !== JSON.stringify(value)) return false;
          settings = saved;
          editor.selection.syncHistoryControls();
          return true;
        } catch {
          return false;
        }
      },
      preview(value) {
        if (!next || !matches()) return;
        const fresh = editor.model.buildModel();
        if (fresh.slides[fresh.slideIndex + 1]?.id !== next.id) return;
        panel.closest("details").open = false;
        const stage = view.root.querySelector("[data-presentation-stage]");
        previewTransition(stage, fresh, m => editor.renderer.renderActiveSlide(m), value);
      },
    });
  }
  return { tabs, mount };
}
