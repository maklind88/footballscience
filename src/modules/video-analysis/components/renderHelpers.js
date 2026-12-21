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

export function renderPlayerTargetOptions(players = [], selected = "") {
  return optionList(players, selected, (player) => player.id, (player) => `${player.name}${player.position ? ` / ${player.position}` : ""}`);
}

export function secondsFromMs(value = 0, fallback = 15) {
  const seconds = Math.round(Number(value || 0) / 1000);
  return Number.isFinite(seconds) ? seconds : fallback;
}

export function itemTitle(item = {}) {
  const clip = item.clip || {};
  return item.customTitle || `${clip.phase || "Clip"} / ${clip.outcome || "Neutral"}`;
}

export function clipCountLabel(count) {
  return `${count} ${count === 1 ? "clip" : "clips"}`;
}

export function percent(value) {
  return Math.max(0, Math.min(100, Number(value || 0) * 100));
}

export function currentPlayheadMs(state = {}) {
  return Math.max(0, Math.round(Number(state.timeline?.playheadMs) || 0));
}
