export function normalizeHexColor(value = "", fallback = "#38bdf8") {
  const color = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

export function normalizeOpacity(value = "", fallback = 90) {
  const numericValue = Number(value);
  const safeFallback = Number.isFinite(Number(fallback)) ? Number(fallback) : 90;
  return Number(Math.min(100, Math.max(0, Number.isFinite(numericValue) ? numericValue : safeFallback)).toFixed(0));
}

export function normalizeFontSize(value = "") {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "normal") return "40";
  if (normalized === "large") return "56";
  if (normalized === "hero") return "72";
  const numericSize = Number.parseInt(normalized, 10);
  if (!Number.isFinite(numericSize)) {
    return "56";
  }
  return String(Math.min(128, Math.max(16, numericSize)));
}

export function normalizeInfoMediaSize(value = "", fallback = 100) {
  const numericValue = String(value ?? "").trim() ? Number(value) : Number.NaN;
  const fallbackValue = String(fallback ?? "").trim() ? Number(fallback) : Number.NaN;
  const safeFallback = Number.isFinite(fallbackValue) ? fallbackValue : 100;
  return Number(Math.min(180, Math.max(30, Number.isFinite(numericValue) ? numericValue : safeFallback)).toFixed(2));
}

export function normalizeInfoMediaOffset(value = "", fallback = 0) {
  const numericValue = Number(value);
  const safeFallback = Number.isFinite(Number(fallback)) ? Number(fallback) : 0;
  return Number(Math.min(40, Math.max(-40, Number.isFinite(numericValue) ? numericValue : safeFallback)).toFixed(2));
}
