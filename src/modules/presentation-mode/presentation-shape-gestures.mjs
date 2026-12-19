import { hasVectorShape, renderAssetSvg } from "./presentation-asset-catalog.mjs";
import {
  clampShapePosition, getDrawnShapeBounds, getResizeAxis, getResizedShapeBounds, getSlidePoint,
  normalizeShapeSize, normalizeShapeType,
} from "./presentation-canvas-geometry.mjs";

export function createShapeGestures({
  documentRef, state, getDeckForDate, syncTextToolbar,
  textEditing, buildModel, render, addShape, updateShapePosition, updateShapeBounds,
}) {
  function applyShapeBounds(element, bounds = {}) {
    if (!element) return;
    element.style.left = `${bounds.x}%`;
    element.style.top = `${bounds.y}%`;
    element.style.width = `${bounds.width}%`;
    element.style.height = `${bounds.height}%`;
  }

  function beginShapeDraw(event, slideElement) {
    const safeType = normalizeShapeType(state.shapeDrawTool);
    const currentSlide = buildModel().slides[state.slideIndex];
    const slideRect = slideElement?.getBoundingClientRect?.();
    if (!currentSlide?.id || !slideRect?.width || !slideRect?.height || state.presenting) {
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    const previewElement = documentRef.createElement("div");
    previewElement.className = `presentation-slide-shape is-${safeType}${hasVectorShape(safeType) ? " is-vector" : ""} is-drawing-preview`;
    if (hasVectorShape(safeType)) previewElement.innerHTML = renderAssetSvg(safeType);
    previewElement.setAttribute("aria-hidden", "true");
    previewElement.style.setProperty("--presentation-shape-fill", "#38bdf8");
    previewElement.style.setProperty("--presentation-shape-stroke", "#f8fafc");
    slideElement.appendChild(previewElement);
    state.drawShape = {
      previewElement,
      slideId: currentSlide.id,
      slideRect,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPoint: getSlidePoint(event, slideRect),
      type: safeType,
      nextBounds: null,
    };
    documentRef.body?.classList?.add("is-presentation-shape-drawing");
    slideElement.setPointerCapture?.(event.pointerId);
    updateShapeDraw(event);
  }

  function updateShapeDraw(event) {
    const draw = state.drawShape;
    if (!draw) {
      return;
    }
    event.preventDefault?.();
    const bounds = getDrawnShapeBounds(draw, event);
    draw.nextBounds = bounds;
    applyShapeBounds(draw.previewElement, bounds);
  }

  function finishShapeDraw(event) {
    const draw = state.drawShape;
    if (!draw) {
      return;
    }
    event.preventDefault?.();
    const shouldCancel = event.type === "pointercancel";
    const bounds = draw.nextBounds || getDrawnShapeBounds(draw, event);
    draw.previewElement?.remove?.();
    state.drawShape = null;
    state.shapeDrawTool = null;
    documentRef.body?.classList?.remove("is-presentation-shape-drawing");
    if (!shouldCancel) {
      addShape(draw.type, bounds);
    } else {
      render();
    }
  }

  function beginShapeDrag(event, shapeElement) {
    if (event.button && event.button !== 0) {
      return;
    }
    const slideId = String(shapeElement?.dataset.presentationSlideId || "").trim();
    const shapeId = String(shapeElement?.dataset.presentationShapeId || "").trim();
    const slideElement = shapeElement?.closest?.(".presentation-slide");
    const slideRect = slideElement?.getBoundingClientRect?.();
    const shape = getDeckForDate().shapes?.[slideId]?.find((item) => item.id === shapeId);
    if (!slideId || !shapeId || !slideRect?.width || !slideRect?.height || !shape || state.presenting) {
      return;
    }
    event.preventDefault?.();
    textEditing.leave();
    documentRef.activeElement?.blur?.();
    const position = clampShapePosition(shape.x, shape.y, shape.width, shape.height);
    state.dragShape = {
      shapeElement,
      shapeId,
      slideId,
      slideHeight: slideRect.height,
      slideWidth: slideRect.width,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: position.x,
      startY: position.y,
      nextX: position.x,
      nextY: position.y,
      width: shape.width,
      height: shape.height,
    };
    state.activeTextTarget = null;
    state.activeShapeTarget = { shapeId, slideId };
    shapeElement.classList.add("is-dragging");
    documentRef.body?.classList?.add("is-presentation-shape-dragging");
    shapeElement.setPointerCapture?.(event.pointerId);
    syncTextToolbar();
  }

  function updateShapeDrag(event) {
    const drag = state.dragShape;
    if (!drag) {
      return;
    }
    event.preventDefault?.();
    const nextPosition = clampShapePosition(
      drag.startX + ((event.clientX - drag.startClientX) / drag.slideWidth) * 100,
      drag.startY + ((event.clientY - drag.startClientY) / drag.slideHeight) * 100,
      drag.width,
      drag.height
    );
    drag.nextX = nextPosition.x;
    drag.nextY = nextPosition.y;
    drag.shapeElement.style.left = `${nextPosition.x}%`;
    drag.shapeElement.style.top = `${nextPosition.y}%`;
  }

  function finishShapeDrag(event) {
    const drag = state.dragShape;
    if (!drag) {
      return;
    }
    event.preventDefault?.();
    drag.shapeElement.classList.remove("is-dragging");
    documentRef.body?.classList?.remove("is-presentation-shape-dragging");
    state.dragShape = null;
    updateShapePosition(drag.slideId, drag.shapeId, drag.nextX, drag.nextY);
  }

  function beginShapeResize(event, handle) {
    if (event.button && event.button !== 0) {
      return;
    }
    const slideId = String(handle?.dataset.presentationSlideId || "").trim();
    const shapeId = String(handle?.dataset.presentationResizeShape || "").trim();
    const axis = getResizeAxis(handle);
    const shapeElement = handle?.closest?.("[data-presentation-shape]");
    const slideElement = shapeElement?.closest?.(".presentation-slide");
    const slideRect = slideElement?.getBoundingClientRect?.();
    const shape = getDeckForDate().shapes?.[slideId]?.find((item) => item.id === shapeId);
    if (!slideId || !shapeId || !shapeElement || !slideRect?.width || !slideRect?.height || !shape || state.presenting) {
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    const size = normalizeShapeSize(shape.type, shape.width, shape.height);
    const position = clampShapePosition(shape.x, shape.y, size.width, size.height);
    state.resizeShape = {
      shapeElement,
      shapeId,
      slideId,
      slideHeight: slideRect.height,
      slideWidth: slideRect.width,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startHeight: size.height,
      startWidth: size.width,
      startX: position.x,
      startY: position.y,
      axis,
      type: shape.type,
      nextBounds: {
        ...position,
        ...size,
      },
    };
    state.activeTextTarget = null;
    state.activeShapeTarget = { shapeId, slideId };
    shapeElement.classList.add("is-resizing");
    documentRef.body?.classList?.add("is-presentation-shape-resizing");
    handle.setPointerCapture?.(event.pointerId);
    syncTextToolbar();
  }

  function updateShapeResize(event) {
    const resize = state.resizeShape;
    if (!resize) {
      return;
    }
    event.preventDefault?.();
    const bounds = getResizedShapeBounds(resize, event);
    resize.nextBounds = bounds;
    applyShapeBounds(resize.shapeElement, bounds);
  }

  function finishShapeResize(event) {
    const resize = state.resizeShape;
    if (!resize) {
      return;
    }
    event.preventDefault?.();
    resize.shapeElement.classList.remove("is-resizing");
    documentRef.body?.classList?.remove("is-presentation-shape-resizing");
    state.resizeShape = null;
    updateShapeBounds(resize.slideId, resize.shapeId, resize.nextBounds);
  }

  return {
    beginShapeDraw, beginShapeDrag, beginShapeResize,
    cancelShapeDraw: () => finishShapeDraw({ type: "pointercancel" }),
    gestures: [
      [updateShapeDraw, finishShapeDraw],
      [updateShapeDrag, finishShapeDrag],
      [updateShapeResize, finishShapeResize],
    ],
  };
}
