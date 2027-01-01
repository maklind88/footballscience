import { normalizeFontSize, normalizeInfoMediaOffset, normalizeInfoMediaSize } from "./presentation-style-values.mjs";
import { shapeTypes, assetByType } from "./presentation-asset-catalog.mjs";
import { resizeLineupBoardBounds } from "./presentation-lineup-board.mjs";
import { resizeImageBounds } from "./presentation-image-bounds.mjs";

const resizeAxes = new Set(["n", "ne", "e", "se", "s", "sw", "w", "nw"]);
const minRuleSize = 0.07;

export function normalizeTextFieldOffset(value = "", fallback = 0) {
  const numericValue = Number(value);
  const safeFallback = Number.isFinite(Number(fallback)) ? Number(fallback) : 0;
  return Number(Math.min(96, Math.max(-96, Number.isFinite(numericValue) ? numericValue : safeFallback)).toFixed(2));
}

export function normalizeTextFieldWidth(value = "") {
  if (value === "" || value === null || value === undefined) {
    return "";
  }
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Number(Math.min(92, Math.max(4, numericValue)).toFixed(2)) : "";
}

export function normalizeTextFieldHeight(value = "") {
  if (value === "" || value === null || value === undefined) {
    return "";
  }
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Number(Math.min(88, Math.max(2, numericValue)).toFixed(2)) : "";
}

// Free objects may touch all four edges. Preserve the original precision when
// loading a saved deck, and round only new pointer positions.
export function canvasPosition(x, y, width, height, fallbackX = 0, fallbackY = 0) {
  const bounded = (value, length, fallback) => {
    const number = String(value ?? "").trim() ? Number(value) : NaN;
    return Math.max(0, Math.min(100 - length, Number.isFinite(number) ? number : fallback));
  };
  return {
    x: bounded(x, width, fallbackX),
    y: bounded(y, height, fallbackY),
  };
}

function pointerPosition(x, y, width, height) {
  const point = canvasPosition(x, y, width, height);
  return { x: Number(point.x.toFixed(2)), y: Number(point.y.toFixed(2)) };
}

export function clampTextBoxPosition(x, y, width = 30, height = 12) {
  return pointerPosition(x, y, clampTextBoxWidth(width), clampTextBoxHeight(height));
}

export function textBoxSize(kind, width, height) {
  const freeText = kind === "text";
  return {
    width: Math.min(freeText ? 100 : 70, Math.max(freeText ? 2 : 14, width)),
    height: Math.min(freeText ? 100 : 84, Math.max(freeText ? 2 : 5, height)),
  };
}

export function clampTextBoxWidth(width = 30) {
  return Number(Math.min(100, Math.max(2, Number(width) || 30)).toFixed(2));
}

export function clampTextBoxHeight(height = 12) {
  return Number(Math.min(100, Math.max(2, Number(height) || 12)).toFixed(2));
}

export function clampTextFieldWidth(width = 24) {
  return Number(Math.min(92, Math.max(4, Number(width) || 24)).toFixed(2));
}

export function clampTextFieldHeight(height = 8) {
  return Number(Math.min(88, Math.max(2, Number(height) || 8)).toFixed(2));
}

export function clampShapePosition(x, y, width = 12, height = 12) {
  return pointerPosition(x, y, Math.max(minRuleSize, Number(width) || 12), Math.max(minRuleSize, Number(height) || 12));
}

export function getResizeAxis(element = null, fallback = "se") {
  const axis = String(element?.dataset?.presentationResizeAxis || fallback || "se").trim().toLowerCase();
  return resizeAxes.has(axis) ? axis : "se";
}

export function normalizeShapeType(type = "rect") {
  return shapeTypes.has(String(type || "").trim()) ? String(type).trim() : "rect";
}

export function getShapeDefaults(type = "rect") {
  if (assetByType.get(type)?.icon) return { width: 10, height: 17.78 };
  if (type === "line") return { width: 30, height: 1.4 };
  if (type === "arrow") return { width: 26, height: 10 };
  if (type === "triangle") return { width: 14, height: 13 };
  return { width: 14, height: 14 };
}

export function normalizeShapeSize(type = "rect", width = 12, height = 12) {
  const safeType = normalizeShapeType(type);
  const fallbackWidth = safeType === "line" ? 24 : safeType === "arrow" ? 22 : 14;
  const fallbackHeight = safeType === "line" ? 1.4 : safeType === "arrow" ? 8 : 14;
  const rectangle = safeType === "rect";
  const minWidth = rectangle ? minRuleSize : safeType === "line" ? 6 : 3;
  const minHeight = rectangle ? minRuleSize : safeType === "line" ? 1 : 2.5;
  return {
    width: Number(Math.min(rectangle ? 100 : 88, Math.max(minWidth, Number(width) || fallbackWidth)).toFixed(2)),
    height: Number(Math.min(rectangle ? 100 : 84, Math.max(minHeight, Number(height) || fallbackHeight)).toFixed(2)),
  };
}

export function getSlidePoint(event, slideRect) {
  return pointerPosition(((event.clientX - slideRect.left) / slideRect.width) * 100,
    ((event.clientY - slideRect.top) / slideRect.height) * 100, 0, 0);
}

export function getDrawnShapeBounds(draw, event) {
  const point = getSlidePoint(event, draw.slideRect);
  const moved = Math.abs(event.clientX - draw.startClientX) > 5 || Math.abs(event.clientY - draw.startClientY) > 5;
  const defaults = getShapeDefaults(draw.type);
  if (!moved) {
    const size = normalizeShapeSize(draw.type, defaults.width, defaults.height);
    return {
      ...clampShapePosition(draw.startPoint.x - size.width / 2, draw.startPoint.y - size.height / 2, size.width, size.height),
      ...size,
    };
  }
  if (draw.type === "line") {
    const size = normalizeShapeSize(draw.type, Math.abs(point.x - draw.startPoint.x), defaults.height);
    const x = point.x < draw.startPoint.x ? draw.startPoint.x - size.width : draw.startPoint.x;
    return {
      ...clampShapePosition(x, draw.startPoint.y - size.height / 2, size.width, size.height),
      ...size,
    };
  }
  const minimum = draw.type === "rect" ? minRuleSize : 0;
  const size = normalizeShapeSize(draw.type, Math.max(minimum, Math.abs(point.x - draw.startPoint.x)),
    Math.max(minimum, Math.abs(point.y - draw.startPoint.y)));
  const x = point.x < draw.startPoint.x ? draw.startPoint.x - size.width : draw.startPoint.x;
  const y = point.y < draw.startPoint.y ? draw.startPoint.y - size.height : draw.startPoint.y;
  return {
    ...clampShapePosition(x, y, size.width, size.height),
    ...size,
  };
}

function resizeDimensions(resize, event) {
  const axis = resize.axis || "se";
  const deltaWidth = ((event.clientX - resize.startClientX) / resize.slideWidth) * 100;
  const deltaHeight = ((event.clientY - resize.startClientY) / resize.slideHeight) * 100;
  const rawWidth = resize.startWidth + (axis.includes("e") ? deltaWidth : axis.includes("w") ? -deltaWidth : 0);
  const rawHeight = resize.startHeight + (axis.includes("s") ? deltaHeight : axis.includes("n") ? -deltaHeight : 0);
  return { axis, deltaWidth, deltaHeight, rawWidth, rawHeight };
}

function textScale(resize, width, height, maximum) {
  const axis = resize.axis || "se";
  const scales = [
    axis.includes("e") || axis.includes("w") ? width / Math.max(1, resize.startWidth) : null,
    axis.includes("n") || axis.includes("s") ? height / Math.max(1, resize.startHeight) : null,
  ].filter(Number.isFinite);
  const scale = scales.length > 1 ? Math.min(...scales) : scales[0] || 1;
  return Math.max(0.35, Math.min(maximum, scale));
}

export function getResizedTextFieldLayout(resize, event) {
  const { axis, deltaWidth, deltaHeight, rawWidth, rawHeight } = resizeDimensions(resize, event);
  const width = axis.includes("e") || axis.includes("w") ? clampTextFieldWidth(rawWidth || resize.startWidth) : resize.startWidth;
  const height = axis.includes("n") || axis.includes("s") ? clampTextFieldHeight(rawHeight || resize.startHeight) : resize.startHeight;
  const scale = textScale(resize, width, height, 2.6);
  const isExpanding =
    (axis.includes("e") && deltaWidth > 0) ||
    (axis.includes("w") && deltaWidth < 0) ||
    (axis.includes("s") && deltaHeight > 0) ||
    (axis.includes("n") && deltaHeight < 0);
  const fontScale = isExpanding ? Math.max(1, scale) : scale;
  const fontSize = Number(normalizeFontSize(Math.round(resize.startFontSize * fontScale)));
  const widthChange = width - resize.startWidth;
  const heightChange = height - resize.startHeight;
  return {
    fontSize,
    height,
    offsetX: normalizeTextFieldOffset(resize.startOffsetX + (axis.includes("w") ? -widthChange : 0)),
    offsetY: normalizeTextFieldOffset(resize.startOffsetY + (axis.includes("n") ? -heightChange : 0)),
    width,
  };
}

export function getResizedInfoMediaLayout(resize, event) {
  const axis = resize.axis || "se";
  const deltaX = event.clientX - resize.startClientX;
  const deltaY = event.clientY - resize.startClientY;
  const widthDelta = (deltaX / resize.basePanelWidth) * 100;
  const heightDelta = (deltaY / resize.basePanelHeight) * 100;
  const mediaWidth =
    axis.includes("e") || axis.includes("w")
      ? normalizeInfoMediaSize(resize.startWidth + (axis.includes("e") ? widthDelta : -widthDelta), resize.startWidth)
      : resize.startWidth;
  const mediaHeight =
    axis.includes("n") || axis.includes("s")
      ? normalizeInfoMediaSize(resize.startHeight + (axis.includes("s") ? heightDelta : -heightDelta), resize.startHeight)
      : resize.startHeight;
  const widthChangePx = resize.basePanelWidth * ((mediaWidth - resize.startWidth) / 100);
  const heightChangePx = resize.basePanelHeight * ((mediaHeight - resize.startHeight) / 100);
  const mediaOffsetX = normalizeInfoMediaOffset(
    resize.startOffsetX +
      (axis.includes("e") ? widthChangePx / 2 : axis.includes("w") ? -widthChangePx / 2 : 0) /
        resize.slideWidth *
        100,
    resize.startOffsetX
  );
  const mediaOffsetY = normalizeInfoMediaOffset(
    resize.startOffsetY +
      (axis.includes("s") ? heightChangePx / 2 : axis.includes("n") ? -heightChangePx / 2 : 0) /
        resize.slideHeight *
        100,
    resize.startOffsetY
  );
  return { mediaHeight, mediaOffsetX, mediaOffsetY, mediaWidth };
}

function canvasResize(resize, event, minimum) {
  const { axis, rawWidth, rawHeight } = resizeDimensions(resize, event);
  const maxWidth = axis.includes("w") ? resize.startX + resize.startWidth : 100 - resize.startX;
  const maxHeight = axis.includes("n") ? resize.startY + resize.startHeight : 100 - resize.startY;
  return {
    axis,
    width: Math.max(minimum, Math.min(maxWidth, rawWidth)),
    height: Math.max(minimum, Math.min(maxHeight, rawHeight)),
  };
}

export function getResizedTextBoxBounds(resize, event) {
  if (resize.isLineup) return resizeLineupBoardBounds(resize, event);
  if (resize.isImage) return resizeImageBounds(resize, event);
  const { axis, width, height } = canvasResize(resize, event, 2);
  const size = textBoxSize(resize.kind || "text", width, height);
  const nextWidth = clampTextBoxWidth(size.width);
  const nextHeight = clampTextBoxHeight(size.height);
  const scale = textScale(resize, nextWidth, nextHeight, 2.8);
  const nextFontSize = Number(normalizeFontSize(Math.round(resize.startFontSize * scale)));
  const widthChange = nextWidth - resize.startWidth;
  const heightChange = nextHeight - resize.startHeight;
  const nextX = axis.includes("w") ? resize.startX - widthChange : resize.startX;
  const nextY = axis.includes("n") ? resize.startY - heightChange : resize.startY;
  const position = clampTextBoxPosition(nextX, nextY, nextWidth, nextHeight);
  return {
    x: position.x,
    y: position.y,
    width: nextWidth,
    height: nextHeight,
    fontSize: nextFontSize,
  };
}

export function getResizedShapeBounds(resize, event) {
  const { axis, width, height } = canvasResize(resize, event, minRuleSize);
  const size = normalizeShapeSize(resize.type, width, height);
  const nextX = axis.includes("w") ? resize.startX + resize.startWidth - size.width : resize.startX;
  const nextY = axis.includes("n") ? resize.startY + resize.startHeight - size.height : resize.startY;
  const position = clampShapePosition(nextX, nextY, size.width, size.height);
  return {
    x: position.x,
    y: position.y,
    ...size,
  };
}
