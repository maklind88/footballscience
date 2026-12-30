import { editDay, orderList, planImpact, shareWeek, withdrawals } from "./nutrition-review.mjs";
import {
  changed, dayDraft, dayOrder, hasMeals, level, levels, mealRows, names, orderNames, publicDay, times,
} from "./nutrition-state.mjs";
import { dateNumber, indexInWeek, monthDays, monthName, shortDate, showDate, weekDays, weekday, weekName } from "./nutrition-dates.mjs";
import { area, button, checkbox, clean, context, form, hint, icon, input, pen, pressed, previewMeals, select, tag, why } from "./nutrition-renderer.mjs";

const sign = state => state < 0 ? "" :
  `<span class="sign status${state}" title="${orderNames[state]}">${icon(["pending", "ordered", "reload"][state])}</span>`;

function weekMeals(day, iso) {
  return names.map((label, i) => {
    const meal = day.m[i];
    const action = (meal ? "Edit " : "Add ") + label.toLowerCase() + " · " + shortDate(iso);
    const alert = meal?.[4] === 2 ? sign(2) : "";
    const content = meal ? `<b>${clean(meal[2])}</b><time>${clean(meal[0])}${alert}</time>` : icon("add");
    const accessible = meal ? action + " · " + meal[2] + " · " + meal[0] : action;
    return button(content, "openSlot", iso + "/" + i, meal ? "service" : "service missing",
      `aria-label="${clean(accessible)}" title="${clean(action)}"`);
  }).join("");
}

function calendarCell(ctx, iso, first) {
  const { data, schedule, format, today, date } = ctx;
  const week = format === "week";
  const day = dayDraft(data, iso, schedule);
  const meal = day.m[1] || day.m[3] || day.m[0] || day.m[2];
  const dish = meal?.[2] || "";
  const order = dayOrder(day);
  const draft = changed(data, iso, schedule);
  const marker = day.game ? (day.away ? "Away game" : "Match day") : day.md ? "MD−1" : "";
  const color = day.c >= 0 ? `<span class="dot color${day.c}" title="${levels[day.c]} day"></span>` : "";
  const live = hasMeals(data.p[iso]);
  const state = draft ? (live ? (meal ? "Unshared changes" : "Still live") : "Draft") : meal ? "Shared" : "";
  const label = [showDate(iso), marker, dish || "No menu", state, orderNames[order]].filter(Boolean).join(", ");
  const pos = first && !week ? ` style="grid-column:${indexInWeek(iso) + 1}"` : "";
  const classes = ["date", !meal && "empty", draft && "pending", !meal && live && "still-live", day.away && "away"].filter(Boolean).join(" ");
  const extra = marker ? `<span class="extra">${marker}</span>` : "";
  const number = `<span class="kin">${color}<b>${week ? `<span>${weekday(iso)}</span> ` : ""}${dateNumber(iso)}</b></span>`;
  const body = week
    ? `<span class="num">${number}${extra}</span>`
    : `<span class="num">${number}${sign(order)}</span><span class="dish">${clean(dish || state)}</span>${extra}`;
  const cell = button(body, "date", iso, classes, `aria-label="${clean(label)}" ${pressed(iso === date)}${pos}${iso === today ? ' aria-current="date"' : ""}`);
  const status = draft ? tag(meal ? (live ? "Changes" : "Draft") : state, "wait") :
    live ? `<span class="sent">${icon("ordered")} Shared</span>` : "—";
  return week ? `<div class="weekline">${cell}${weekMeals(day, iso)}
    ${button(status, "date", iso, "state", `aria-label="Open ${shortDate(iso)} · ${state || "No menu"}"`)}</div>` : cell;
}

function weekColumns() {
  return `<div class="columns" aria-hidden="true"><span>Day</span>
    ${names.map(label => `<span>${icon(label)}${label}</span>`).join("")}<span>Team app</span></div>`;
}

function calendarGrid(ctx) {
  const { format, date, today, data } = ctx;
  const week = format === "week";
  const days = week ? weekDays(date) : monthDays(date);
  const header = week ? weekName(date) : monthName(date);
  const meals = days.flatMap(iso => Object.values(data.d[iso]?.m || {}));
  const ordered = meals.filter(meal => meal[4] === 1).length;
  const pending = meals.filter(meal => meal[4] === 2).length;
  const shared = days.filter(iso => hasMeals(data.p[iso])).length;
  const drafts = week ? shareable(ctx).length : 0;
  const removed = week ? withdrawals(ctx).length : 0;
  const orders = meals.length ? button(icon("orders") + ordered + " of " + meals.length + " ordered", "orders", "", "inline ghost",
    'title="View catering orders for this week"') : button("Import lunches", "paste", "", "ghost");
  const summary = week
    ? `${orders}${pending ? `<span class="status2">${pending} to review</span>` : ""}
       <span class="shared-count">${shared} of 7 days shared</span>
       ${drafts || removed ? button(drafts ? "Share changes" : "Review removals", "weekShare", "", "primary") : ""}`
    : `<span>${sign(1)}Ordered</span><span>${sign(0)}To order</span><span>${sign(2)}Review</span><span class="dotted">Draft</span>`;
  return `<div class="left">
    <div class="headbar between">
      <div class="pack">
        <h3 class="period">${header}</h3>
        <div class="stepper">
          ${button(icon("left"), "period", -1, "arrow", 'aria-label="Previous period"')}
          ${button("Today", "date", today)}
          ${button(icon("right"), "period", 1, "arrow", 'aria-label="Next period"')}
        </div>
      </div>
      <div class="pack">
        <div class="segment" role="group" aria-label="Calendar view">
          ${button("Week", "format", "week", "", pressed(week))}
          ${button("Month", "format", "month", "", pressed(!week))}
        </div>
        <div class="tools">
          ${button("Tools" + icon("down"), "tools", "", "inline", 'aria-expanded="false"')}
          <div class="pop toolpop" hidden>
            ${button("Copy breakfast", "repeat")}${button("Paste catering menu", "paste")}
            ${button("Meal templates", "mealTemplates")}${button("Share week", "weekShare")}
          </div>
        </div>
      </div>
    </div>
    <div class="calendar">
      ${week ? weekColumns() : '<div class="weekdays"><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>'}
      <div class="days ${format}" aria-label="Meal calendar">${days.map((iso, i) => calendarCell(ctx, iso, !i)).join("")}</div>
    </div>
    <div class="pack legend">${summary}</div>
  </div>`;
}

function clubMeal([slot, meal]) {
  const [time, place, title, , order] = meal;
  const help = ["Mark as ordered with caterer", "Mark as still to order", "Check order with caterer"][order];
  const state = button(icon(["pending", "ordered", "reload"][order]) + orderNames[order], "order", slot,
    "order status" + order, `aria-label="${names[slot]} · ${orderNames[order]}" title="${help}" aria-description="${help}"`);
  const label = `<span class="meal-symbol">${icon(names[slot])}</span>
    <span><span class="meta">${names[slot]} <time>${clean(time)}</time></span>
    <b>${clean(title)}</b><small>${clean(place)}</small></span>`;
  return `<div class="menurow">
    ${button(label, "edit", slot, "food", `aria-label="Edit ${names[slot]}" title="Edit ${names[slot].toLowerCase()}"`)}
    ${state}
  </div>`;
}

function calendarDay({ date, day, data, published, edited, alerts, schedule }) {
  const entries = Object.entries(day.m).sort((a, b) => a[1][0].localeCompare(b[1][0]));
  const empty = !entries.length;
  const state = edited ? tag(published ? (empty ? "Still live" : "Unshared changes") : "Draft", "wait")
    : empty ? "" : tag(icon("ordered") + "Shared", "shared");
  const message = edited && published ? hint(empty
    ? "Players still see the previous menu until you unpublish it."
    : "Players still see the previous menu.") : "";
  const impact = edited ? planImpact(data, date, publicDay(data, date, schedule)) : "";
  const actions = `<div class="day-actions">
    ${button(empty ? "Plan day" : pen + " Edit day", "editDay", "", empty ? "primary" : "inline")}
    ${!empty || edited ? button(icon("eye") + "Preview", "teamPreview", "", "inline") : ""}
    ${edited ? button(empty ? "Unpublish day" : "Share day", "share", "", empty ? "danger" : "primary") : ""}
  </div>`;
  const rows = empty ? `<div class="empty-note"><b>No meals planned</b>
    ${hint("Plan the day in one go or add a single meal below.")}</div>` :
    `<div class="menurows">${entries.map(clubMeal).join("")}</div>`;
  return `<div class="daytitle">
      <div class="between"><h3>${showDate(date)}</h3>${state}</div>${context(day)}
      ${message}${impact}${actions}
    </div>
    ${alerts.length ? button("Review player updates (" + alerts.length + ")", "reviewRoster", "", "urgent") : ""}
    ${rows}
    ${entries.length < names.length ? button(icon("add") + "Add meal", "add", "", "add inline") : ""}
    ${!empty ? why(data, day, true) : ""}`;
}

function preview({ date, data, schedule, edited, temp }) {
  const draft = publicDay(data, date, schedule);
  const live = !edited || !!temp.live;
  const day = live ? data.p[date] : draft;
  const meals = mealRows(date, null, day);
  const toggle = edited ? `<div class="segment" role="group" aria-label="Preview version">
    ${button("Players see now", "previewMode", "live", "", pressed(live))}
    ${button("Draft", "previewMode", "draft", "", pressed(!live))}</div>` : tag("Shared", "shared");
  return `<div class="playerzone team-check">
    <div class="preview-nav between">${button(icon("left") + "Back to planner", "close", "", "ghost")}${toggle}</div>
    <div class="phone"><div class="between"><h3>${showDate(date)}</h3></div>
      <small>${live ? "Team menu in the player app" : "Team draft · Only staff can see this"}</small>
      ${context(day)}${previewMeals(meals, data, day)}
    </div><div class="reviewbar">
    ${edited && !live ? planImpact(data, date, draft) + button(draft ? "Share day" : "Unpublish day", "share", "", "primary") : ""}
    </div></div>`;
}

function editMeal({ date, data, day, temp }) {
  const k = temp.slot;
  const old = day.m[k];
  const value = old || [times[k], "", "", ""];
  const options = names.flatMap((title, i) => day.m[i] ? [] : [[i, title]]);
  const fields = (old ? "" : select("Meal", "kind", options, k)) +
    input("Meal title", "title", value[2], 60) + area("What’s served · optional", "details", value[3], 240, 2) +
    `<div class="spread">${input("Time", "time", value[0], 5, "time")}${input("Location", "place", value[1], 54)}</div>` +
    (k === 0 && data.b ? button("Use regular breakfast", "standard", "", "ghost") : "") +
    (k === 0 ? checkbox("Save as regular breakfast", "regular", false) : "") +
    (old?.[4] ? hint("Changing this meal flags the catering order for review.") : "");
  return form(old ? "Edit " + names[k].toLowerCase() : "Add meal", shortDate(date), fields, "Save meal", "saveMeal",
    old ? button("Remove", "remove", k, "danger") : "");
}

function dayNote({ data, temp, date }) {
  const { c, md, game, pairs } = temp;
  const index = level(temp);
  const pair = pairs[index] || data.t[index] || ["", ""];
  const tones = levels.slice(0, 4).map((title, i) => button(title, "tone", i, "daylabel color" + i, pressed(c === i))).join("");
  const content = `<fieldset><legend>Training day</legend><div class="tones">${tones}</div></fieldset>
    ${checkbox("Match tomorrow · MD−1", "md", md)}${checkbox("Match day", "game", game)}
    ${hint(game ? "The match day message takes priority." : md ? "The MD−1 message takes priority. The color stays visible." : "Choose a color to link its education message.")}
    ${area("One sentence · visible to everyone", "one", pair[0], 145, 3)}
    ${area("Learn more · optional", "long", pair[1], 340, 4)}
    ${data.t[index] ? button("Use template wording", "resetNote", "", "ghost") : ""}`;
  return form("Why today?", shortDate(date), content, "Save day", "saveNote");
}

export const shareable = ({ date, data, schedule }) =>
  weekDays(date).filter(iso => hasMeals(data.d[iso]) && changed(data, iso, schedule));

function bulkPanel(ctx) {
  const { date, data, day, view } = ctx;
  const message = '<div class="message" role="status"></div>';
  if (view === "repeat") {
    const choices = [...(data.b ? [[0, "Regular breakfast"]] : []), ...(day.m[0] ? [[1, "Breakfast on " + shortDate(date)]] : [])];
    return form("Copy breakfast", shortDate(date), choices.length ?
      hint("Existing breakfasts stay unchanged.") + select("Source", "source", choices, choices[0][0]) +
      `<div class="spread">${input("From", "from", date, 10, "date")}${input("Through", "to", monthDays(date).at(-1), 10, "date")}</div>` +
      checkbox("Weekdays only", "weekdays", true) + message :
      hint("Add a breakfast to this day or save a regular breakfast first."), choices.length ? "Add to drafts" : "", "copyBreakfast");
  }
  if (view === "paste") {
    return form("Paste catering menu", shortDate(date),
      hint("Paste one lunch per line. Use YYYY-MM-DD and a title separated by a tab or |. Existing lunches stay unchanged.") +
      area("Date | Lunch", "table", "", 3500, 5) +
      `<div class="spread">${input("Lunch time", "time", times[1], 5, "time")}${input("Location", "place", "", 54)}</div>` +
      (data.b ? checkbox("Include regular breakfast", "withB", false) : "") + message, "Add to drafts", "pasteLunch");
  }
  return shareWeek(ctx, shareable(ctx));
}

function panel(ctx) {
  const { view, date, day, temp } = ctx;
  if (view === "editDay") return editDay(ctx);
  if (view === "orders") return orderList(ctx);
  if (view === "meal") return editMeal(ctx);
  if (view === "daynote") return dayNote(ctx);
  if (["repeat", "paste", "weekShare"].includes(view)) return bulkPanel(ctx);
  if (view === "order") {
    const row = day.m[temp.slot];
    return form("Review order", shortDate(date),
      `<div class="message">${clean(row[2])} · ${clean(row[0])} · ${clean(row[1])}</div>` +
      hint("Confirm the revised order with your caterer before marking it ordered."), "Mark ordered", "ordered", button("To order", "pending"));
  }
  if (view === "remove") return form("Remove " + names[temp.slot].toLowerCase() + "?", shortDate(date),
    hint(clean(day.m[temp.slot][2])) + hint("The team menu stays live until you share this change.") +
    (day.m[temp.slot][4] ? checkbox("I’ve checked this order with the caterer", "catering", false) : ""), "Remove meal", "removeYes");
  if (view === "withdraw") return form("Unpublish menu?", shortDate(date),
    hint("The team will no longer see this day’s club meals. Catering orders are unaffected.") + planImpact(ctx.data, date, null), "Unpublish", "withdrawYes");
  return calendarDay(ctx);
}

export function calendarPage(ctx) {
  if (ctx.view === "teamPreview") return preview(ctx);
  return calendarGrid(ctx) + `<aside aria-label="Day plan">${panel(ctx)}</aside>`;
}
