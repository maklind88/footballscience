import { getSessionPlannerMedicalBlockRule, isSessionPlannerWarmUpBlock } from "../session-planner/session-planner-medical-block-rules.mjs";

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

function exerciseBlocks(session) {
  return Array.isArray(session?.blocks) ? session.blocks.filter(block => !isSessionPlannerWarmUpBlock(block)) : [];
}

function hasExercise(block) {
  const name = String(block?.title || "").trim().toLowerCase();
  return name && !["new exercise", "empty block", "not set"].includes(name);
}

export function plannedSessionBlocks(session) {
  return exerciseBlocks(session).filter(hasExercise);
}

export function blockMinutes(block) {
  const raw = block?.minutes;
  if (typeof raw !== "number" && typeof raw !== "string") return 0;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function dayBlockRows(day, session) {
  const exercises = new Map();
  // Resolve the slot before dropping placeholders, so a gap never shifts the next exercise.
  exerciseBlocks(session).forEach((block, index) => {
    if (!hasExercise(block)) return;
    const { blockNumber } = getSessionPlannerMedicalBlockRule(block, index + 1);
    exercises.set(blockNumber, block);
  });
  return [1, 2, 3, 4].map(number => {
    const manual = String(day["block" + number] ?? "").trim();
    const exercise = exercises.get(number);
    const name = String(exercise?.title || "").trim();
    const title = manual && manual.toLowerCase() !== "not set" ? manual : name;
    const source = name && title === name ? exercise : null;
    return { number, title, source, minutes: blockMinutes(source) };
  }).filter(row => row.title);
}

export function sessionPlanSummary(session) {
  const blocks = plannedSessionBlocks(session);
  if (!blocks.length) return "";
  const minutes = blocks.every(blockMinutes) ? blocks.reduce((total, block) => total + blockMinutes(block), 0) : 0;
  return `${blocks.length} ${blocks.length === 1 ? "block" : "blocks"}${minutes > 0 ? " · " + minutes + " min" : ""}`;
}

export function renderFold(label, items) {
  const content = items.filter(Boolean);
  if (!content.length) return "";
  return `<details class="periodization-disclosure">
    <summary><h3>${label}</h3></summary>
    <div class="periodization-view-list">${content.join("")}</div>
  </details>`;
}
