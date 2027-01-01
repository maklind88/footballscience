import { overview, plannerAction } from "./nutrition-overview.mjs";
import { inboxPlayers, inInbox } from "./nutrition-inbox-model.mjs";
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
const paths = {
  close: "M6 6l12 12M6 18L18 6",
  calendarPlus: "M14 21H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M3 10h18M8 3v4m8-4v4m3 9v6m-3-3h6",
  calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4M8 14h.1M12 14h.1M16 14h.1",
  swap: "M4 8h16l-4-4m4 12H4l4 4",
  reply: "M9 5 3 11l6 6v-4q8 0 12 6-1-10-12-10Z",
  phone: "M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2Zm4 16h2",
  done: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6",
  chat: "M21 12a9 9 0 0 1-13 8l-5 1 1-5a9 9 0 1 1 17-4M8 12h.1M12 12h.1M16 12h.1",
  settings: "M4 7h8m4 0h4M4 17h4m4 0h8M16 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M12 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  upload: "M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6",
  share: "M21 3 10 14m11-11-7 18-4-7-7-4z",
  orders: "M9 4H5v17h14V4h-4M9 2h6v4H9zM8 11h8M8 16h5",
  left: "M20 12H4m7-7-7 7 7 7",
  right: "M4 12h16m-7-7 7 7-7 7",
  down: "m6 9 6 6 6-6",
  reload: "M20 4v6h-6M4 20v-6h6M5 9a8 8 0 0 1 13-3l2 4M4 14l2 4a8 8 0 0 0 13-3",
  Breakfast: "M2 18h20M5 21h14M7 15a5 5 0 0 1 10 0M2 14h2m16 0h2M5 7l2 2m10 0 2-2M12 2v5m-3-3 3-3 3 3",
  Lunch: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  Snack: "M12 8C1 1 1 16 7 21c2 2 3 0 5 0s3 2 5 0c6-5 6-20-5-13ZM12 8Q11 4 8 3m5 3q1-5 6-5-1 5-6 5Z",
  Dinner: "M21 13a9 9 0 0 1-10-10A9.5 9.5 0 1 0 21 13ZM18 3v5m-2.5-2.5h5",
  ordered: "M5 12l4 4L19 6",
  pending: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  eye: "M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  add: "M12 5v14M5 12h14",
};
export const icon = name => `<svg class="n-icon" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor"
  stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.Snack}"/></svg>`;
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
  const match = day.game ? (day.away ? "Away game" : "Match day") : day.md ? "MD−1" : day.extra ? levelTitle(day.extra) : "";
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
      ${button("Learn more" + icon("down"), "learn", "", "ghost", 'aria-expanded="false" aria-controls="fs-why-details"')}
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
  const meals = rows.map(row => `<section class="mobilemeal ${row.own ? "mine" : ""}">
    <time>${clean(row.meal[0])}</time><div><div class="pack">
      <small>${labels[row.k]}</small>${row.own ? tag(lockIcon + " For you") : ""}</div>
    <b>${clean(row.meal[2])}</b><small>${clean(row.meal[1])}</small>${mealInfo(row)}</div></section>`).join("");
  return (meals || '<div class="emptymsg">No menu posted for this day.</div>') + why(data, day);
}

function calendarView(format) {
  return `<div class="segment n-calendar-view" role="group" aria-label="Calendar view">
    ${button("Day", "format", "day", "", pressed(format === "day"))}
    ${button("Week", "format", "week", "", pressed(format === "week"))}
    ${button("Month", "format", "month", "", pressed(format === "month"))}
  </div>`;
}

export function workspaceShell(ctx, body) {
  const { tab, message, view } = ctx;
  const inbox = inInbox(ctx);
  const waiting = (ctx.inboxRows || inboxPlayers(ctx)).filter(group => group.requests || group.questions).length;
  const count = waiting ? tag(waiting, "ni-count") : "";
  const tool = button("Inbox" + count, "inbox", "", "", pressed(inbox) +
    ` aria-label="Inbox" aria-description="${waiting} ${waiting === 1 ? "player needs" : "players need"} action across all weeks"`);
  const nav = Object.entries(sections).slice(0, 2).map(([key, label]) => {
    const short = { calendar: "Meals", plans: "Players" }[key];
    const name = short ? `<span class="full-tab">${label}</span><span class="short-tab">${short}</span>` : label;
    return button(name, "tab", key, "", pressed(key === tab && !inbox) + ` aria-label="${label}"`);
  }).join("");
  const isCalendar = tab === "calendar" && !["inbox", "checks", "teamPreview", "importMenu", "copyMenu", "clubTemplates", "focus", "catering"].includes(view);
  const actions = tab === "calendar" && !view ?
    button(icon("upload") + "Import menu", "importMenu", "", "inline") + plannerAction(ctx)
    : "";
  const tools = actions ? `<div class="pack n-tools">${actions}</div>` : "";
  return `<section id="fs-nutrition-suite" lang="en" aria-label="Nutrition"${isCalendar ? ' class="n-planner"' : ""}>
    <div class="nbar">
      <nav class="ntabs" aria-label="Nutrition sections">${nav}${tool}</nav>
      ${isCalendar ? calendarView(ctx.format) : tools}
      ${button(icon("settings"), "settings", "", "n-refresh n-settings", 'aria-haspopup="dialog" aria-label="Settings" title="Nutrition settings"')}
      ${button(icon("reload"), "reload", "", "n-refresh", 'aria-label="Refresh" title="Refresh Nutrition"')}
    </div>
    ${isCalendar ? tools : ""}
    <div role="status" class="nflash" ${message ? "" : "hidden"}>${clean(message)}</div>
    ${overview(ctx)}
    ${body ? `<div class="${isCalendar ? "plan" : "nx"}">${body}</div>` : ""}
  </section>`;
}
