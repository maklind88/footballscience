import { shortDate, showDate, weekDays, weekName, weekStart } from "./nutrition-dates.mjs";
import { affectedPlans, changed, equal, hasMeals, labels, level, levelTitle, names, publicDay, scheduleChanged, times } from "./nutrition-state.mjs";
import { button, checkbox, clean, form, hint, input, notice, tag } from "./nutrition-renderer.mjs";
import { defaultMeal } from "./nutrition-bulk-model.mjs";

export function editDay({ day, date, data, schedule }) {
  const values = Object.values(day.m);
  const venues = [...new Set(values.map(meal => meal[1]))];
  const fields = labels.map((name, slot) => {
    const meal = day.m[slot];
    const defaults = defaultMeal(data, slot);
    return `<div class="day-entry">
      ${input(name, "dish" + slot, meal?.[2] || "", 100)}
      ${input("Time", "at" + slot, meal?.[0] || defaults?.[0] || times[slot], 5, "time")}
      ${input("Location", "venue" + slot, meal?.[1] || defaults?.[1] || "", 100)}
    </div>`;
  });
  const regular = fields.filter((_, k) => k < names.length || day.m[k]).join("");
  const extras = fields.filter((_, k) => k >= names.length && !day.m[k]).join("");
  const optional = extras ? `<details class="day-extras"><summary>Extra meals &amp; travel snacks</summary>${extras}</details>` : "";
  const venue = values.length < labels.length
    ? input("Default location for new meals", "defaultVenue", venues.length === 1 ? venues[0] : "", 100) : "";
  return form(values.length ? "Edit day" : "Plan day", showDate(date),
    scheduleWarning({ data, date, schedule }, false) +
    hint("Leave new meal names blank to skip them. Open a single meal to change its description or remove it.") +
    venue + regular + optional, "Save draft", "saveDayMeals");
}

export function planImpact(data, date, next) {
  const count = affectedPlans(data, date, next).length;
  if (!count) return "";
  return `<small class="impact">${count === 1 ? "1 personal plan will" : count + " personal plans will"}
    need review. Personal meals stay in place.</small>`;
}

function activity(day) {
  const message = day?.activity || "No team activity";
  return clean(day?.away && !/away/i.test(message) ? message + " · Away" : message);
}

export function scheduleWarning({ data, date, schedule }, actions = true) {
  if (!hasMeals(data.d[date]) || !scheduleChanged(data, date, schedule)) return "";
  return `<section class="time-warning"><b>Schedule changed · Check meal times</b>
    <small>Players see ${activity(data.p[date])}</small><small>New schedule · ${activity(schedule(date))}</small>
    ${actions ? `<div class="pack">${button("Edit times", "editDay")}${button("Keep meal times", "keepTimes", "", "ghost")}</div>` : ""}
    </section>`;
}

export function focusInfo(data, date) {
  const monday = weekStart(date);
  const draft = data.focus?.[monday];
  const live = data.focusLive?.[monday];
  return { draft, live, edited: !equal(draft, live) };
}

function describe(meal) {
  return clean([meal[0], meal[2], meal[1]].join(" · ")) + (meal[3] ? `<small>${clean(meal[3])}</small>` : "");
}

function updates(before, after) {
  const changes = labels.map((name, k) => {
    const a = before?.m[k], b = after.m[k];
    if (equal(a, b)) return "";
    return `<div class="share-change"><b>${name}</b>
      ${a ? `<div class="was">Now · ${describe(a)}</div>` : ""}
      ${b ? describe(b) : '<span class="status2">Remove from team menu</span>'}</div>`;
  });
  if (before && (after.activity !== (before.activity || "") || after.away !== !!before.away)) {
    changes.push(`<div class="share-change"><b>Schedule</b><div class="was">Now · ${activity(before)}</div>${activity(after)}</div>`);
  }
  if (!before || !equal(before.a, after.a) || before.c !== after.c || level(before) !== level(after)) {
    const tags = [after.c, level(after)].filter((v, i, list) => v >= 0 && list.indexOf(v) === i).map(levelTitle);
    if (tags.length || after.a[0] || before?.a?.[0]) changes.push(`<div class="share-change"><b>Why today?</b>
      ${tags.join(" · ")}<div>${clean(after.a[0] || "No message")}</div><small>${clean(after.a[1])}</small></div>`);
  }
  return changes.join("");
}

export function withdrawals({ date, data, schedule }) {
  return weekDays(date).filter(iso => hasMeals(data.p[iso]) && !hasMeals(data.d[iso]) && changed(data, iso, schedule));
}

export function shareWeek(ctx, dates) {
  const { date, data, schedule, temp } = ctx;
  const single = !!temp.single;
  const list = single ? [date] : temp.all ? weekDays(date) : dates;
  const choices = list.map(iso => {
    const before = data.p[iso];
    if (!dates.includes(iso)) {
      const titles = Object.values(before?.m || {}).map(m => clean(m[2])).join(" · ");
      return `<div class="publish-choice"><div class="between"><b>${showDate(iso)}</b>
        ${tag(before ? "Shared" : "No menu", before ? "shared" : "plain")}</div>${titles ? hint(titles) : ""}</div>`;
    }
    const draft = publicDay(data, iso, schedule);
    const timing = scheduleChanged(data, iso, schedule);
    return `<div class="publish-choice">
      ${checkbox(showDate(iso) + (before ? " · Update" : " · New menu"), "publish" + iso, !timing)}
      ${timing ? hint("Schedule changed. Check meal times before selecting this day.") : ""}
      ${updates(before, draft)}${planImpact(data, iso, draft)}
    </div>`;
  });
  const removed = single ? [] : withdrawals(ctx);
  const pending = removed.length ? notice("Still visible to players. Open each day to unpublish." +
    removed.map(iso => button(shortDate(iso), "orderDay", iso, "ghost")).join(""), "warn") : "";
  const focus = focusInfo(data, date);
  const topic = focus.edited ? `<div class="publish-choice">${checkbox("Weekly focus", "shareFocus", !single)}
    <div class="share-change">${clean(focus.draft?.[0] || "Remove weekly focus")}
    ${focus.draft?.[1] ? hint(clean(focus.draft[1])) : ""}</div></div>` : "";
  const toggle = single ? "" : button(temp.all ? "Changes only" : "Show full week", "weekShare", temp.all ? "" : "all", "ghost");
  return form(single ? "Review day" : "Review week", single ? showDate(date) : weekName(date),
    hint("Only checked changes reach the team. Catering and personal meals stay unchanged.") + toggle + pending +
      (choices.join("") + topic || hint("No new menus to share this week.")),
    dates.length || focus.edited ? "Share selected" : "", "shareSelected");
}

export function orderList({ data, date }) {
  const days = weekDays(date).map(iso => {
    const meals = Object.values(data.d[iso]?.m || {});
    if (!meals.length) return "";
    const count = meals.filter(m => m[4] === 1).length;
    const review = meals.some(m => m[4] === 2);
    const label = review ? "Review" : count === meals.length ? "Ordered" : (meals.length - count) + " to order";
    const titles = meals.filter(m => m[4] !== 1).sort((a, b) => a[0].localeCompare(b[0]))
      .map(m => clean(m[2])).join(" · ");
    const day = `<span><b>${showDate(iso)}</b><small>${titles}</small></span>`;
    return button(day + `<span class="status${review ? 2 : count === meals.length ? 1 : 0}">${label}</span>`, "orderDay", iso, "order-date");
  });
  return `<div class="order-list"><div class="between"><h3>Catering orders</h3>${button("Back", "close", "", "ghost")}</div>
    <small>${weekName(date)}</small>
    <p>Open a day to record orders placed with your caterer. Nothing is sent to the caterer here.</p>
    ${days.join("") || hint("No meals planned for this week.")}</div>`;
}
