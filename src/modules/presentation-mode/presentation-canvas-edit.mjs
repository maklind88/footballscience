function onSlide(slide, target) {
  if (target.slideId !== slide.id) return false;
  if (target.kind === "media") return !slide.infoSlide?.systemGenerated && slide.infoSlide?.mediaId === target.id;
  const items = target.kind === "shape" ? slide.shapes : slide.textBoxes;
  return items?.some(item => item.id === target.id && !item.hiddenByArchive);
}

// A gesture is one history entry, only after the whole selection was saved.
// A newer edit or a recovered draft must never be replaced by a stale snapshot.
export function commitCanvasEdit(editor, model, targets, change) {
  const { state, view, decks, selection, text: { textEditing } } = editor;
  const { dateValue, meetingType } = state;
  const batch = selection.marquee.current;
  const slide = model.slides[model.slideIndex];
  if (!state.isOpen || state.presenting || editor.access?.viewing() || selection.marquee.dragging ||
      !slide || slide.readOnly || model.viewOnly || view.renderedModel?.slides[state.slideIndex]?.id !== slide.id ||
      view.renderedModel.dateValue !== dateValue || view.renderedModel.meetingType !== meetingType) return null;
  const error = message => {
    const alert = view.root?.querySelector("[data-presentation-object-actions] [role=alert]");
    if (alert) alert.textContent = message;
    return null;
  };
  const changed = "Selection changed. Select the objects again.";
  if ((batch && !batch.canvas.isConnected) || !targets.every(target => onSlide(slide, target))) return error(changed);
  const record = `${dateValue}:${meetingType}:${slide.id}`;
  editor.tools.objectTools.cancel();
  editor.tools.motionPlayback.stop();
  textEditing.leave();
  if (textEditing.hasPendingChanges() || textEditing.hasUnresolvedDrafts(new Set([record]))) {
    return error("Resolve unsaved text before editing these objects.");
  }
  const previous = batch?.deck || decks.getDeckForDate();
  let next;
  try {
    decks.writeDeckForDate(dateValue, deck => {
      if (!decks.decksMatch(previous, deck, dateValue, meetingType)) return deck;
      next = change(deck, slide.id, targets);
      return next;
    }, { recordHistory: false });
    if (!next) return error(changed);
    if (!decks.decksMatch(next, decks.getDeckForDate(), dateValue, meetingType)) {
      return error("Could not save. Try again.");
    }
  } catch {
    return error("Could not save. Try again.");
  }
  decks.pushUndoSnapshot(dateValue, previous, meetingType);
  return next;
}
