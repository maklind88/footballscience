// Exercise notes use line breaks to separate practice instructions. Match the API's normalizeNote.
export function normalizeExerciseNote(value, limit = 1200) {
  return String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, limit);
}

export function normalizeText(value = "", maxLength = 240) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

const maxIdpProfileImageUrlLength = 900000;

export function normalizeImageUrl(value = "") {
  return String(value ?? "").trim().replace(/\s+/g, "").slice(0, maxIdpProfileImageUrlLength);
}

export function normalizeDate(value = "") {
  const text = normalizeText(value, 24);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

export function normalizeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : fallback;
}

export function normalizeOptionalNumber(value) {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : "";
}

export function normalizeDecimal(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(100, Math.max(0, Math.round(number * 10) / 10)) : fallback;
}

export function normalizeLabelList(values = []) {
  return Array.isArray(values)
    ? values.map((entry) => ({
      type: normalizeText(entry.type || entry.label_type || "mini_game_principle", 80),
      value: normalizeText(entry.value || entry.label_value, 160),
      label: normalizeText(entry.label || entry.label_text || entry.value || entry.label_value, 180),
    })).filter((entry) => entry.value || entry.label)
    : [];
}

export function pickOption(value, options, fallback) {
  const text = normalizeText(value, 80);
  return options.includes(text) ? text : fallback;
}
