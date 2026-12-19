import { normalizeFontSize, normalizeInfoMediaOffset, normalizeInfoMediaSize } from "./presentation-style-values.mjs";
import { shapeTypes, assetByType } from "./presentation-asset-catalog.mjs";
import { resizeLineupBoardBounds } from "./presentation-lineup-board.mjs";
import { resizeImageBounds } from "./presentation-image-bounds.mjs";

const resizeAxes = new Set(["n", "ne", "e", "se", "s", "sw", "w", "nw"]);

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

export function clampTextBoxPosition(x, y, width = 30, height = 12) {
  const safeWidth = Math.min(70, Math.max(14, Number(width) || 30));
  const safeHeight = clampTextBoxHeight(height);
  return {
    x: Number(Math.min(96 - safeWidth, Math.max(2, Number(x) || 2)).toFixed(2)),
    y: Number(Math.min(96 - safeHeight, Math.max(2, Number(y) || 2)).toFixed(2)),
  };
}

export function clampTextBoxWidth(width = 30) {
  return Number(Math.min(70, Math.max(14, Number(width) || 30)).toFixed(2));
}

export function clampTextBoxHeight(height = 12) {
  return Number(Math.min(84, Math.max(5, Number(height) || 12)).toFixed(2));
}

export function clampTextFieldWidth(width = 24) {
  return Number(Math.min(92, Math.max(4, Number(width) || 24)).toFixed(2));
}

export function clampTextFieldHeight(height = 8) {
  return Number(Math.min(88, Math.max(2, Number(height) || 8)).toFixed(2));
}

export function clampShapePosition(x, y, width = 12, height = 12) {
  const safeWidth = Math.min(88, Math.max(1, Number(width) || 12));
  const safeHeight = Math.min(84, Math.max(1, Number(height) || 12));
  return {
    x: Number(Math.min(98 - safeWidth, Math.max(1, Number(x) || 1)).toFixed(2)),
    y: Number(Math.min(96 - safeHeight, Math.max(2, Number(y) || 2)).toFixed(2)),
  };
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
  const minWidth = safeType === "line" ? 6 : 3;
  const minHeight = safeType === "line" ? 1 : 2.5;
  return {
    width: Number(Math.min(88, Math.max(minWidth, Number(width) || fallbackWidth)).toFixed(2)),
    height: Number(Math.min(84, Math.max(minHeight, Number(height) || fallbackHeight)).toFixed(2)),
  };
}

export function getSlidePoint(event, slideRect) {
  return {
    x: Number(Math.min(99, Math.max(1, ((event.clientX - slideRect.left) / slideRect.width) * 100)).toFixed(2)),
    y: Number(Math.min(98, Math.max(2, ((event.clientY - slideRect.top) / slideRect.height) * 100)).toFixed(2)),
  };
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
  const size = normalizeShapeSize(draw.type, Math.abs(point.x - draw.startPoint.x), Math.abs(point.y - draw.startPoint.y));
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

export function getResizedTextBoxBounds(resize, event) {
  if (resize.isLineup) return resizeLineupBoardBounds(resize, event);
  if (resize.isImage) return resizeImageBounds(resize, event);
  const { axis, rawWidth, rawHeight } = resizeDimensions(resize, event);
  const maxWidth = axis.includes("w")
    ? Math.max(14, resize.startX + resize.startWidth - 2)
    : Math.max(14, 96 - resize.startX);
  const maxHeight = axis.includes("n")
    ? Math.max(5, resize.startY + resize.startHeight - 2)
    : Math.max(5, 96 - resize.startY);
  const nextWidth = axis.includes("e") || axis.includes("w")
    ? clampTextBoxWidth(Math.min(maxWidth, rawWidth || resize.startWidth))
    : resize.startWidth;
  const nextHeight = axis.includes("n") || axis.includes("s")
    ? clampTextBoxHeight(Math.min(maxHeight, rawHeight || resize.startHeight))
    : resize.startHeight;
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
  const { axis, rawWidth, rawHeight } = resizeDimensions(resize, event);
  const maxWidth = axis.includes("w")
    ? Math.max(1, resize.startX + resize.startWidth - 1)
    : Math.max(1, 98 - resize.startX);
  const maxHeight = axis.includes("n")
    ? Math.max(1, resize.startY + resize.startHeight - 2)
    : Math.max(1, 96 - resize.startY);
  const size = normalizeShapeSize(
    resize.type,
    Math.min(maxWidth, rawWidth || resize.startWidth),
    Math.min(maxHeight, rawHeight || resize.startHeight)
  );
  const nextX = axis.includes("w") ? resize.startX + resize.startWidth - size.width : resize.startX;
  const nextY = axis.includes("n") ? resize.startY + resize.startHeight - size.height : resize.startY;
  const position = clampShapePosition(nextX, nextY, size.width, size.height);
  return {
    x: position.x,
    y: position.y,
    ...size,
  };
}
