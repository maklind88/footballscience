import { calendarYear as includesYear } from "./domain.mjs";
export { includesYear };
import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";

export const e = value => escapeHtml(value ?? "");
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const displayDate = value => value ? dateFormat.format(new Date(value.slice(0, 10) + "T00:00:00Z")) : "";
export const seasonLabel = (model, id) => model.seasons.find(s => s.id === id)?.label || "Season unavailable";
export const seasonDates = s => [displayDate(s.startsOn), displayDate(s.endsOn)].join(" – ");
export const areas = parsed => Array.from({ length: 6 }, (_, i) => [String(i + 1), parsed?.areas[i] || "Area " + (i + 1)]);
export const areaLabel = (parsed, area) => area && areas(parsed).find(([id]) => id === area)?.[1];

export function select(name, label, items, value, blank = "", required = false) {
  const options = items.map(item => Array.isArray(item) ? item : [item, item]);
  if (blank) options.unshift(["", blank]);
  return `<label>${e(label)}<select name="${name}" ${required ? "required" : ""}>
    ${options.map(([id, title]) => `<option value="${e(id)}" ${id === value ? "selected" : ""}>${e(title)}</option>`).join("")}
  </select></label>`;
}

export function button(action, label, ref = "", style = "") {
  return `<button type="button" data-sr-action="${action}" data-ref="${e(ref)}" class="${style}">${e(label)}</button>`;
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

export function targetSeasons(model, note) {
  const source = note && model.seasons.find(s => s.id === note.seasonId);
  return model.seasons.filter(s => note ? source && s.startsOn >= source.startsOn &&
    !model.followUps.some(f => f.reflectionId === note.id && f.seasonId === s.id) : includesYear(s, "2027"));
}
