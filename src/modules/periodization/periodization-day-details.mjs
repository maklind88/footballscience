import { isSessionPlannerWarmUpBlock } from "../session-planner/session-planner-medical-block-rules.mjs";

export function renderDayNavigation(date, shift, format, escape) {
  return [-1, 1].map(offset => {
    const direction = offset < 0 ? "Previous" : "Next";
    const target = shift(date, offset);
    if (target.getFullYear() < 1000 || target.getFullYear() > 9999) return "";
    return `<button type="button" class="periodization-overlay-icon-action" data-direction="${direction}"
      data-periodization-adjacent="${escape(format(target))}" aria-label="${direction} day" title="${direction} day">
      <span aria-hidden="true">${offset < 0 ? "&#8249;" : "&#8250;"}</span></button>`;
  }).join("");
}

export function renderFeedback() {
  return `<div class="periodization-day-feedback">
    <div data-periodization-cleared hidden>Day cleared <button type="button" data-periodization-undo>Undo</button></div>
    <div data-periodization-save-status role="status"></div>
  </div>`;
}

export function plannedSessionBlocks(session) {
  return Array.isArray(session?.blocks) ? session.blocks.filter(block => {
    const name = String(block?.title || "").trim().toLowerCase();
    return name && !["new exercise", "empty block", "not set"].includes(name)
      && !isSessionPlannerWarmUpBlock(block);
  }) : [];
}

export function sessionPlanSummary(session) {
  const blocks = plannedSessionBlocks(session);
  if (!blocks.length) return "";
  const minutes = blocks.reduce((total, block) => total + Math.max(0, Number(block.minutes) || 0), 0);
  return `${blocks.length} ${blocks.length === 1 ? "block" : "blocks"}${minutes > 0 ? " · " + minutes + " min" : ""}`;
}

export function renderFold(label, items, summary = "") {
  const content = items.filter(Boolean);
  if (!content.length) return "";
  return `<details class="periodization-disclosure">
    <summary><h3>${label}</h3><small>${summary || content.length}</small></summary>
    <div class="periodization-view-list">${content.join("")}</div>
  </details>`;
}
