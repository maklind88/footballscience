import {
  changed, dayDraft, dayOrder, hasMeals, level, levels, mealRows, names, orderNames, publicDay, times,
} from "./nutrition-state.mjs";
import { dateNumber, indexInWeek, monthDays, monthName, shortDate, showDate, weekDays, weekday, weekName } from "./nutrition-dates.mjs";
import { area, button, checkbox, clean, context, form, hint, input, pen, pressed, previewMeals, select, tag, why } from "./nutrition-renderer.mjs";

const sign = state => ['<i class="sign todo">!</i>', '<i class="sign">✓</i>', '<i class="sign review">↻</i>'][state] || "";

function calendarCell(ctx, iso, first) {
  const { data, schedule, format, today, date } = ctx;
  const week = format === "week";
  const day = dayDraft(data, iso, schedule);
  const meal = day.m[1] || day.m[3] || day.m[0] || day.m[2];
  const dish = meal?.[2] || "";
  const order = dayOrder(day);
  const draft = changed(data, iso, schedule);
  const marker = day.game ? (day.away ? "Away game" : "Match day") : day.md ? "MD−1" : "";
  const num = (week ? weekday(iso) + " " : "") + dateNumber(iso);
  const color = day.c >= 0 ? `<span class="dot color${day.c}"></span>` : "";
  const label = [showDate(iso), marker, dish || "No menu", draft ? "Draft" : "", orderNames[order]].filter(Boolean).join(", ");
  const pos = first && !week ? ` style="grid-column:${indexInWeek(iso) + 1}"` : "";
  const brief = week ? (dish || "No menu") : dish.length > 16 ? dish.slice(0, 14).trim() + "…" : dish;
  const classes = ["date", !meal && "empty", draft && "pending", day.away && "away"].filter(Boolean).join(" ");
  return button(`<span class="num"><span class="kin">${color}<b>${num}</b></span>${sign(order)}</span>
    <span class="dish">${clean(brief)}</span>${marker ? `<span class="extra">${marker}</span>` : ""}`,
    "date", iso, classes, `aria-label="${clean(label)}" ${pressed(iso === date)}${pos}${iso === today ? ' aria-current="date"' : ""}`);
}

function calendarGrid(ctx) {
  const { format, date, today } = ctx;
  const week = format === "week";
  const days = week ? weekDays(date) : monthDays(date);
  const header = week ? weekName(date) + " · " + date.slice(0, 4) : monthName(date);
  return `<div class="left">
    <div class="headbar between">
      <div class="pack"><h3 class="period">${header}</h3>
        ${button("‹", "period", -1, "arrow", 'aria-label="Previous period"')}
        ${button("›", "period", 1, "arrow", 'aria-label="Next period"')}
        ${button("Today", "date", today)}
      </div>
      <div class="pack"><div class="segment" role="group" aria-label="Calendar view">
        ${button("Month", "format", "month", "", pressed(!week))}
        ${button("Week", "format", "week", "", pressed(week))}
      </div><div class="tools">
        ${button("Tools ⌄", "tools", "", "inline", 'aria-expanded="false"')}
        <div class="pop toolpop" hidden>
          ${button("Copy breakfast", "repeat")}${button("Paste catering menu", "paste")}
          ${button("Meal templates", "mealTemplates")}${button("Share week", "weekShare")}
        </div>
      </div></div>
    </div>
    <div class="calendar">
      ${week ? "" : '<div class="weekdays"><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>'}
      <div class="days ${format}" aria-label="Meal calendar">${days.map((iso, i) => calendarCell(ctx, iso, !i)).join("")}</div>
    </div>
    <div class="pack legend"><span class="pack">${sign(1)}Ordered</span><span class="pack">${sign(0)}To order</span>
      <span class="pack">${sign(2)}Review</span><span class="dotted">Draft</span><span class="pack"><i class="dash"></i>No menu</span></div>
  </div>`;
}

function clubMeal([slot, meal]) {
  const [time, place, title, details, order] = meal;
  const status = ["! ", "✓ ", "↻ "][order] + orderNames[order];
  return `<div class="menurow">
    <div class="between"><div class="meta">${names[slot]}<time>${clean(time)}</time></div>
      ${button(status, "order", slot, "order " + ["todo", "", "review"][order], `aria-label="${names[slot]} · ${orderNames[order]}"`)}
    </div>
    ${button(pen + clean(title) + "<small>" + clean(place) + "</small>", "edit", slot, "food", `aria-label="Edit ${names[slot]}"`)}
    ${details ? `<small class="description">${clean(details)}</small>` : ""}
  </div>`;
}

function calendarDay({ date, day, data, published, edited, shared, alerts }) {
  const entries = Object.entries(day.m).sort((a, b) => a[1][0].localeCompare(b[1][0]));
  const status = edited ? tag(published ? "Changes" : "Draft", "wait") : entries.length ? tag("Shared") : "";
  const share = edited ? button(entries.length ? "Share day" : "Unpublish day", "share", "", "primary") : "";
  return `<div class="daytitle"><div class="between"><h3>${showDate(date)}</h3>${status}</div>${context(day)}</div>
    ${entries.length ? `<div class="menurows">${entries.map(clubMeal).join("")}</div>` : '<small class="empty-note">No meals planned</small>'}
    ${entries.length < names.length ? button("＋ Add meal", "add", "", "add") : ""}
    ${entries.length ? why(data, day, true) : ""}
    ${entries.length || edited ? `<div class="publish pack">${button("Preview", "teamPreview")}${share}</div>` : ""}
    <div class="under">${button("Player plans · " + shared + " shared this week ›", "tab", "plans", "ghost")}</div>
    ${alerts.length ? button("Review player updates ›", "reviewRoster", "", "urgent") : ""}`;
}

function preview({ date, data, schedule, edited }) {
  const day = publicDay(data, date, schedule);
  const meals = mealRows(date, null, day);
  return `<div class="playerzone"><div class="phone"><div class="between"><h3>My meals</h3>
    ${edited ? tag("Team draft", "wait") : tag("Shared")}</div>
    <h4 class="mobtitle">${showDate(date)}</h4>${context(day)}${previewMeals(meals, data, day)}
    </div><div class="reviewbar">${button("Back to planner", "close")}
    ${edited ? button(meals.length ? "Share day" : "Unpublish day", "share", "", "primary") : ""}</div></div>`;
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
  const days = shareable(ctx);
  const choices = days.map(iso => checkbox(showDate(iso) + " · " + Object.values(data.d[iso].m).map(m => clean(m[2])).join(", "), "publish" + iso, true));
  return form("Share week", weekName(date), (choices.join("") || hint("No new menus to share this week.")) +
    hint("Only the selected menus will appear in the player app. Orders are tracked separately."),
    "Share selected", "shareSelected", "", "close", !days.length);
}

function panel(ctx) {
  const { view, date, day, temp } = ctx;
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
    hint(clean(day.m[temp.slot][2])) + hint("This updates the draft only. Check existing catering orders separately."), "Remove meal", "removeYes");
  if (view === "withdraw") return form("Unpublish menu?", shortDate(date),
    hint("The team will no longer see this day’s club meals. Catering orders are unaffected."), "Unpublish", "withdrawYes");
  return calendarDay(ctx);
}

export function calendarPage(ctx) {
  if (ctx.view === "teamPreview") return preview(ctx);
  return calendarGrid(ctx) + `<aside aria-label="Day plan">${panel(ctx)}</aside>`;
}
