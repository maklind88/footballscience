import {
  normalizeFontSize, normalizeHexColor, normalizeOpacity,
} from "./presentation-style-values.mjs";
import { createPresentationMarquee } from "./presentation-marquee.mjs";
import { deleteCanvasSelection, syncObjectDeleteControl } from "./presentation-object-deletion.mjs";
import {
  clampTextFieldHeight, clampTextFieldWidth, normalizeTextFieldOffset,
} from "./presentation-canvas-geometry.mjs";
import { normalizeTextFieldStyles } from "./presentation-deck-normalization.mjs";
import { changeTextStyle, styleAtRange } from "./presentation-text-runs.mjs";
import { textPaletteKey } from "./presentation-mode-themes.mjs";
import { currentTextSelection, readEditableContent, restoreTextSelection } from "./presentation-text-range.mjs";
import { textValue } from "./presentation-text-editing.mjs";

export function createPresentationObjectSelection(editor) {
  const { documentRef, win, isEditableTarget, state, view } = editor;

  function getTextBoxField(boxId = "") {
    return `textbox.${String(boxId || "").trim()}.text`;
  }

  function getTextFieldElement(slideId = "", field = "") {
    if (!view.root || typeof view.root.querySelectorAll !== "function") {
      return null;
    }
    return [...view.root.querySelectorAll("[data-presentation-slide-id][data-presentation-text-field]")].find(
      (element) =>
        element.dataset.presentationSlideId === slideId &&
        element.dataset.presentationTextField === field
    );
  }

  function createTextFieldControlElement(className = "", attributes = {}) {
    const element = documentRef.createElement?.("span");
    if (!element) {
      return null;
    }
    element.className = className;
    element.setAttribute("contenteditable", "false");
    element.setAttribute("aria-hidden", "true");
    Object.entries(attributes).forEach(([name, value]) => {
      element.setAttribute(name, value);
    });
    return element;
  }

  function ensureTextFieldControls(textElement = null) {
    if (
      state.presenting ||
      !textElement ||
      !textElement.dataset.presentationTextObject
    ) {
      return;
    }
    const field = String(textElement.dataset.presentationTextField || "").trim();
    const slideId = String(textElement.dataset.presentationSlideId || "").trim();
    if (!field || !slideId) {
      return;
    }
    const existingEdges = textElement.querySelectorAll?.("[data-presentation-drag-text-field]") || [];
    const existingResizeHandles = textElement.querySelectorAll?.("[data-presentation-resize-text-field]") || [];
    if (existingEdges.length === 4 && existingResizeHandles.length === 8) {
      return;
    }
    [...existingEdges, ...existingResizeHandles].forEach((handle) => handle.remove?.());
    ["top", "right", "bottom", "left"].forEach((edge) => {
      const handle = createTextFieldControlElement(`presentation-text-field-edge-handle is-${edge}`, {
        "data-presentation-drag-text-field": field,
        "data-presentation-slide-id": slideId,
      });
      if (handle) {
        textElement.appendChild(handle);
      }
    });
    ["nw", "n", "ne", "e", "se", "s", "sw", "w"].forEach((axis) => {
      const handle = createTextFieldControlElement(`presentation-object-resize-handle presentation-text-field-resize-handle is-${axis}`, {
        "data-presentation-resize-text-field": field,
        "data-presentation-resize-axis": axis,
        "data-presentation-slide-id": slideId,
      });
      if (handle) {
        textElement.appendChild(handle);
      }
    });
  }

  function applyTextFieldLayoutStyle(element, bounds = {}) {
    if (!element) {
      return;
    }
    const offsetX = normalizeTextFieldOffset(bounds.offsetX);
    const offsetY = normalizeTextFieldOffset(bounds.offsetY);
    element.style.transform = `translate3d(calc(var(--presentation-slide-width, 1px) * ${offsetX / 100}), calc(var(--presentation-slide-height, 1px) * ${offsetY / 100}), 0)`;
    if (bounds.width) {
      element.style.display = "inline-flex";
      element.style.alignItems = "center";
      element.style.width = `calc(var(--presentation-slide-width, 1px) * ${clampTextFieldWidth(bounds.width) / 100})`;
      element.style.maxWidth = "calc(var(--presentation-slide-width, 1px) * .94)";
    }
    if (bounds.height) {
      element.style.minHeight = `calc(var(--presentation-slide-height, 1px) * ${clampTextFieldHeight(bounds.height) / 100})`;
    }
    if (bounds.fontSize) {
      element.style.fontSize = `${Number((Number(normalizeFontSize(bounds.fontSize)) / 16).toFixed(3))}rem`;
    }
  }

  function getActiveTextStyle() {
    const target = state.activeTextTarget;
    if (!target?.slideId || !target.field) {
      return {};
    }
    // Selection changes fire while dragging or typing. Read the rendered slide
    // rather than loading the full meeting store on every cursor movement.
    const slide = view.renderedModel?.slides[state.slideIndex];
    const style = (slide?.id === target.slideId ? slide.textFieldStyles
      : editor.decks.getDeckForDate().textFieldStyles?.[target.slideId])?.[target.field] || {};
    const el = getActiveTextElement();
    const selection = currentTextSelection(el);
    const effective = styleAtRange(style, selection);
    return selection?.end > selection?.start ? { ...effective, selected: true } : effective;
  }

  function updateActiveTextStyle(field = "", value = "") {
    const target = state.activeTextTarget;
    const allowedFields = new Set(["fontSize", "textColor", "fontWeight", "textAlign"]);
    if (!target?.slideId || !target.field || !allowedFields.has(field)) {
      return;
    }
    const element = getActiveTextElement();
    if (!element || state.presenting || editor.access?.viewing()) return;
    const selection = currentTextSelection(element);
    editor.text.textEditing.leave();
    if (selection?.invalid || editor.text.textEditing.hasPendingChanges()) throw new Error("Select the text again.");
    const length = textValue(element).length;
    const normalized = field === "textColor" ? normalizeHexColor(value, "#f8fafc") : value;
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      textFieldStyles: normalizeTextFieldStyles({
        ...deck.textFieldStyles,
        [target.slideId]: {
          ...(deck.textFieldStyles?.[target.slideId] || {}),
          [target.field]: changeTextStyle(deck.textFieldStyles?.[target.slideId]?.[target.field] || {},
            selection, field, normalized, length, textPaletteKey(deck.slideStyles?.[target.slideId])),
        },
      }),
    }));
    editor.stage.render();
    focusActiveTextElement();
    restoreTextSelection(getActiveTextElement(), selection);
    syncTextToolbar();
  }

  function getActiveTextElement() {
    const target = state.activeTextTarget;
    if (!view.root || typeof view.root.querySelectorAll !== "function" || !target?.slideId || !target.field) {
      return null;
    }
    return getTextFieldElement(target.slideId, target.field);
  }

  function getFocusedTextElement() {
    const activeElement = documentRef.activeElement;
    if (!view.root || !activeElement || !view.root.contains(activeElement)) {
      return null;
    }
    return activeElement.closest?.("[data-presentation-text-field]") || null;
  }

  function focusActiveTextElement() {
    const target = state.activeTextTarget;
    const shell = [...(view.root?.querySelectorAll("[data-presentation-text-box-shell]") || [])].find(element => element.dataset.presentationTextBoxId === target?.textBoxId);
    (getActiveTextElement() || shell)?.focus?.({ preventScroll: true });
  }

  const marquee = createPresentationMarquee(editor);

  function deleteSelectedObject() {
    return deleteCanvasSelection(editor);
  }

  function syncActiveCanvasSelection() {
    if (!view.root || typeof view.root.querySelectorAll !== "function") return;
    view.root.querySelectorAll("[data-presentation-shape]").forEach((element) => {
      element.classList.toggle("is-selected", !state.presenting &&
        element.dataset.presentationSlideId === state.activeShapeTarget?.slideId &&
        element.dataset.presentationShapeId === state.activeShapeTarget?.shapeId);
    });
    const activeTextElement = getActiveTextElement();
    view.root.querySelectorAll("[data-presentation-active-text='true']").forEach((element) => {
      if (element !== activeTextElement) {
        element.removeAttribute("data-presentation-active-text");
      }
    });
    view.root.querySelectorAll("[data-presentation-text-box-shell]").forEach((textBoxShell) => {
      const isActive =
        !state.presenting &&
        Boolean(state.activeTextTarget?.textBoxId) &&
        textBoxShell.dataset.presentationSlideId === state.activeTextTarget.slideId &&
        textBoxShell.dataset.presentationTextBoxId === state.activeTextTarget.textBoxId;
      textBoxShell.classList.toggle("is-selected", isActive);
    });
    view.root.querySelectorAll(".presentation-info-media-panel").forEach(element => {
      element.classList.toggle("is-selected", !state.presenting && state.activeTextTarget?.field === "info.media" && element.dataset.presentationInfoMediaPanel === state.activeTextTarget.slideId);
    });
    if (!state.presenting && activeTextElement) {
      activeTextElement.setAttribute("data-presentation-active-text", "true");
    }
  }

  function syncHistoryControls() {
    const pending = editor.text.textEditing.hasPendingChanges();
    const undo = view.root?.querySelector?.("[data-presentation-undo]");
    const redo = view.root?.querySelector?.("[data-presentation-redo]");
    if (undo) undo.disabled = !pending && state.undoStack.length === 0;
    if (redo) redo.disabled = pending || state.redoStack.length === 0;
  }

  // Toolbar focus may have removed the native range. Use the remembered
  // start offset to show the same ink as the first letter of the selection.
  function displayedTextColor(element, activeStyle) {
    let source = element;
    if (activeStyle.selected && element?.querySelector("[data-presentation-run]")) {
      const selection = currentTextSelection(element);
      readEditableContent(element, null, (node, start) => {
        if (selection?.start >= start && selection.start < start + node.length) source = node.parentElement;
      });
    }
    const rgb = source && win.getComputedStyle?.(source).color.match(/\d+/g);
    return rgb?.length >= 3 ? "#" + rgb.slice(0, 3).map(n => Number(n).toString(16).padStart(2, "0")).join("") : "#f8fafc";
  }

  function syncTextToolbar() {
    if (!view.root) return;
    if (state.presenting) editor.tools.inlineText.clear();
    else editor.tools.inlineText.sync();
    syncHistoryControls();
    editor.tools.objectTools.sync();
    editor.tools.lineupEditor.sync();
    syncActiveCanvasSelection();
    syncObjectDeleteControl(view.root, editor.model.buildModel(), marquee.current);
    const shell = view.root.querySelector("[data-presentation-mode-shell]");
    const toolbar = view.root.querySelector("[data-presentation-text-toolbar]");
    if (!shell || !toolbar || state.presenting) {
      shell?.classList.remove("is-text-toolbar-open");
      return;
    }
    const activeStyle = getActiveTextStyle();
    shell.classList.add("is-text-toolbar-open");
    toolbar.querySelectorAll("[data-presentation-active-font-size]").forEach((fontSize) => {
      fontSize.value = activeStyle.fontSize || "";
      fontSize.disabled = !state.activeTextTarget;
    });
    toolbar.querySelectorAll("[data-presentation-active-text-color]").forEach((textColor) => {
      const element = getActiveTextElement();
      const displayed = displayedTextColor(element, activeStyle);
      textColor.dataset.savedColor = normalizeHexColor(activeStyle.textColor, "").toLowerCase();
      textColor.value = element?.closest(".presentation-slide[data-theme-tone]") ? displayed : textColor.dataset.savedColor || displayed;
      textColor.disabled = !element;
    });
    const activeShape = getActiveShape();
    toolbar.querySelectorAll("[data-presentation-active-shape-fill]").forEach((shapeFill) => {
      shapeFill.value = normalizeHexColor(activeShape?.fillColor, "#38bdf8");
      shapeFill.disabled = !activeShape;
    });
    toolbar.querySelectorAll("[data-presentation-active-shape-stroke]").forEach((shapeStroke) => {
      shapeStroke.value = normalizeHexColor(activeShape?.strokeColor, "#f8fafc");
      shapeStroke.disabled = !activeShape;
    });
    editor.tools.colorPanel.sync();
    const opacityValue = normalizeOpacity(activeShape?.opacity, 90);
    toolbar.querySelectorAll("[data-presentation-active-shape-opacity]").forEach((shapeOpacity) => {
      shapeOpacity.value = String(opacityValue);
      shapeOpacity.disabled = !activeShape;
    });
    toolbar.querySelectorAll("[data-presentation-active-shape-opacity-value]").forEach((shapeOpacityValue) => {
      shapeOpacityValue.textContent = activeShape ? `${opacityValue}%` : "--";
    });
    editor.tools.stylePanel.sync();
    const isTextBox = Boolean(state.activeTextTarget?.textBoxId);
    toolbar.querySelectorAll("[data-presentation-active-text-box-only]").forEach((control) => {
      control.disabled = !isTextBox;
    });
  }

  function getActiveShape() {
    const target = state.activeShapeTarget;
    if (!target?.slideId || !target.shapeId) {
      return null;
    }
    return editor.decks.getDeckForDate().shapes?.[target.slideId]?.find((shape) => shape.id === target.shapeId) || null;
  }

  function setActiveShapeTargetFromElement(element) {
    const shapeElement = element?.closest?.("[data-presentation-shape]");
    const slideId = String(shapeElement?.dataset.presentationSlideId || "").trim();
    const shapeId = String(shapeElement?.dataset.presentationShapeId || "").trim();
    if (!slideId || !shapeId || state.presenting) {
      return;
    }
    marquee.clear();
    state.activeTextTarget = null;
    state.activeShapeTarget = { shapeId, slideId };
    syncTextToolbar();
  }

  function setActiveTextTargetFromElement(element) {
    const textElement = element?.closest?.("[data-presentation-text-field]");
    const textBoxShell = textElement ? null : element?.closest?.("[data-presentation-text-box-shell]");
    const infoMedia = element?.matches?.(".presentation-info-media-panel") ? element : element?.closest?.(".presentation-info-media-panel.is-image");
    if (infoMedia && !state.presenting && isEditableTarget(documentRef.activeElement)) documentRef.activeElement?.blur?.();
    const textBoxId = String(textBoxShell?.dataset.presentationTextBoxId || "").trim();
    const slideId = String(textElement?.dataset.presentationSlideId || textBoxShell?.dataset.presentationSlideId || infoMedia?.dataset.presentationInfoMediaPanel || "").trim();
    const field = String(textElement?.dataset.presentationTextField || (textBoxId ? getTextBoxField(textBoxId) : infoMedia ? "info.media" : "")).trim();
    if (!slideId || !field || state.presenting) {
      return;
    }
    marquee.clear();
    state.activeShapeTarget = null;
    state.activeTextTarget = {
      field,
      infoId: String(textElement?.dataset.presentationInfoId || "").trim(),
      slideId,
      textBoxId: String(textElement?.dataset.presentationTextBoxId || textBoxId).trim(),
    };
    ensureTextFieldControls(textElement);
    syncTextToolbar();
  }

  function hideTextToolbar() {
    marquee.clear();
    state.activeShapeTarget = null;
    state.activeTextTarget = null;
    state.contextMenu = null;
    view.root?.querySelectorAll(".presentation-control-bar .presentation-tool-popover[open]").forEach((popover) => {
      popover.removeAttribute("open");
    });
    syncTextToolbar();
  }

  return {
    getTextBoxField, ensureTextFieldControls, applyTextFieldLayoutStyle, getActiveTextStyle,
    updateActiveTextStyle, getActiveTextElement, getFocusedTextElement, focusActiveTextElement,
    marquee, deleteSelectedObject, syncHistoryControls, syncTextToolbar, getActiveShape,
    setActiveShapeTargetFromElement, setActiveTextTargetFromElement, hideTextToolbar,
  };
}
