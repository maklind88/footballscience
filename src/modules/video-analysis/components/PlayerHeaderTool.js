import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { escapeHtml } from "./renderHelpers.js";

export function playerHeaderTool(state, { icon, label, attributes, title = label, count, className = "" }) {
  const inMenu = state.fsPlayer?.mode === "code";
  const classes = [inMenu ? "fs-player-menu-tool" : "video-analysis-player-header-button", className];
  return `<button type="button" class="${classes.filter(Boolean).join(" ")}" ${attributes}
    ${inMenu ? 'role="menuitem"' : ""} title="${escapeHtml(title)}"
    aria-label="${escapeHtml(count ? `${label} (${count})` : label)}">
    ${playerHeaderIcon(icon)}${inMenu ? escapeHtml(label) : ""}${count ? `<b>${escapeHtml(String(count))}</b>` : ""}</button>`;
}
