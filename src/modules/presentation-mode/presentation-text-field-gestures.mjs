import { normalizeFontSize } from "./presentation-style-values.mjs";
import {
  clampTextFieldHeight, clampTextFieldWidth, getResizeAxis, getResizedTextFieldLayout, normalizeTextFieldOffset,
} from "./presentation-canvas-geometry.mjs";

export function createTextFieldGestures({
  documentRef, state, getDeckForDate, syncTextToolbar,
  applyTextFieldLayoutStyle, updateTextFieldLayout, getActiveTextElement,
}) {
  function beginTextFieldDrag(event, handle) {
    if (event.button && event.button !== 0) {
      return;
    }
    const textElement = handle?.closest?.("[data-presentation-text-field]");
    const slideId = String(handle?.dataset.presentationSlideId || textElement?.dataset.presentationSlideId || "").trim();
    const field = String(handle?.dataset.presentationDragTextField || textElement?.dataset.presentationTextField || "").trim();
    const slideElement = textElement?.closest?.(".presentation-slide");
    const slideRect = slideElement?.getBoundingClientRect?.();
    const style = getDeckForDate().textFieldStyles?.[slideId]?.[field] || {};
    if (!slideId || !field || !textElement || !slideRect?.width || !slideRect?.height || state.presenting) {
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    const startOffsetX = normalizeTextFieldOffset(style.offsetX);
    const startOffsetY = normalizeTextFieldOffset(style.offsetY);
    state.dragTextField = {
      field,
      slideId,
      slideHeight: slideRect.height,
      slideWidth: slideRect.width,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startOffsetX,
      startOffsetY,
      nextOffsetX: startOffsetX,
      nextOffsetY: startOffsetY,
      textElement,
    };
    state.activeShapeTarget = null;
    state.activeTextTarget = { field, infoId: String(textElement.dataset.presentationInfoId || "").trim(), slideId, textBoxId: "" };
    textElement.setAttribute("data-presentation-active-text", "true");
    documentRef.body?.classList?.add("is-presentation-text-field-dragging");
    handle.setPointerCapture?.(event.pointerId);
    syncTextToolbar();
  }

  function createVirtualTextFieldHandle(textElement = null, axis = "", mode = "drag") {
    const field = String(textElement?.dataset.presentationTextField || "").trim();
    const slideId = String(textElement?.dataset.presentationSlideId || "").trim();
    return {
      closest: (selector) => (selector === "[data-presentation-text-field]" ? textElement : textElement?.closest?.(selector)),
      dataset: {
        presentationDragTextField: field,
        presentationResizeAxis: axis,
        presentationResizeTextField: field,
        presentationSlideId: slideId,
      },
      setPointerCapture: () => {},
      type: mode,
    };
  }

  function getTextFieldPointerHandle(event) {
    if (state.presenting || !state.activeTextTarget?.slideId || !state.activeTextTarget.field || state.activeTextTarget.textBoxId) {
      return null;
    }
    const textElement = getActiveTextElement();
    if (!textElement) {
      return null;
    }
    const rect = textElement.getBoundingClientRect?.();
    if (!rect?.width || !rect?.height) {
      return null;
    }
    const hitSize = 14;
    const x = event.clientX;
    const y = event.clientY;
    const inOuterBounds = x >= rect.left - hitSize && x <= rect.right + hitSize && y >= rect.top - hitSize && y <= rect.bottom + hitSize;
    if (!inOuterBounds) {
      return null;
    }
    const nearLeft = Math.abs(x - rect.left) <= hitSize;
    const nearRight = Math.abs(x - rect.right) <= hitSize;
    const nearTop = Math.abs(y - rect.top) <= hitSize;
    const nearBottom = Math.abs(y - rect.bottom) <= hitSize;
    const cornerAxis =
      nearLeft && nearTop
        ? "nw"
        : nearRight && nearTop
          ? "ne"
          : nearRight && nearBottom
            ? "se"
            : nearLeft && nearBottom
              ? "sw"
              : "";
    if (cornerAxis) {
      return createVirtualTextFieldHandle(textElement, cornerAxis, "resize");
    }
    if (nearLeft || nearRight || nearTop || nearBottom) {
      return createVirtualTextFieldHandle(textElement, "", "drag");
    }
    return null;
  }

  function updateTextFieldDrag(event) {
    const drag = state.dragTextField;
    if (!drag) {
      return;
    }
    event.preventDefault?.();
    const offsetX = normalizeTextFieldOffset(drag.startOffsetX + ((event.clientX - drag.startClientX) / drag.slideWidth) * 100);
    const offsetY = normalizeTextFieldOffset(drag.startOffsetY + ((event.clientY - drag.startClientY) / drag.slideHeight) * 100);
    drag.nextOffsetX = offsetX;
    drag.nextOffsetY = offsetY;
    applyTextFieldLayoutStyle(drag.textElement, {
      offsetX,
      offsetY,
    });
  }

  function finishTextFieldDrag(event) {
    const drag = state.dragTextField;
    if (!drag) {
      return;
    }
    event.preventDefault?.();
    documentRef.body?.classList?.remove("is-presentation-text-field-dragging");
    state.dragTextField = null;
    updateTextFieldLayout(drag.slideId, drag.field, {
      offsetX: drag.nextOffsetX,
      offsetY: drag.nextOffsetY,
    });
  }

  function beginTextFieldResize(event, handle) {
    if (event.button && event.button !== 0) {
      return;
    }
    const textElement = handle?.closest?.("[data-presentation-text-field]");
    const slideId = String(handle?.dataset.presentationSlideId || textElement?.dataset.presentationSlideId || "").trim();
    const field = String(handle?.dataset.presentationResizeTextField || textElement?.dataset.presentationTextField || "").trim();
    const axis = getResizeAxis(handle);
    const slideElement = textElement?.closest?.(".presentation-slide");
    const slideRect = slideElement?.getBoundingClientRect?.();
    const elementRect = textElement?.getBoundingClientRect?.();
    const style = getDeckForDate().textFieldStyles?.[slideId]?.[field] || {};
    if (!slideId || !field || !textElement || !slideRect?.width || !slideRect?.height || !elementRect?.width || state.presenting) {
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    const startWidth = clampTextFieldWidth(style.width || (elementRect.width / slideRect.width) * 100);
    const startHeight = clampTextFieldHeight(style.height || (elementRect.height / slideRect.height) * 100);
    const startOffsetX = normalizeTextFieldOffset(style.offsetX);
    const startOffsetY = normalizeTextFieldOffset(style.offsetY);
    const startFontSize = Number(normalizeFontSize(style.fontSize || Number.parseFloat(getComputedStyle(textElement).fontSize) || "36"));
    state.resizeTextField = {
      axis,
      field,
      slideId,
      slideHeight: slideRect.height,
      slideWidth: slideRect.width,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startFontSize,
      startHeight,
      startOffsetX,
      startOffsetY,
      startWidth,
      nextLayout: {
        fontSize: startFontSize,
        height: startHeight,
        offsetX: startOffsetX,
        offsetY: startOffsetY,
        width: startWidth,
      },
      textElement,
    };
    state.activeShapeTarget = null;
    state.activeTextTarget = { field, infoId: String(textElement.dataset.presentationInfoId || "").trim(), slideId, textBoxId: "" };
    documentRef.body?.classList?.add("is-presentation-text-field-resizing");
    handle.setPointerCapture?.(event.pointerId);
    syncTextToolbar();
  }

  function updateTextFieldResize(event) {
    const resize = state.resizeTextField;
    if (!resize) {
      return;
    }
    event.preventDefault?.();
    const layout = getResizedTextFieldLayout(resize, event);
    resize.nextLayout = layout;
    applyTextFieldLayoutStyle(resize.textElement, layout);
  }

  function finishTextFieldResize(event) {
    const resize = state.resizeTextField;
    if (!resize) {
      return;
    }
    event.preventDefault?.();
    documentRef.body?.classList?.remove("is-presentation-text-field-resizing");
    state.resizeTextField = null;
    updateTextFieldLayout(resize.slideId, resize.field, resize.nextLayout);
  }

  return {
    beginTextFieldDrag, beginTextFieldResize, getTextFieldPointerHandle,
    gestures: [
      [updateTextFieldDrag, finishTextFieldDrag],
      [updateTextFieldResize, finishTextFieldResize],
    ],
  };
}
