import { presentationThemeStyle, themeForSlide } from "./presentation-mode-themes.mjs";

const changed = { error: "Slides changed. Review them and try again." };
const failed = { error: "Theme could not be saved. Try again." };

export function applyPresentationTheme(editor, value, scope) {
  const { state, view, decks, text } = editor;
  const { dateValue, meetingType, slides, slideIndex, viewOnly } = view.renderedModel;
  const current = slides[slideIndex];
  if (!state.isOpen || state.presenting || viewOnly || editor.access?.viewing() || state.dragSlideIndex !== null ||
      !current?.id || current.readOnly || state.slideIndex !== slideIndex ||
      dateValue !== state.dateValue || meetingType !== state.meetingType) return changed;

  const editable = slides.filter(slide => !slide.readOnly);
  const targets = scope === "all" ? editable : [current];
  const records = new Set(targets.map(slide => `${dateValue}:${meetingType}:${slide.id}`));
  text.textEditing.leave();
  if (text.textEditing.hasPendingChanges() || text.textEditing.hasUnresolvedDrafts(records)) {
    return { error: "Resolve unsaved text before applying a theme." };
  }

  const style = presentationThemeStyle(value, current.style, view.renderedModel.brand);
  // Compare the actual slides the user saw with the latest meeting, including
  // generated slides. Preserve other changes by only patching slideStyles.
  const latest = editor.model.buildModel().slides.filter(slide => !slide.readOnly);
  const stale = editable.length !== latest.length || editable.some((slide, index) => {
    const next = latest[index];
    return slide.id !== next.id || ((scope === "all" || current.id === slide.id) &&
      JSON.stringify(slide.style) !== JSON.stringify(next.style));
  });
  if (stale || new Set(editable.map(slide => slide.id)).size !== editable.length) {
    decks.resetUndoHistory();
    editor.stage.render();
    return changed;
  }

  let before, expected;
  decks.writeDeckForDate(dateValue, deck => {
    before = deck;
    const updates = Object.fromEntries(targets.map(slide => [slide.id, themeForSlide(style, slide)]));
    expected = { ...deck, slideStyles: { ...deck.slideStyles, ...updates } };
    return expected;
  }, { meetingType, recordHistory: false });

  // A failed write must not add an undo step or clear the redo stack.
  if (!decks.decksMatch(expected, decks.getDeckForDate(dateValue, meetingType), dateValue, meetingType)) return failed;
  if (!decks.decksMatch(before, expected, dateValue, meetingType)) decks.pushUndoSnapshot(dateValue, before, meetingType);
  editor.stage.render();
  return { count: targets.length, style };
}
