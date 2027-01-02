export function createPresentationContextActions(editor) {
  const { win, state, view } = editor;

  function closeContextMenu(options = {}) {
    if (!state.contextMenu) {
      return;
    }
    state.contextMenu = null;
    if (options.render) {
      editor.stage.render();
    }
  }

  function getContextTarget(event) {
    const shapeElement = event.target.closest?.("[data-presentation-shape]");
    if (shapeElement) {
      return {
        shapeId: String(shapeElement.dataset.presentationShapeId || "").trim(),
        slideId: String(shapeElement.dataset.presentationSlideId || "").trim(),
        targetType: "shape",
      };
    }
    const textBoxElement = event.target.closest?.("[data-presentation-text-box-shell]");
    if (textBoxElement) {
      return {
        slideId: String(textBoxElement.dataset.presentationSlideId || "").trim(),
        targetType: "textBox",
        textBoxId: String(textBoxElement.dataset.presentationTextBoxId || "").trim(),
      };
    }
    const slideElement = event.target.closest?.(".presentation-slide");
    if (slideElement) {
      return {
        slideId: String(slideElement.dataset.presentationSlideId || "").trim(),
        targetType: "slide",
      };
    }
    return null;
  }

  function openContextMenu(event) {
    if (
      !state.isOpen ||
      state.presenting ||
      !view.root?.contains(event.target) ||
      event.target.closest?.(".presentation-control-bar, .presentation-footer-nav, .presentation-tool-popover-panel, .presentation-new-slide-popover, .presentation-insert-popover, .presentation-theme-popover")
    ) {
      return;
    }
    const target = getContextTarget(event);
    if (!target?.slideId) {
      return;
    }
    const targetSlide = editor.model.buildModel().slides.find((slide) => slide.id === target.slideId);
    if (targetSlide?.readOnly) {
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    if (target.targetType === "shape" && target.shapeId) {
      state.activeTextTarget = null;
      state.activeShapeTarget = { shapeId: target.shapeId, slideId: target.slideId };
    } else if (target.targetType === "textBox" && target.textBoxId) {
      state.activeShapeTarget = null;
      state.activeTextTarget = { field: editor.selection.getTextBoxField(target.textBoxId), infoId: "", slideId: target.slideId, textBoxId: target.textBoxId };
    }
    const width = 280;
    const height = target.targetType === "slide" ? 410 : 500;
    const maxX = Math.max(8, Number(win?.innerWidth || 1024) - width - 8);
    const maxY = Math.max(8, Number(win?.innerHeight || 768) - height - 8);
    state.contextMenu = {
      ...target,
      x: Math.min(maxX, Math.max(8, Number(event.clientX) || 8)),
      y: Math.min(maxY, Math.max(8, Number(event.clientY) || 8)),
    };
    editor.stage.render();
  }

  function handleContextAction(action = "") {
    const safeAction = String(action || "").trim();
    const menu = state.contextMenu ? { ...state.contextMenu } : null;
    if (!safeAction || !menu) {
      return;
    }
    state.contextMenu = null;
    if (menu.targetType === "slide" && (safeAction === "rename-slide" || safeAction === "slide-actions")) {
      editor.slideContext.fromCanvas(menu, safeAction === "rename-slide");
      return;
    }
    if (safeAction === "text") {
      editor.boxes.addTextBox();
      return;
    }
    if (safeAction === "image" || safeAction === "video") {
      editor.media.openLocalMediaPicker(safeAction);
      return;
    }
    if (safeAction.startsWith("shape:")) {
      editor.shapes.selectShapeTool(safeAction.slice("shape:".length));
      return;
    }
    if (safeAction.startsWith("symbol:")) {
      editor.boxes.addSymbolTextBox(safeAction.slice("symbol:".length));
      return;
    }
    if (safeAction === "delete-object" && (menu.targetType === "textBox" || menu.targetType === "shape")) {
      editor.selection.deleteSelectedObject();
      return;
    }
    if (safeAction === "duplicate-object") {
      if (menu.targetType === "shape" && menu.slideId && menu.shapeId) {
        editor.shapes.duplicateShape(menu.slideId, menu.shapeId);
        return;
      }
      if (menu.targetType === "textBox" && menu.slideId && menu.textBoxId) {
        editor.boxes.duplicateTextBox(menu.slideId, menu.textBoxId);
        return;
      }
    }
    editor.stage.render();
  }

  return { closeContextMenu, openContextMenu, handleContextAction };
}
