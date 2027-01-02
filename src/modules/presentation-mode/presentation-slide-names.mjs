// Navigation names are meeting-local, versioned text, independent of the
// on-canvas heading. An empty override restores automatic title tracking.
const field = "slide.name";
export const maxSlideName = 90;
export const customSlideName = slide => slide?.textOverrides?.[field]?.trim() || "";
export const slideTitle = slide => customSlideName(slide) || (slide?.systemKind ? slide.label : slide?.infoSlide?.title?.trim() || slide?.label) || "";

export function nameDuplicate(deck, copy) {
  const fields = deck.textOverrides?.[copy.id];
  if (fields?.[field]?.trim()) {
    fields[field] = fields[field].slice(0, maxSlideName - 5).trimEnd() + " Copy";
  } else {
    copy.title = String(copy.title || "").slice(0, 85).trimEnd() + " Copy";
  }
}

export function renameSlide(editor, slide, name) {
  const { decks, state, text } = editor;
  text.textEditing.leave();
  if (text.textEditing.hasPendingChanges()) return "Save your text before renaming this slide.";
  const deck = decks.getDeckForDate();
  const stored = () => decks.getDeckForDate().textOverrides?.[slide.id]?.[field] || "";
  if (slide.readOnly || !decks.canWrite(deck) ||
      !editor.navigation.getResolvedSlideOrderForDate(deck, state.dateValue).includes(slide.id) ||
      (deck.textOverrides?.[slide.id]?.[field] || "") !== customSlideName(slide)) {
    return "This slide has changed. Reopen the menu and try again.";
  }
  if (name === customSlideName(slide)) return "";
  editor.fields.updateTextOverride(slide.id, field, name, { recordHistory: false });
  if (stored() !== name) return "Could not save the slide name. Try again.";
  decks.pushUndoSnapshot(state.dateValue, deck, state.meetingType);
  return "";
}
