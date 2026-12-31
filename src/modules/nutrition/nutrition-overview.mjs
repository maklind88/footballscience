import { button, clean, icon } from "./nutrition-renderer.mjs";
import { weekDays, weekName, shortDate } from "./nutrition-dates.mjs";
import { changed, record, labels, scheduleChanged, hasMeals } from "./nutrition-state.mjs";
import { focusInfo } from "./nutrition-review.mjs";

export function plannerAction(ctx) {
  const { date, data, schedule } = ctx;
  const days = weekDays(date);
  const needsCheck = days.find(iso => scheduleChanged(data, iso, schedule));
  const pending = days.filter(iso => changed(data, iso, schedule));
  const publishing = pending.some(iso => hasMeals(data.d[iso])) || focusInfo(data, date).edited;
  const planned = days.filter(iso => hasMeals(data.d[iso]));
  if (needsCheck) return button(icon("reload") + "Review changes", "checks", "", "inline primary");
  if (publishing) return button(icon("share") + "Share changes", "weekShare", "", "inline primary");
  if (pending.length) return button("Review removals", "weekShare", "", "inline");
  const unplanned = days.filter(iso => !hasMeals(data.d[iso]) && schedule(iso)?.activity && schedule(iso)?.extra !== 8);
  if (!planned.length || unplanned.length) {
    const first = unplanned.includes(date) ? date : unplanned[0] || date;
    return button(icon("add") + (planned.length ? "Continue planning" : "Plan week"), "editDay", first, "inline primary");
  }
  return button(icon("done") + "Week shared", "weekShare", "all", "inline week-shared");
}

function queue({ data, date, roster, schedule, today }) {
  const rows = [];
  for (const iso of weekDays(date)) {
    if (scheduleChanged(data, iso, schedule)) {
      rows.push(["Schedule changed", shortDate(iso) + " · Check day type, message and times", "date", iso]);
    }
    for (const [slot, meal] of Object.entries(data.d[iso]?.m || {})) {
      if (meal[4] === 2) rows.push([meal[2], shortDate(iso) + " · Review " + labels[slot].toLowerCase() + " order", "catering", iso + "/" + slot]);
    }
    for (const player of roster) {
      if (record(data, player.id, iso)?.alerts?.includes(iso)) {
        rows.push([player.name, shortDate(iso) + " · Check personal meals", "checkPlayer", player.id + "/" + iso]);
      }
    }
  }
  for (const player of roster) {
    const review = data.profiles?.[player.id]?.review;
    if (review && review <= today) rows.push([player.name, "Profile review due · " + shortDate(review), "checkProfile", player.id]);
  }
  return rows;
}

function ribbon(ctx, rows) {
  const days = weekDays(ctx.date);
  const published = days.filter(date => ctx.data.p[date]).length;
  const todo = days.flatMap(date => Object.values(ctx.data.d[date]?.m || {})).filter(m => !m[4]).length;
  const metric = (symbol, name, count, act, key = "") => button(
    `<span class="n-symbol">${icon(symbol)}</span><b>${count}</b><small>${name}</small>${icon("right")}`,
    act, key, "n-metric" + (count ? "" : " is-clear"), `aria-label="${name} · ${count}"`);
  const first = days[0].slice(0, 4), last = days.at(-1).slice(0, 4);
  const period = weekName(ctx.date) + " · " + (first === last ? first : first + "/" + last.slice(2));
  const pending = days.filter(iso => changed(ctx.data, iso, ctx.schedule)).length;
  const missing = days.filter(iso => !hasMeals(ctx.data.d[iso]) && ctx.schedule(iso)?.activity && ctx.schedule(iso)?.extra !== 8);
  const summary = pending ? `<span class="n-pending">${pending} ${pending === 1 ? "day" : "days"} with unshared changes</span>` :
    focusInfo(ctx.data, ctx.date).edited ? "Weekly focus · Draft" :
    missing.length ? missing.length + (missing.length === 1 ? " scheduled day without meals" : " scheduled days without meals") :
    published ? period : "No club meals planned this week";
  const scope = ctx.format === "month" ? `<small>Week of</small><b>${period}</b>` : summary;
  return `<div class="n-metrics" role="group" aria-label="Week of ${shortDate(days[0])}">
    <div class="n-scope">${scope}</div>
    ${metric("done", published === 1 ? "Day shared" : "Days shared", published, "weekShare", "all")}
    ${metric("orders", "To order", todo, "catering", "todo")}
    ${metric("reload", "Needs review", rows.length, "checks")}
  </div>`;
}

function list(title, detail, html, empty) {
  return `<div class="nx n-queue"><div class="pack">
    ${button(icon("left"), "close", "", "arrow", 'aria-label="Back"')}
    <div><h2>${title}</h2><small>${detail}</small></div></div>
    ${html || `<p class="emptymsg">${empty}</p>`}</div>`;
}

export function overview(ctx) {
  const { tab, view } = ctx;
  if (view === "checks") {
    const html = queue(ctx).map(([name, detail, act, key]) => button(
      `<span><b>${clean(name)}</b><small>${clean(detail)}</small></span>${icon("right")}`, act, key, "n-thread")).join("");
    return list("Needs review", weekName(ctx.date) + " · Orders, schedule and personal plans", html, "You’re up to date.");
  }
  return tab === "calendar" && !view ? ribbon(ctx, queue(ctx)) : "";
}

export function overviewAction(ctx, action, key) {
  if (action === "checks") return { view: action };
  if (action === "checkProfile" || action === "checkPlayer") {
    const profile = action === "checkProfile";
    const player = ctx.roster.find(row => row.id === (profile ? key : key.slice(0, -11)));
    if (player) return { tab: "plans", player, date: profile ? ctx.date : key.slice(-10), view: profile ? "profile" : "review" };
  }
}
