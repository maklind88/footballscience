import { education, labels, levelTitle, sections } from "./nutrition-state.mjs";
import { showDate, weekDays, weekday, dateNumber } from "./nutrition-dates.mjs";

export const clean = value => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export const pressed = state => `aria-pressed="${!!state}"`;
export const tag = (text, extra = "") => `<span class="flag ${extra}">${text}</span>`;
export const hint = text => `<small class="tip">${text}</small>`;
export const notice = (text, cls = "") => `<div class="callout ${cls}">${text}</div>`;
export const button = (text, act, key = "", cls = "", attrs = "") =>
  `<button type="button" class="${cls}" data-act="${act}" data-key="${clean(key)}" ${attrs}>${text}</button>`;
export const input = (label, name, value, max = 64, type = "text") =>
  `<label>${label}<input type="${type}" maxlength="${max}" name="${name}" value="${clean(value)}"></label>`;
export const area = (label, name, value, max = 260, rows = 3) =>
  `<label>${label}<textarea name="${name}" rows="${rows}" maxlength="${max}">${clean(value)}</textarea></label>`;
export const checkbox = (label, name, on) =>
  `<label class="checkline"><input type="checkbox" name="${name}" ${on ? "checked" : ""}>${label}</label>`;
export const select = (label, name, items, value) => `<label>${label}<select name="${name}">${items.map(([id, text]) =>
  `<option value="${clean(id)}" ${id === value ? "selected" : ""}>${clean(text)}</option>`).join("")}</select></label>`;
export const options = items => items.map((value, i) => [i, value]);
export const plate = '<svg viewBox="0 0 32 32" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="16" cy="16" r="8.2"/><circle cx="16" cy="16" r="5" stroke-width="1.25"/><path d="M1.7 5v6.4a2.2 2.2 0 0 0 4.4 0V5M3.9 5v22M29.7 27V5c-2.2 1.4-3.2 5.1-3.2 10.7v1.9h3"/></svg>';
export const lockIcon = '<svg viewBox="0 0 20 20" width="14" height="14" stroke="currentColor" fill="none" stroke-width="1.7" aria-hidden="true"><rect x="3.5" y="8" width="13" height="10" rx="2"/><path d="M6 8V5a4 4 0 0 1 8 0v3M10 12v2.5"/></svg>';
export const pen = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l4 4M4 20l5-1L21 7q2-2 0-4t-4 0L5 15z"/></svg>';

export function form(heading, sub, body, ok = "", action = "", extra = "", back = "close", disabled = false) {
  return `<div class="xform">
    <h3>${heading}</h3><small>${sub}</small>
    <form class="editor" data-submit="${action}" autocomplete="off">${body}
      <div role="alert" class="error"></div>
      <div class="bar">${extra}${button("Cancel", back, "", "cancel")}
        ${ok ? `<button type="submit" class="primary" ${disabled ? "disabled" : ""}>${ok}</button>` : ""}
      </div>
    </form>
  </div>`;
}

export function weekStrip(date) {
  return '<div class="datestrip">' + weekDays(date).map(iso => button(
    `<small>${weekday(iso)}</small><b>${dateNumber(iso)}</b>`, "pickDay", iso, "",
    pressed(date === iso) + ` aria-label="${showDate(iso)}"`
  )).join("") + "</div>";
}

export function context(day) {
  if (!day) return "";
  const color = day.c >= 0 ? `<span class="daylabel color${day.c}">${levelTitle(day.c)}</span>` : "";
  const match = day.game ? (day.away ? "Away game" : "Match day") : day.md ? "MD−1" : "";
  return `<div class="context">${color}${match ? tag(match, "away") : ""}
    ${day.activity ? `<small>${clean(day.activity)}</small>` : ""}</div>`;
}

export function why(data, day, editable = false) {
  if (!day) return "";
  const [one, long] = education(data, day);
  if (!one && !editable) return "";
  return `<section class="why"><div class="between"><b>Why today?</b>
      ${editable ? button(pen + " Edit", "daynote", "", "ghost") : ""}</div>
    <div class="one">${clean(one || "Add a short message for the team.")}</div>
    ${long ? `<div class="learn">
      ${button("Learn more ⌄", "learn", "", "ghost", 'aria-expanded="false" aria-controls="fs-why-details"')}
      <div id="fs-why-details" class="long" hidden>${clean(long)}</div></div>` : ""}
  </section>`;
}

export function mealInfo({ meal, own }) {
  return `<div class="extras">
    ${own && meal[4] ? `<span>${clean(meal[4])}</span>` : ""}
    ${own && meal[5] ? `<span>Alternative · ${clean(meal[5])}</span>` : ""}
    ${meal[3] ? `<span>${clean(meal[3])}</span>` : ""}
  </div>`;
}

export function previewMeals(rows, data, day) {
  const main = (day?.away && rows.find(x => x.k === 3)) || rows.find(x => x.k === 1) || rows[0];
  const quick = main ? `<div class="quickmeal"><small>${labels[main.k]} · ${clean(main.meal[0])}${main.own ? " · For you" : ""}</small>
    <b>${clean(main.meal[2])}</b></div>` : "";
  const meals = rows.map(row => `<section class="mobilemeal ${row.own ? "mine" : ""} ${main === row ? "keymeal" : ""}">
    <time>${clean(row.meal[0])}</time><div><div class="pack">
      <small>${labels[row.k]}</small>${row.own ? tag(lockIcon + " For you") : ""}</div>
    <b>${clean(row.meal[2])}</b><small>${clean(row.meal[1])}</small>${mealInfo(row)}</div></section>`).join("");
  const lesson = why(data, day);
  return (lesson ? `<div class="lessoncard">${quick}${lesson}</div>` : "") +
    (meals || '<div class="emptymsg">No menu posted for this day.</div>');
}

export function workspaceShell(ctx, body) {
  const { alerts, tab, message, view } = ctx;
  const nav = Object.entries(sections).map(([key, label]) => button(
    label + (key === "plans" && alerts.length ? tag(alerts.length, "wait") : ""), "tab", key, "", pressed(key === tab)
  )).join("");
  const isCalendar = tab === "calendar" && view !== "teamPreview";
  return `<section id="fs-nutrition-suite" lang="en" aria-label="Nutrition">
    <header class="between"><div class="brand"><span class="plate">${plate}</span><h2>Nutrition</h2></div>
      ${button("Refresh", "reload", "", "ghost")}</header>
    <nav class="ntabs" aria-label="Nutrition sections">${nav}</nav>
    <div role="status" class="nflash" ${message ? "" : "hidden"}>${clean(message)}</div>
    <div class="${isCalendar ? "plan" : "nx"}">${body}</div>
  </section>`;
}
