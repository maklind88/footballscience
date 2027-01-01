import { createTextFieldGestures } from "./presentation-text-field-gestures.mjs";
import { createBoxGestures } from "./presentation-box-gestures.mjs";
import { createShapeGestures } from "./presentation-shape-gestures.mjs";

export function createPresentationPointerInput(editor) {
  const { documentRef, state, view } = editor;

  // After native HTML drag/drop WebKit can report the next left press as
  // pointermove (button 0) instead of pointerdown. Ordinary motion uses -1.
  function watchPressAfterSlideDrag() {
    const stop = () => {
      documentRef.removeEventListener("pointerdown", stop, true);
      documentRef.removeEventListener("pointermove", recoverPress, true);
    };
    function recoverPress(event) {
      if (event.pointerType !== "mouse" || event.button !== 0 || event.buttons !== 1) return;
      stop();
      if (state.dragSlideIndex === null && event.target.closest?.("[data-presentation-stage]")) {
        handleTextActivation(event);
      }
    }
    documentRef.addEventListener("pointerdown", stop, true);
    documentRef.addEventListener("pointermove", recoverPress, true);
  }

  function handleTextActivation(event) {
    if (event.target.closest?.("[data-display-desk], [data-coach-notes], [data-session-switch], [data-session-replay], [data-build-step]")) return;
    if (!state.shapeDrawTool && event.target.closest?.("[data-build-up]")) return;
    if (!state.isOpen || !view.root?.contains(event.target)) {
      return;
    }
    if (!event.target.closest?.(".presentation-slide-tabs")) editor.drag.clearSelection();
    if (event.target.closest("[data-presentation-motion-menu]")) {
      if (event.target.closest("summary")) editor.selection.syncTextToolbar();
      return;
    }
    // A pending animation destination takes precedence over a layout drag.
    if (editor.tools.objectTools.down(event)) return;
    if (editor.selection.marquee.toggle(event) || editor.selection.marquee.beginMove(event)) return;
    if (!event.target.closest?.("[data-presentation-object-actions]")) editor.selection.marquee.clear();
    if (event.target.closest?.("[data-presentation-color-menu] > summary, [data-presentation-style-menu] > summary")) {
      editor.selection.syncTextToolbar();
    }
    if (editor.tools.inlineText.handle(event) || event.target.closest("[data-presentation-draft-recovery], [data-presentation-undo-choice], [data-presentation-text-status]")) return;
    if (
      event.target.closest?.(
        "[data-lineup-picker], [data-presentation-object-actions], [data-presentation-context-menu], .presentation-tool-popover-panel, .presentation-insert-popover, .presentation-new-slide-popover, .presentation-theme-popover"
      )
    ) {
      return;
    }
    if (editor.tools.lineupEditor.down(event)) return;
    const infoMediaResizeHandle = event.target.closest("[data-presentation-resize-info-media]");
    if (infoMediaResizeHandle) {
      boxGestures.beginInfoMediaResize(event, infoMediaResizeHandle);
      return;
    }
    const pointerTextFieldHandle = fieldGestures.getTextFieldPointerHandle(event);
    if (pointerTextFieldHandle?.type === "resize") {
      fieldGestures.beginTextFieldResize(event, pointerTextFieldHandle);
      return;
    }
    if (pointerTextFieldHandle?.type === "drag") {
      fieldGestures.beginTextFieldDrag(event, pointerTextFieldHandle);
      return;
    }
    const resizeHandle = event.target.closest("[data-presentation-resize-text-box]");
    if (resizeHandle) {
      boxGestures.beginTextBoxResize(event, resizeHandle);
      return;
    }
    const textFieldResizeHandle = event.target.closest("[data-presentation-resize-text-field]");
    if (textFieldResizeHandle) {
      fieldGestures.beginTextFieldResize(event, textFieldResizeHandle);
      return;
    }
    const shapeResizeHandle = event.target.closest("[data-presentation-resize-shape]");
    if (shapeResizeHandle) {
      shapeGestures.beginShapeResize(event, shapeResizeHandle);
      return;
    }
    const dragHandle = event.target.closest("[data-presentation-drag-text-box]");
    if (dragHandle && !event.target.closest("[data-lineup-color], [data-lineup-formation], video, button")) {
      boxGestures.beginTextBoxDrag(event, dragHandle);
      return;
    }
    const textFieldDragHandle = event.target.closest("[data-presentation-drag-text-field]");
    if (textFieldDragHandle) {
      fieldGestures.beginTextFieldDrag(event, textFieldDragHandle);
      return;
    }
    const slideElement = event.target.closest(".presentation-slide");
    if (
      state.shapeDrawTool &&
      slideElement &&
      !event.target.closest("[data-presentation-text-toolbar], [data-presentation-shape], [data-presentation-text-box-shell]")
    ) {
      shapeGestures.beginShapeDraw(event, slideElement);
      return;
    }
    const shapeElement = event.target.closest("[data-presentation-shape]");
    if (shapeElement) {
      shapeGestures.beginShapeDrag(event, shapeElement);
      return;
    }
    if (event.target.closest("[data-presentation-text-field], [data-presentation-text-box-shell], .presentation-info-media-panel.is-image")) {
      editor.selection.setActiveTextTargetFromElement(event.target);
      return;
    }
    if (
      !event.target.closest(
        "[data-presentation-text-toolbar], [data-presentation-text-box-shell], [data-presentation-shape], [data-presentation-context-menu], .presentation-insert-popover, .presentation-new-slide-popover, .presentation-theme-popover"
      )
    ) {
      editor.selection.hideTextToolbar();
      editor.selection.marquee.begin(event);
    }
  }

  const gestureContext = {
    documentRef,
    state,
    getDeckForDate: editor.decks.getDeckForDate,
    syncTextToolbar: editor.selection.syncTextToolbar,
  };
  const fieldGestures = createTextFieldGestures({
    ...gestureContext,
    applyTextFieldLayoutStyle: editor.selection.applyTextFieldLayoutStyle,
    updateTextFieldLayout: editor.fields.updateTextFieldLayout,
    getActiveTextElement: editor.selection.getActiveTextElement,
  });
  const boxGestures = createBoxGestures({
    ...gestureContext,
    textEditing: editor.text.textEditing,
    getTextBoxField: editor.selection.getTextBoxField,
    updateInfoMediaLayout: editor.fields.updateInfoMediaLayout,
    updateTextBoxPosition: editor.boxes.updateTextBoxPosition,
    updateTextBoxBounds: editor.boxes.updateTextBoxBounds,
  });
  const shapeGestures = createShapeGestures({
    ...gestureContext,
    textEditing: editor.text.textEditing,
    buildModel: editor.model.buildModel,
    render: editor.stage.render,
    addShape: editor.shapes.addShape,
    updateShapePosition: editor.shapes.updateShapePosition,
    updateShapeBounds: editor.shapes.updateShapeBounds,
  });

  return { handleTextActivation, watchPressAfterSlideDrag, fieldGestures, boxGestures, shapeGestures };
}
