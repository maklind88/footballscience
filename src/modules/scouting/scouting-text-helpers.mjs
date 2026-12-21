export function normalizeScoutingText(value, maxLength = 160) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function normalizeServiceText(value = "", maxLength = 160, normalizeText = null) {
  return typeof normalizeText === "function" ? normalizeText(value, maxLength) : normalizeScoutingText(value, maxLength);
}

function escapeScoutingHtml(value = "", escapeHtml = null) {
  if (typeof escapeHtml === "function") {
    return escapeHtml(value);
  }
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createScoutingTextHelpers(deps) {
  return {
    normalizeText: (value = "", limit = 160) => normalizeServiceText(value, limit, deps.normalizeText),
    escapeHtml: (value = "") => escapeScoutingHtml(value, deps.escapeHtml),
  };
}
