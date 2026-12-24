import { icon } from "./visuals.mjs";
export { calendarYear as includesYear, targetSeasons } from "./domain.mjs";
import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";

export const e = value => escapeHtml(value ?? "");
const frequencies = { weekly: "Weekly", fortnightly: "Every 2 weeks", monthly: "Monthly", "matches-5": "Every 5 matches", custom: "Custom" };
export const frequency = item => item.cadence === "custom" && item.intervalDays
  ? item.intervalDays === 1 ? "Daily" : "Every " + item.intervalDays + " days"
  : frequencies[item.cadence] || "";
export const nextReview = item => item.cadence === "matches-5"
  ? "After match " + item.nextMatch : "Due " + displayDate(item.dueDate);

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const displayDate = value => value ? dateFormat.format(new Date(value.slice(0, 10) + "T00:00:00Z")) : "";
export const seasonLabel = (model, id) => model.seasons.find(s => s.id === id)?.label || "Season unavailable";
export const seasonDates = s => [displayDate(s.startsOn), displayDate(s.endsOn)].join(" – ");
const generalAreas = ["Leadership", "Staff and operations", "Team performance", "Training", "Player development", "Team culture"];
// Document headings belong to the reader, never to the journal.
export const areas = () => generalAreas.map((label, i) => [String(i + 1), label]);
export const areaLabel = area => area && areas().find(([id]) => id === area)?.[1];

export function select(name, label, items, value, blank = "", required = false) {
  const options = items.map(item => Array.isArray(item) ? item : [item, item]);
  if (blank) options.unshift(["", blank]);
  return `<label>${e(label)}<select name="${name}" ${required ? "required" : ""}>
    ${options.map(([id, title]) => `<option value="${e(id)}" ${id === value ? "selected" : ""}>${e(title)}</option>`).join("")}
  </select></label>`;
}

export function button(action, label, ref = "", style = "") {
  return `<button type="button" data-sr-action="${action}" data-ref="${e(ref)}" class="${style}">${action === "add" ? icon("plus") : ""}${e(label)}</button>`;
}

export function reflectionActions() {
  return `<div class="sr-create">
    ${button("add", "Add Reflection")}
    <button type="button" class="sr-primary" data-sr-action="record" aria-haspopup="dialog">${icon("mic")}Record</button>
  </div>`;
}

export function caption(...parts) {
  return `<small>${parts.filter(Boolean).map(e).join(" · ")}</small>`;
}

export function sourceBlocks(parsed, ids) {
  return ids.map(id => parsed?.blocks.find(block => block.id === id)).filter(Boolean);
}

export function originNote(model, follow) {
  return follow?.reflectionId && model.reflections.find(item => item.id === follow.reflectionId);
}

export function dateRange(season, earliest = "") {
  const min = season?.startsOn || "0001-01-01";
  return { min: earliest > min ? earliest : min, max: season?.endsOn || "9999-12-31" };
}
