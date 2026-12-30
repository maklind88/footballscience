import { shortDate, showDate, weekDays, weekName } from "./nutrition-dates.mjs";
import { affectedPlans, changed, equal, hasMeals, names, publicDay, times } from "./nutrition-state.mjs";
import { button, checkbox, clean, form, hint, input, notice } from "./nutrition-renderer.mjs";

export function editDay({ day, date }) {
  const values = Object.values(day.m);
  const venues = [...new Set(values.map(meal => meal[1]))];
  const fields = names.map((name, slot) => {
    const meal = day.m[slot];
    return `<div class="day-entry">
      ${input(name, "dish" + slot, meal?.[2] || "", 100)}
      ${input("Time", "at" + slot, meal?.[0] || times[slot], 5, "time")}
      ${input("Location", "venue" + slot, meal?.[1] || "", 100)}
    </div>`;
  }).join("");
  const venue = values.length < names.length
    ? input("Default location for new meals", "defaultVenue", venues.length === 1 ? venues[0] : "", 100) : "";
  return form(values.length ? "Edit day" : "Plan day", showDate(date),
    hint("Skip meals you don’t serve. Open a single meal to change its description or remove it.") +
    venue + fields, "Save draft", "saveDayMeals");
}

export function planImpact(data, date, next) {
  const count = affectedPlans(data, date, next).length;
  if (!count) return "";
  return `<small class="impact">${count === 1 ? "1 personal plan will" : count + " personal plans will"}
    need review. Personal meals stay in place.</small>`;
}

function updates(before, after) {
  const changes = names.flatMap((name, k) => {
    const a = before?.m[k], b = after.m[k];
    if (equal(a, b)) return [];
    if (!b) return [`Removed ${name.toLowerCase()} · ${clean(a[2])}`];
    const info = [clean(b[0]), clean(b[2]), clean(b[1])];
    if (a && a[3] !== b[3]) info.push("Description changed");
    return [name + " · " + info.join(" · ")];
  });
  if (before && !equal(before.a, after.a)) changes.push("Day message changed");
  if (before && ["c", "md", "game", "activity", "away"].some(k => !equal(before[k], after[k]))) {
    changes.push("Schedule or day type changed");
  }
  return changes.map(text => `<small>${text}</small>`).join("");
}

export function withdrawals({ date, data, schedule }) {
  return weekDays(date).filter(iso => hasMeals(data.p[iso]) && !hasMeals(data.d[iso]) && changed(data, iso, schedule));
}

export function shareWeek(ctx, dates) {
  const { date, data, schedule } = ctx;
  const choices = dates.map(iso => {
    const draft = publicDay(data, iso, schedule);
    const before = data.p[iso];
    return `<div class="publish-choice">
      ${checkbox(showDate(iso) + (before ? " · Update" : " · New menu"), "publish" + iso, true)}
      ${updates(before, draft)}${planImpact(data, iso, draft)}
    </div>`;
  });
  const removed = withdrawals(ctx);
  const pending = removed.length ? notice("Still visible to players. Open each day to unpublish." +
    removed.map(iso => button(shortDate(iso), "orderDay", iso, "ghost")).join(""), "warn") : "";
  return form("Share week", weekName(date),
    hint("Selected changes go to the team. Ordering is separate.") + pending +
      (choices.join("") || hint("No new menus to share this week.")),
    "Share selected", "shareSelected", "", "close", !dates.length);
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
