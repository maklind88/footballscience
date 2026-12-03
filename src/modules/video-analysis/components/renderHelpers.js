import { ariaCodingHotkey, formatCodingHotkey } from "../services/codingHotkeys.js";

export function escapeHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function optionList(options = [], selected = "", getValue = (item) => item, getLabel = (item) => item) {
  return options
    .map((option) => {
      const value = String(getValue(option));
      return `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(getLabel(option))}</option>`;
    })
    .join("");
}

export function codingHotkeyMarkup(hotkey) {
  const shortcut = ariaCodingHotkey(hotkey);
  return {
    attribute: shortcut ? `aria-keyshortcuts="${escapeHtml(shortcut)}"` : "",
    badge: shortcut ? `<span class="video-analysis-code-button__meta"><kbd>${escapeHtml(formatCodingHotkey(hotkey))}</kbd></span>` : "",
  };
}
