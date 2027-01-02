import { shortDate, showDate, weekDays, weekName, weekStart } from "./nutrition-dates.mjs";
import { affectedPlans, changed, equal, hasMeals, labels, level, levelTitle, names, publicDay, scheduleChanged, scheduleChanges } from "./nutrition-state.mjs";
import { area, button, checkbox, clean, form, hint, input, notice, tag } from "./nutrition-renderer.mjs";
import { mealPrefill } from "./nutrition-bulk-model.mjs";

export function descriptionReview(old, slot = null) {
  if (!old?.[3]) return "";
  const name = slot === null ? "reuseDetails" : "reuse" + slot;
  return `<div class="dish-review" hidden><small>Dish renamed. Review the previous description before reusing it.</small>
    ${checkbox("Keep previous description", name, false)}
    <small>${clean(old[3])}</small></div>`;
}

export function editDay({ day, date, data, schedule }) {
  const values = Object.values(day.m);
  const venues = [...new Set(values.map(meal => meal[1]))];
  const travel = day.away || day.extra === 7 || /travel/i.test(day.activity);
  const fields = labels.map((name, slot) => {
    const meal = day.m[slot];
    const defaults = mealPrefill(data, slot);
    return `<div class="day-entry">
      ${input(name, "dish" + slot, meal?.[2] || "", 100)}
      ${input("Time", "at" + slot, meal?.[0] || defaults[0], 5, "time")}
      ${input("Location", "venue" + slot, meal?.[1] || defaults[1], 100)}
      <details class="dish-description"><summary>${meal?.[3] ? "Edit description" : "Add description"}</summary>
        ${area(name + " description", "description" + slot, meal?.[3], 400, 2)}
      </details>${descriptionReview(meal, slot)}
    </div>`;
  });
  const regular = fields.slice(0, names.length).join("");
  const extras = fields.slice(names.length).join("");
  const optional = `<details class="day-extras"${travel || labels.some((_, k) => k >= names.length && day.m[k]) ? " open" : ""}>
    <summary>Extra meals &amp; travel snacks</summary>${extras}</details>`;
  const venue = `<div class="location-tools">
    ${input("Location for new meals", "defaultVenue", venues.length === 1 ? venues[0] : travel ? "" : "Club", 100)}
    <details><summary>Apply location to selected meals</summary><div class="pack">
      ${labels.map((name, k) => checkbox(name, "applyVenue" + k, k < (travel ? 4 : 3))).join("")}</div>
      <button type="button" data-apply-location>Apply location</button>
    </details><small role="status"></small></div>`;
  return form(values.length ? "Edit day" : "Plan day", showDate(date),
    scheduleWarning({ data, date, schedule }, false) +
    hint((travel ? "Travel · Check pickup points, dinner and extra snacks." : "Home · Breakfast, lunch and snack. Dinner is optional.") +
      " Leave a new meal blank to skip it.") +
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
  const { timing, load, current } = scheduleChanges(data, date, schedule);
  const title = d => [...new Set([d.c, level(d)])].filter(k => k >= 0).map(levelTitle).join(" · ") || "No day type";
  const existing = data.d[date];
  return `<section class="time-warning"><b>Schedule changed · ${load ? "Review day type and message" : "Check meal times"}</b>
    ${timing ? `<small>Previous · ${activity(existing.reviewed || data.p[date])}</small><small>New schedule · ${activity(current)}</small>` : ""}
    ${load ? `<small>Menu · ${title(existing)} → Schedule · ${title(current)}</small>` : ""}
    ${actions ? `<div class="pack">${load ? button("Use schedule", "useSchedule") : ""}
      ${timing ? button("Edit times", "editDay") : ""}
      ${button(load ? timing ? "Keep times & message" : "Keep current message" : "Keep meal times", "keepTimes", "", "ghost")}</div>` : ""}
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
    if (tags.length || after.a[0] || before?.a?.[0]) changes.push(`<div class="share-change share-note"><b>Why today?</b>
      ${tags.join(" · ")}<div>${clean(after.a[0] || (before?.a?.[0] ? "Message removed" : ""))}</div><small>${clean(after.a[1])}</small></div>`);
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
    return `<div class="publish-choice" data-meals="${Object.keys(draft.m).length}">
      ${checkbox(showDate(iso) + (before ? " · Update" : " · New menu"), "publish" + iso, !timing && (temp.selection?.["publish" + iso] ?? true))}
      ${timing ? scheduleWarning({ data, date: iso, schedule }, false) + hint("Check the schedule before selecting this day.") : ""}
      ${updates(before, draft)}${planImpact(data, iso, draft)}
    </div>`;
  });
  const removed = single ? [] : withdrawals(ctx);
  const pending = removed.length ? notice("Still visible to players. Open each day to unpublish." +
    removed.map(iso => button(shortDate(iso), "orderDay", iso, "ghost")).join(""), "warn") : "";
  const focus = focusInfo(data, date);
  const topic = focus.edited ? `<div class="publish-choice">${checkbox("Weekly focus", "shareFocus", temp.selection?.shareFocus ?? !single)}
    <div class="share-change">${clean(focus.draft?.[0] || "Remove weekly focus")}
    ${focus.draft?.[1] ? hint(clean(focus.draft[1])) : ""}</div></div>` : "";
  const toggle = single ? "" : button(temp.all ? "Changes only" : "Show full week", "weekShare", temp.all ? "" : "all", "ghost");
  if (ctx.view === "weekCheck") {
    return form("Review week", weekName(date),
      '<strong role="status" class="nw-total"></strong>' +
      hint("Only checked changes reach the player app. Other changes stay in drafts. No catering orders will be sent.") +
      pending + (choices.join("") + topic || hint("No new menus to share this week.")),
      dates.length || focus.edited ? "Share with team" : "", "publishWeek", "", "weekBack");
  }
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
    const label = orderSummary(meals);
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

export function orderSummary(meals) {
  const review = meals.filter(m => m[4] === 2).length;
  const pending = meals.filter(m => m[4] === 0).length;
  return [review && review + " to review", pending && pending + " to order"].filter(Boolean).join(" · ") || "Ordered";
}
