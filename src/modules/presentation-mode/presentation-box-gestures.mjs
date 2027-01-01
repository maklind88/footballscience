import { normalizeFontSize, normalizeInfoMediaOffset, normalizeInfoMediaSize } from "./presentation-style-values.mjs";
import { imageBounds } from "./presentation-image-bounds.mjs";
import {
  clampTextBoxHeight, clampTextBoxPosition, clampTextBoxWidth, getResizeAxis,
  getResizedInfoMediaLayout, getResizedTextBoxBounds,
} from "./presentation-canvas-geometry.mjs";

export function createBoxGestures({
  documentRef, state, getDeckForDate, syncTextToolbar,
  textEditing, getTextBoxField, updateInfoMediaLayout, updateTextBoxPosition, updateTextBoxBounds,
}) {
  function applyInfoMediaLayoutStyle(panel, layout = {}) {
    if (!panel) {
      return;
    }
    panel.style.setProperty("--presentation-info-media-width", `${normalizeInfoMediaSize(layout.mediaWidth, 100)}%`);
    panel.style.setProperty("--presentation-info-media-height", `${normalizeInfoMediaSize(layout.mediaHeight, 100)}%`);
    const offsetX = normalizeInfoMediaOffset(layout.mediaOffsetX, 0);
    const offsetY = normalizeInfoMediaOffset(layout.mediaOffsetY, 0);
    panel.style.transform = `translate3d(calc(var(--presentation-slide-width, 1px) * ${offsetX / 100}), calc(var(--presentation-slide-height, 1px) * ${offsetY / 100}), 0)`;
  }

  function beginInfoMediaResize(event, handle) {
    if (event.button && event.button !== 0) {
      return;
    }
    const slideId = String(handle?.dataset.presentationResizeInfoMedia || "").trim();
    const axis = getResizeAxis(handle);
    const panel = handle?.closest?.("[data-presentation-info-media-panel]");
    const slideElement = panel?.closest?.(".presentation-slide");
    const slideRect = slideElement?.getBoundingClientRect?.();
    const panelRect = panel?.getBoundingClientRect?.();
    const infoSlide = getDeckForDate().infoSlides.find((slide) => slide.id === slideId && slide.mediaKind === "image");
    if (
      !slideId ||
      !panel ||
      !slideRect?.width ||
      !slideRect?.height ||
      !panelRect?.width ||
      !panelRect?.height ||
      !infoSlide ||
      state.presenting
    ) {
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    const startWidth = normalizeInfoMediaSize(infoSlide.mediaWidth, 100);
    const startHeight = normalizeInfoMediaSize(infoSlide.mediaHeight, 100);
    const startOffsetX = normalizeInfoMediaOffset(infoSlide.mediaOffsetX, 0);
    const startOffsetY = normalizeInfoMediaOffset(infoSlide.mediaOffsetY, 0);
    state.resizeInfoMedia = {
      axis,
      basePanelHeight: panelRect.height / (startHeight / 100),
      basePanelWidth: panelRect.width / (startWidth / 100),
      panel,
      slideHeight: slideRect.height,
      slideId,
      slideWidth: slideRect.width,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startHeight,
      startOffsetX,
      startOffsetY,
      startWidth,
      nextLayout: {
        mediaHeight: startHeight,
        mediaOffsetX: startOffsetX,
        mediaOffsetY: startOffsetY,
        mediaWidth: startWidth,
      },
    };
    state.activeShapeTarget = null;
    state.activeTextTarget = null;
    panel.classList.add("is-resizing");
    documentRef.body?.classList?.add("is-presentation-info-media-resizing");
    handle.setPointerCapture?.(event.pointerId);
  }

  function updateInfoMediaResize(event) {
    const resize = state.resizeInfoMedia;
    if (!resize) {
      return;
    }
    event.preventDefault?.();
    resize.nextLayout = getResizedInfoMediaLayout(resize, event);
    applyInfoMediaLayoutStyle(resize.panel, resize.nextLayout);
  }

  function finishInfoMediaResize(event) {
    const resize = state.resizeInfoMedia;
    if (!resize) {
      return;
    }
    event.preventDefault?.();
    resize.panel.classList.remove("is-resizing");
    documentRef.body?.classList?.remove("is-presentation-info-media-resizing");
    state.resizeInfoMedia = null;
    updateInfoMediaLayout(resize.slideId, resize.nextLayout);
  }

  function beginTextBoxDrag(event, handle) {
    if (event.button && event.button !== 0) {
      return;
    }
    const slideId = String(handle?.dataset.presentationSlideId || "").trim();
    const boxId = String(handle?.dataset.presentationDragTextBox || "").trim();
    const shell = handle?.closest?.("[data-presentation-text-box-shell]");
    const slideElement = shell?.closest?.(".presentation-slide");
    const slideRect = slideElement?.getBoundingClientRect?.();
    const box = getDeckForDate().textBoxes?.[slideId]?.find((item) => item.id === boxId);
    if (!slideId || !boxId || !shell || !slideRect?.width || !slideRect?.height || !box || state.presenting) {
      return;
    }
    event.preventDefault?.();
    textEditing.leave();
    shell.focus?.({ preventScroll: true });
    const position = box.kind === "image" ? imageBounds(box) : clampTextBoxPosition(box.x, box.y, box.width, box.height);
    state.dragTextBox = {
      kind: box.kind,
      boxId,
      shell,
      slideId,
      slideHeight: slideRect.height,
      slideWidth: slideRect.width,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: position.x,
      startY: position.y,
      nextX: position.x,
      nextY: position.y,
      width: box.width,
      height: box.height,
    };
    state.activeTextTarget = { field: getTextBoxField(boxId), infoId: "", slideId, textBoxId: boxId };
    shell.classList.add("is-dragging");
    documentRef.body?.classList?.add("is-presentation-text-box-dragging");
    handle.setPointerCapture?.(event.pointerId);
    syncTextToolbar();
  }

  function updateTextBoxDrag(event) {
    const drag = state.dragTextBox;
    if (!drag) {
      return;
    }
    event.preventDefault?.();
    const positionForDrag = drag.kind === "image" ? (x, y, width, height) => imageBounds({ x, y, width, height }) : clampTextBoxPosition;
    const nextPosition = positionForDrag(
      drag.startX + ((event.clientX - drag.startClientX) / drag.slideWidth) * 100,
      drag.startY + ((event.clientY - drag.startClientY) / drag.slideHeight) * 100,
      drag.width,
      drag.height
    );
    drag.nextX = nextPosition.x;
    drag.nextY = nextPosition.y;
    drag.shell.style.left = `${nextPosition.x}%`;
    drag.shell.style.top = `${nextPosition.y}%`;
  }

  function finishTextBoxDrag(event) {
    const drag = state.dragTextBox;
    if (!drag) {
      return;
    }
    event.preventDefault?.();
    drag.shell.classList.remove("is-dragging");
    documentRef.body?.classList?.remove("is-presentation-text-box-dragging");
    state.dragTextBox = null;
    updateTextBoxPosition(drag.slideId, drag.boxId, drag.nextX, drag.nextY);
  }

  function beginTextBoxResize(event, handle) {
    if (event.button && event.button !== 0) {
      return;
    }
    const slideId = String(handle?.dataset.presentationSlideId || "").trim();
    const boxId = String(handle?.dataset.presentationResizeTextBox || "").trim();
    const axis = getResizeAxis(handle);
    const shell = handle?.closest?.("[data-presentation-text-box-shell]");
    const slideElement = shell?.closest?.(".presentation-slide");
    const slideRect = slideElement?.getBoundingClientRect?.();
    const box = getDeckForDate().textBoxes?.[slideId]?.find((item) => item.id === boxId);
    if (!slideId || !boxId || !shell || !slideRect?.width || !slideRect?.height || !box || state.presenting) {
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    const isImage = box.kind === "image" && Boolean(shell.querySelector("img"));
    const rect = shell.getBoundingClientRect();
    const startWidth = isImage ? rect.width / slideRect.width * 100 : clampTextBoxWidth(box.width);
    const startHeight = isImage ? rect.height / slideRect.height * 100 : clampTextBoxHeight(box.height);
    const startPosition = isImage ? imageBounds({ ...box, width: startWidth, height: startHeight }) : clampTextBoxPosition(box.x, box.y, startWidth, startHeight);
    const startFontSize = Number(normalizeFontSize(getDeckForDate().textFieldStyles?.[slideId]?.[getTextBoxField(boxId)]?.fontSize || box.fontSize || "36"));
    state.resizeTextBox = {
      kind: box.kind,
      isImage,
      isLineup: box.kind === "lineup",
      isPrecisionText: box.kind === "text" && slideElement.classList.contains("is-precision-canvas"),
      boxId,
      shell,
      slideId,
      slideHeight: slideRect.height,
      slideWidth: slideRect.width,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startFontSize,
      startHeight,
      startWidth,
      startX: startPosition.x,
      startY: startPosition.y,
      axis,
      nextBounds: {
        x: startPosition.x,
        y: startPosition.y,
        width: startWidth,
        height: startHeight,
      },
      nextFontSize: startFontSize,
      nextHeight: startHeight,
      nextWidth: startWidth,
    };
    state.activeShapeTarget = null;
    state.activeTextTarget = { field: getTextBoxField(boxId), infoId: "", slideId, textBoxId: boxId };
    shell.classList.add("is-resizing");
    documentRef.body?.classList?.add("is-presentation-text-box-resizing");
    handle.setPointerCapture?.(event.pointerId);
    syncTextToolbar();
  }

  function updateTextBoxResize(event) {
    const resize = state.resizeTextBox;
    if (!resize) {
      return;
    }
    event.preventDefault?.();
    const bounds = getResizedTextBoxBounds(resize, event);
    resize.nextBounds = bounds;
    resize.nextWidth = bounds.width;
    resize.nextHeight = bounds.height;
    resize.nextFontSize = bounds.fontSize;
    resize.shell.style.left = `${bounds.x}%`;
    resize.shell.style.top = `${bounds.y}%`;
    resize.shell.style.width = `${bounds.width}%`;
    resize.shell.style.height = `${bounds.height}%`;
    const textElement = resize.shell.querySelector(".presentation-free-text-box");
    if (textElement) {
      textElement.style.height = "100%";
      textElement.style.fontSize = resize.isPrecisionText
        ? `calc(100cqw * ${bounds.fontSize} / 1280)`
        : `${Number((bounds.fontSize / 16).toFixed(3))}rem`;
    }
  }

  function finishTextBoxResize(event) {
    const resize = state.resizeTextBox;
    if (!resize) {
      return;
    }
    event.preventDefault?.();
    resize.shell.classList.remove("is-resizing");
    documentRef.body?.classList?.remove("is-presentation-text-box-resizing");
    state.resizeTextBox = null;
    updateTextBoxBounds(resize.slideId, resize.boxId, resize.nextBounds, resize.nextFontSize);
  }

  return {
    beginInfoMediaResize, beginTextBoxDrag, beginTextBoxResize,
    gestures: [
      [updateInfoMediaResize, finishInfoMediaResize],
      [updateTextBoxDrag, finishTextBoxDrag],
      [updateTextBoxResize, finishTextBoxResize],
    ],
  };
}
