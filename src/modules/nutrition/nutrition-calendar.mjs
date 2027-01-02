import { descriptionReview, editDay, focusInfo, orderList, orderSummary, planImpact, scheduleWarning, shareWeek } from "./nutrition-review.mjs";
import {
  changed, dayDraft, dayOrder, hasMeals, labels, level, levels, mealRows, names, orderNames, publicDay,
} from "./nutrition-state.mjs";
import { dateNumber, indexInWeek, monthDays, monthName, shortDate, showDate, weekDays, weekday, weekName } from "./nutrition-dates.mjs";
import { area, button, checkbox, clean, context, form, hint, icon, input, pen, pressed, previewMeals, select, tag, why } from "./nutrition-renderer.mjs";
import { defaultMeal, mealPrefill } from "./nutrition-bulk-model.mjs";
import { mealArt } from "./nutrition-meal-art.mjs";
import { suggestedText } from "./nutrition-library.mjs";
import { suggestedService } from "./nutrition-week-model.mjs";
import { plannerAction } from "./nutrition-overview.mjs";
export { bindPlannerControls } from "./nutrition-calendar-controls.mjs";

const travelling = day => day.away || day.extra === 7 || /travel/i.test(day.activity);
const marker = day => day.game ? (day.away ? "Away game" : "Match day")
  : day.md ? "MD−1" : day.extra ? levels[day.extra] : "";
const colorMark = day => day.c >= 0 ? `<span class="dot color${day.c}" title="${levels[day.c]} day"></span>` : "";
const orderIcon = order => icon(["pending", "ordered", "reload"][order]);
const sign = order => `<span class="sign status${order}" title="${orderNames[order]}">${orderIcon(order)}</span>`;

function service(day, iso, i) {
  const meal = day.m[i], name = labels[i];
  const action = (meal ? "Edit " : "Add ") + name.toLowerCase() + " · " + shortDate(iso);
  const attrs = `aria-label="${clean(meal ? action + " · " + meal[2] + " · " + meal[0] : action)}" title="${clean(action)}"`;
  if (!meal && i === 3 && !travelling(day)) return '<span class="no-dinner" aria-label="No club dinner">—</span>';
  if (!meal) return button(icon("add") + name, "openSlot", iso + "/" + i, "service missing", attrs);
  const [time, place, title, , order] = meal;
  const venue = place && (travelling(day) || i >= 4) ? `<span class="venue"> · ${clean(place)}</span>` : "";
  const flag = order === 2 ? sign(order) : "";
  const body = `<span><b>${clean(title)}</b><time>${clean(time)}${venue}${flag}</time></span>`;
  return button(body, "openSlot", iso + "/" + i, "service", attrs);
}

function cateringStatus(day, iso) {
  const meals = Object.values(day.m);
  const state = dayOrder(day);
  const status = orderSummary(meals);
  return button(orderIcon(state) + `<span>${status.replace(" · ", "<br>")}</span>`, "orderDay", iso, "order-summary status" + state,
    `aria-label="Check orders · ${shortDate(iso)} · ${status}"`);
}

function weekLine({ day, iso, stamp, meal, state, dinner }) {
  if (!meal) {
    return `<div class="weekline">${stamp}<div class="empty-service between">
      <small>${state || "No club meals"}</small>
      ${button(icon("add") + "Plan meals", "editDay", iso, "ghost", `aria-label="Plan meals · ${shortDate(iso)}"`)}
      </div></div>`;
  }
  const snacks = Object.keys(day.m).map(Number).filter(i => i === 2 || i > 3)
    .sort((a, b) => day.m[a][0].localeCompare(day.m[b][0]));
  const snack = snacks.some(i => i !== 2)
    ? `<div class="extra-services">${snacks.map(i => service(day, iso, i)).join("")}</div>`
    : service(day, iso, 2);
  return `<div class="weekline">${stamp}${service(day, iso, 0)}${service(day, iso, 1)}${snack}
    ${dinner ? service(day, iso, 3) : ""}${cateringStatus(day, iso)}</div>`;
}

function monthCell({ day, dish, state, number, draft }) {
  const order = dayOrder(day);
  const meals = Object.values(day.m);
  const status = order === 1 ? meals.length + (meals.length === 1 ? " meal" : " meals") : orderSummary(meals);
  return `<span class="num">${number}${order < 0 ? "" : sign(order)}</span>
    <span class="dish">${clean(dish || state)}</span>
    ${marker(day) ? `<span class="extra">${marker(day)}</span>` : ""}
    ${meals.length ? `<span class="month-state status${order}">${status}</span>` : ""}
    ${draft && meals.length ? '<span class="month-draft">Draft</span>' : ""}`;
}

function calendarCell(ctx, iso, first, dinner) {
  const { data, schedule, format, today, date } = ctx;
  const day = dayDraft(data, iso, schedule);
  const meal = day.m[1] || day.m[3] || day.m[0] || day.m[2] || Object.values(day.m)[0];
  const dish = meal?.[2] || "";
  const draft = changed(data, iso, schedule);
  const live = hasMeals(data.p[iso]);
  const state = draft ? (live ? (meal ? "Unshared changes" : "Still live") : "Draft") : meal ? "Shared" : "";
  const type = day.c >= 0 ? levels[day.c] + " day" : "";
  const label = [showDate(iso), marker(day), type, dish || "No menu", state, orderNames[dayOrder(day)]].filter(Boolean).join(", ");
  const classes = ["date", !meal && "empty", draft && "pending", !meal && live && "still-live", day.away && "away"].filter(Boolean).join(" ");
  const attrs = `aria-label="${clean(label)}" ${pressed(iso === date)}${iso === today ? ' aria-current="date"' : ""}`;
  if (format === "month") {
    const number = `<span class="kin">${colorMark(day)}<b>${dateNumber(iso)}</b></span>`;
    const pos = first ? ` style="grid-column:${indexInWeek(iso) + 1}"` : "";
    const highlighted = weekDays(date).includes(iso) ? " in-week" : "";
    return button(monthCell({ day, dish, state, number, draft }), "date", iso, classes + highlighted, attrs + pos);
  }
  const number = `<span class="kin"><b><span>${weekday(iso)}</span> ${dateNumber(iso)}</b></span>`;
  const title = marker(day) || (iso === today ? "Today" : day.activity?.split(" · ")[0]);
  const status = draft ? `<span class="app-draft" title="${state}">${pen}</span>` : "";
  const summary = `<span class="n-day-summary"><strong>${clean(title)}${status}</strong>
    <small>${colorMark(day)}${type}</small></span>`;
  const stamp = button(number + summary, "date", iso, classes, attrs);
  return format === "day" ? stamp : weekLine({ day, iso, stamp, meal, state, dinner });
}

function weekColumns(dinner) {
  const primarySlots = dinner ? [0, 1, 2, 3] : [0, 1, 2];
  return `<div class="columns" aria-hidden="true"><span>Day</span>
    ${primarySlots.map(i => `<span>${icon(names[i])}${names[i]}</span>`).join("")}<span>Catering</span></div>`;
}

function calendarGrid(ctx) {
  const { format, date, today, data } = ctx;
  const week = format === "week";
  const month = format === "month";
  const days = month ? monthDays(date) : weekDays(date);
  const header = month ? monthName(date) : weekName(date);
  const focus = focusInfo(data, date);
  const summary = focus.draft?.[0] || (focus.live ? "Remove focus on next share" : "Add a short message");
  const dinner = week && days.some(iso => data.d[iso]?.m[3] || travelling(dayDraft(data, iso, ctx.schedule)));
  const meals = week ? days.flatMap(iso => Object.values(data.d[iso]?.m || {})) : [];
  const ordered = meals.filter(meal => meal[4] === 1).length;
  const repeat = ctx.day.m[0] || defaultMeal(data, 0);
  const actions = `<div class="between planner-shortcuts">
    ${button("Copy &amp; repeat", "copyMenu", "", "ghost")}
    ${repeat ? button("Repeat breakfast", "copyMenu", ctx.day.m[0] ? "0" : "standard", "ghost") : ""}
    ${button("Club templates", "clubTemplates", "", "ghost")}
    ${meals.length ? button(`${ordered} of ${meals.length} ordered`, "orders", "", "ghost quick-orders") : ""}
    ${button(icon("orders") + "Catering", "catering", "all", "ghost")}
  </div>`;
  const topic = `<div class="week-focus">
    ${button(`<span><b>Focus of the week${week ? "" : " · " + weekName(date)}</b><small>${clean(summary)}</small></span>
      ${focus.edited ? tag("Draft", "wait") : pen}`, "focus", "", "topic")}
  </div>`;
  const monthHeading = '<div class="weekdays"><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>';
  return `<div class="left${format === "day" ? " day-strip" : ""}">
    <div class="headbar pack">
      <h3 class="period">${header}</h3>
      <div class="stepper">
        ${button(icon("left"), "period", -1, "arrow", 'aria-label="Previous period"')}
        ${button("Today", "date", today)}
        ${button(icon("right"), "period", 1, "arrow", 'aria-label="Next period"')}
      </div>
      ${!ctx.view ? `<div class="pack nw-range">${month ? `<small>${weekName(date)}</small>` : ""}${plannerAction(ctx, true)}</div>` : ""}
    </div>
    <div class="calendar${dinner ? " with-dinner" : ""}">
      ${week ? weekColumns(dinner) : month ? monthHeading : ""}
      <div class="days ${format}" aria-label="Meal calendar">${days.map((iso, i) => calendarCell(ctx, iso, !i, dinner)).join("")}</div>
    </div>
    ${format === "day" ? "" : actions + topic}
  </div>`;
}

function clubMeal([slot, meal], date, detailed) {
  const [time, place, title, , order] = meal;
  const help = ["Mark as ordered with caterer", "Mark as still to order", "Check order with caterer"][order];
  const state = button(orderIcon(order) + orderNames[order], "order", slot,
    "order status" + order, `aria-label="${labels[slot]} · ${orderNames[order]}" title="${help}" aria-description="${help}"`);
  const label = `${detailed ? mealArt(slot) : `<span class="meal-symbol">${icon(names[slot] || "Snack")}</span>`}
    <span><span class="meta">${labels[slot]} <time>${clean(time)}</time></span>
    <b>${clean(title)}</b><small>${clean(place)}</small></span>`;
  return `<div class="menurow">
    ${button(label, "edit", slot, "food", `aria-label="Edit ${labels[slot]}" title="Edit ${labels[slot].toLowerCase()}"`)}
    <div class="order-tools">${state}
      ${button(icon("orders"), "catering", date + "/" + slot, "ghost", `aria-label="${labels[slot]} catering" title="Order details"`)}</div>
  </div>`;
}

function calendarDay({ date, day, data, published, edited, alerts, schedule, format }) {
  const entries = Object.entries(day.m).sort((a, b) => a[1][0].localeCompare(b[1][0]));
  const empty = !entries.length;
  const state = edited ? tag(published ? (empty ? "Still live" : "Unshared changes") : "Draft", "wait")
    : empty ? "" : tag(icon("ordered") + "Shared", "shared");
  const message = edited && published ? hint(empty
    ? "Players still see the previous menu until you unpublish it."
    : "Players still see the previous menu.") : "";
  const impact = edited ? planImpact(data, date, publicDay(data, date, schedule)) : "";
  const actions = `<div class="day-actions">
    ${button(empty ? "Plan day" : pen + " Edit day", "editDay", "", "inline")}
    ${!empty || edited ? button(icon("eye") + "Preview", "teamPreview", "", "inline") : ""}
    ${format === "day" ? button(icon("orders") + "Catering", "catering", "all", "inline") : ""}
    ${edited ? button(empty ? "Unpublish day" : "Share day", "share", "", empty ? "danger" : "primary") : ""}
  </div>`;
  const rows = empty ? `<div class="empty-note"><b>No meals planned</b>
    ${hint("Plan the day in one go or add a single meal below.")}</div>` :
    `<div class="menurows">${entries.map(entry => clubMeal(entry, date, format === "day")).join("")}</div>`;
  return `<div class="daytitle">
      <div class="between"><h3>${showDate(date)}</h3>${state}</div>
      <div class="event-box between"><div>${context(day)}
        ${day.c < 0 && !day.extra && !day.game && !day.md && !day.activity ? "<small>Set day type or message</small>" : ""}</div>
        ${button(pen, "daynote", "", "ghost", 'aria-label="Change day type or message" title="Change day type or message"')}</div>
      ${scheduleWarning({ data, date, schedule })}
      ${message}${impact}${actions}
    </div>
    ${alerts.length ? button("Review player updates (" + alerts.length + ")", "reviewRoster", "", "urgent") : ""}
    ${rows}
    ${entries.length < labels.length ? button(icon("add") + "Add meal", "add", "", "add inline") : ""}
    ${!empty ? why(data, day, true) : ""}`;
}

function preview({ date, data, schedule, edited, temp }) {
  const draft = publicDay(data, date, schedule);
  const focus = focusInfo(data, date);
  const different = edited || focus.edited;
  const live = !different || !!temp.live;
  const topic = live ? focus.live : focus.draft;
  const day = live ? data.p[date] : draft;
  const meals = mealRows(date, null, day);
  const toggle = different ? `<div class="segment" role="group" aria-label="Preview version">
    ${button("Players see now", "previewMode", "live", "", pressed(live))}
    ${button("Draft", "previewMode", "draft", "", pressed(!live))}</div>` : day ? tag("Shared", "shared") : tag("No menu", "plain");
  return `<div class="playerzone team-check">
    <div class="preview-nav between">${button(icon("left") + "Back to planner", "close", "", "ghost")}${toggle}</div>
    <div class="phone"><div class="between"><h3>${showDate(date)}</h3></div>
      <small>${live ? "Team menu in the player app" : "Team draft · Only staff can see this"}</small>
      ${context(day)}${previewMeals(meals, data, day)}
      ${topic ? `<section class="why"><small>Focus of the week</small><b>${clean(topic[0])}</b><div class="one">${clean(topic[1])}</div></section>` : ""}
    </div><div class="reviewbar">
    ${hint("Team menu only. Personal meals are visible to each player privately.")}
    ${edited && !live ? planImpact(data, date, draft) + button(draft ? "Share day" : "Unpublish day", "share", "", "primary") :
      focus.edited && !live ? button("Review weekly focus", "weekShare", "", "primary") : ""}
    </div></div>`;
}

function editMeal({ date, data, day, temp }) {
  const k = temp.slot;
  const old = day.m[k];
  const value = old || [...suggestedService(data, day, k), ...mealPrefill(data, k).slice(2)];
  const options = labels.flatMap((title, i) => day.m[i] ? [] : [[i, title]]);
  const fields = (old ? "" : select("Meal", "kind", options, k)) +
    input("Meal title", "title", value[2], 100) + area("What’s served · optional", "details", value[3], 400, 2) + descriptionReview(value) +
    `<div class="spread">${input("Time", "time", value[0], 5, "time")}${input("Location", "place", value[1], 100)}</div>` +
    (k === 0 && data.b ? button("Use regular breakfast", "standard", "", "ghost") : "") +
    (k === 0 ? checkbox("Save as regular breakfast", "regular", false) : "") +
    (old ? `<div class="between">${button("Repeat saved meal", "copyMenu", k, "ghost")}
      ${button(icon("orders") + "Order details", "catering", date + "/" + k, "ghost")}</div>` : "") +
    (old?.[4] ? hint("Changing this meal flags the catering order for review.") : "");
  return form(old ? "Edit " + labels[k].toLowerCase() : "Add meal", shortDate(date), fields, "Save meal", "saveMeal",
    old ? button("Remove", "remove", k, "danger") : "");
}

function dayNote({ data, temp, date }) {
  const { c, md, game, pairs } = temp;
  const index = level(temp);
  const pair = pairs[index] || data.t[index] || suggestedText[index] || ["", ""];
  const tones = levels.slice(0, 4).map((title, i) => button(title, "tone", i, "daylabel color" + i, pressed(c === i))).join("");
  const content = `<fieldset><legend>Training day</legend><div class="tones">${tones}</div></fieldset>
    ${checkbox("Match tomorrow · MD−1", "md", md)}${checkbox("Match day", "game", game)}
    ${select("Other day type", "extra", [[0, "None"], ...levels.slice(6).map((name, i) => [i + 6, name])], temp.extra || 0)}
    ${hint(index >= 0 ? (data.t[index] ? "Team template · " : "Suggested message · ") + (levels[index] || "") +
      (index >= 4 ? " · This day type takes priority over the training color." : "") : "Choose a color to link its education message.")}
    ${area("One sentence · visible to everyone", "one", pair[0], 160, 3)}
    ${area("Learn more · optional", "long", pair[1], 400, 4)}
    ${index >= 0 ? button(data.t[index] ? "Use template wording" : "Use suggestion", "resetNote", "", "ghost") : ""}`;
  return form("Why today?", shortDate(date), content, "Save day", "saveNote");
}

export const shareable = ({ date, data, schedule, view, temp }) =>
  (view === "weekShare" && temp?.single ? [date] : weekDays(date))
    .filter(iso => hasMeals(data.d[iso]) && changed(data, iso, schedule));

function panel(ctx) {
  const { view, date, day, temp } = ctx;
  if (view === "editDay") return editDay(ctx);
  if (view === "orders") return orderList(ctx);
  if (view === "meal") return editMeal(ctx);
  if (view === "daynote") return dayNote(ctx);
  if (view === "weekShare") return shareWeek(ctx, shareable(ctx));
  if (view === "order") {
    const row = day.m[temp.slot];
    return form("Review order", shortDate(date),
      `<div class="message">${clean(row[2])} · ${clean(row[0])} · ${clean(row[1])}</div>` +
      hint("Confirm the revised order with your caterer before marking it ordered.") +
      button("Order details", "catering", date + "/" + temp.slot, "ghost"), "Mark ordered", "ordered", button("To order", "pending"));
  }
  if (view === "remove") return form("Remove " + labels[temp.slot].toLowerCase() + "?", shortDate(date),
    hint(clean(day.m[temp.slot][2])) + hint("The team menu stays live until you share this change.") +
    (day.m[temp.slot][4] ? checkbox("I’ve checked this order with the caterer", "catering", false) : ""), "Remove meal", "removeYes");
  if (view === "withdraw") return form("Unpublish menu?", shortDate(date),
    hint("The team will no longer see this day’s club meals. Catering orders are unaffected.") + planImpact(ctx.data, date, null), "Unpublish", "withdrawYes");
  return calendarDay(ctx);
}

// The read-only comparison never includes an unshared edit or a personal plan.
function playerDay({ date, data, published }) {
  const rows = mealRows(date, null, published);
  const focus = focusInfo(data, date).live;
  const intro = published?.a?.[0];
  return `<section class="club-preview" aria-label="Player preview">
    <div class="between"><h3>${icon("eye")} Player preview</h3>${tag("Team menu · In app now", "plain")}</div>
    <div class="phone"><h4>${showDate(date)}</h4>${context(published)}
      ${intro ? `<p class="one">${clean(intro)}</p>` : ""}
      ${rows.map(({ k, meal }) => `<div class="visible-meal">
        <span class="meal-symbol">${icon(names[k] || "Snack")}</span><div>
          <small><time>${clean(meal[0])}</time> ${labels[k]}</small>
          <b>${clean(meal[2])}</b><small>${clean(meal[1])}</small>
          ${meal[3] ? `<small>${clean(meal[3])}</small>` : ""}
        </div></div>`).join("") || hint("No club meals shared for this day.")}
      ${focus ? `<div class="why"><small>Focus of the week</small><b>${clean(focus[0])}</b><div class="one">${clean(focus[1])}</div></div>` : ""}
    </div>
  </section>`;
}

export function calendarPage(ctx) {
  if (ctx.view === "teamPreview") return preview(ctx);
  const details = `<aside aria-label="Day plan">${panel(ctx)}</aside>`;
  return calendarGrid(ctx) + (ctx.format === "day" ? details + playerDay(ctx) : details);
}
