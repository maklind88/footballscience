import { motionTimeline } from "./presentation-motion.mjs";
import { motionGroups } from "./presentation-motion-timing.mjs";

// Resolve only the selected, editable object. A slide or a built-in heading is never a deletion target.
export function selectedDeletionTarget(model = {}) {
  const slide = model.slides?.[model.slideIndex];
  if (!slide || slide.readOnly || model.presenting || model.viewOnly) return null;
  const shape = model.activeShapeTarget;
  if (shape?.slideId === slide.id && slide.shapes?.some(item => item.id === shape.shapeId)) {
    return { kind: 'shape', slideId: slide.id, id: shape.shapeId };
  }
  const text = model.activeTextTarget;
  if (text?.slideId !== slide.id) return null;
  if (text.textBoxId && slide.textBoxes?.some(item => item.id === text.textBoxId && !item.hiddenByArchive)) {
    return { kind: 'textBox', slideId: slide.id, id: text.textBoxId };
  }
  if (text.field === 'info.media' && slide.infoSlide?.mediaId && !slide.infoSlide.systemGenerated) {
    return { kind: 'media', slideId: slide.id, id: slide.infoSlide.mediaId };
  }
  return null;
}

// Removing the first effect of a click must not attach the remaining objects
// to the previous click or make them appear automatically on slide entry.
function remainingStyles(styles, removed) {
  const result = Object.fromEntries(Object.entries(styles).filter(([field]) => !removed.has(field)));
  const steps = motionTimeline(styles);
  for (const group of motionGroups(steps)) {
    if (group.automatic || !removed.has(steps[group.start].field)) continue;
    const first = steps.slice(group.start, group.end).find(step => !removed.has(step.field));
    if (!first) continue;
    const style = result[first.field];
    const motion = style.motion.map((step, i) => i === first.index ? { ...step, trigger: "click" } : step);
    result[first.field] = { ...style, motion };
  }
  return result;
}

function removeObjects(deck, slideId, targets) {
  const boxes = new Set(), shapes = new Set(), fields = new Set();
  let media = false;
  for (const { kind, id } of targets) {
    if (kind === "textBox") {
      boxes.add(id);
      fields.add(`textbox.${id}.text`);
    } else if (kind === "shape") {
      shapes.add(id);
      fields.add(`shape.${id}`);
    } else {
      media = true;
      fields.add("info.media");
    }
  }
  const replace = (map, value) => ({ ...map, [slideId]: value });
  const clean = map => replace(map, Object.fromEntries(Object.entries(map[slideId] || {})
    .filter(([field]) => !fields.has(field))));
  return {
    ...deck,
    textBoxes: replace(deck.textBoxes, (deck.textBoxes[slideId] || []).filter(box => !boxes.has(box.id))),
    shapes: replace(deck.shapes, (deck.shapes[slideId] || []).filter(shape => !shapes.has(shape.id))),
    textFieldStyles: replace(deck.textFieldStyles, remainingStyles(deck.textFieldStyles[slideId] || {}, fields)),
    textOverrides: clean(deck.textOverrides),
    textOverrideUpdatedAt: clean(deck.textOverrideUpdatedAt),
    // Remove references only. Undo and other slides can still use the original attachment.
    infoSlides: media ? deck.infoSlides.map(slide => slide.id === slideId
      ? { ...slide, mediaId: "", mediaName: "", mediaMimeType: "", mediaSize: 0 } : slide) : deck.infoSlides,
  };
}

function onSlide(slide, target) {
  if (target.slideId !== slide.id) return false;
  if (target.kind === "media") return !slide.infoSlide?.systemGenerated && slide.infoSlide?.mediaId === target.id;
  const items = target.kind === "shape" ? slide.shapes : slide.textBoxes;
  return items?.some(item => item.id === target.id && !item.hiddenByArchive);
}

export function deleteCanvasSelection(editor) {
  const { state, view, decks, selection, text: { textEditing } } = editor;
  const { dateValue, meetingType } = state;
  if (!state.isOpen || state.presenting || editor.access?.viewing() || selection.marquee.dragging) return false;
  const batch = selection.marquee.current;
  if (!batch && !state.activeShapeTarget && !state.activeTextTarget) return false;
  const model = editor.model.buildModel();
  const slide = model.slides[model.slideIndex];
  if (!slide || slide.readOnly || model.viewOnly || view.renderedModel?.slides[state.slideIndex]?.id !== slide.id) return false;
  const targets = batch?.targets || [selectedDeletionTarget(model)].filter(Boolean);
  if (!targets.length) return false;
  const error = message => {
    const alert = view.root?.querySelector("[data-presentation-object-actions] [role=alert]");
    if (alert) alert.textContent = message;
    return true;
  };
  const changed = "Selection changed. Select the objects again.";
  if ((batch && !batch.canvas.isConnected) || !targets.every(target => onSlide(slide, target))) return error(changed);
  const record = `${dateValue}:${meetingType}:${slide.id}`;
  editor.tools.objectTools.cancel();
  editor.tools.motionPlayback.stop();
  textEditing.leave();
  if (textEditing.hasPendingChanges() || textEditing.hasUnresolvedDrafts(new Set([record]))) {
    return error("Resolve unsaved text before deleting.");
  }
  const previous = batch?.deck || decks.getDeckForDate();
  let next;
  try {
    decks.writeDeckForDate(dateValue, deck => {
      if (!decks.decksMatch(previous, deck, dateValue, meetingType)) return deck;
      next = removeObjects(deck, slide.id, targets);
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
  for (const target of targets) {
    if (target.kind === "textBox") textEditing.discardDeletedRecord(record, selection.getTextBoxField(target.id));
  }
  selection.marquee.clear();
  state.activeTextTarget = state.activeShapeTarget = null;
  editor.stage.render();
  return true;
}

export function syncObjectDeleteControl(root, model, batch) {
  const pager = root?.querySelector?.('.presentation-footer-pager');
  if (!pager) return;
  let controls = pager.querySelector('[data-presentation-object-actions]');
  const count = batch?.targets.length || (selectedDeletionTarget(model) ? 1 : 0);
  if (!count || model.presenting || model.viewOnly) { controls?.remove(); return; }
  if (!controls) {
    controls = pager.ownerDocument.createElement('div');
    controls.dataset.presentationObjectActions = '';
    controls.className = 'presentation-object-actions';
    controls.innerHTML = `<span role="alert"></span><button type="button" data-presentation-delete-object title="Delete / Backspace">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>
      <span></span></button>`;
    pager.prepend(controls);
  }
  const button = controls.querySelector("button");
  button.setAttribute("aria-label", count === 1 ? "Delete selected object" : `Delete ${count} selected objects`);
  button.dataset.count = String(count);
  button.querySelector("span").textContent = count === 1 ? "Delete object" : `Delete ${count} objects`;
}
