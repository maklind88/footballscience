import { button, clean, icon } from "./nutrition-renderer.mjs";
import { weekDays, weekName, shortDate } from "./nutrition-dates.mjs";
import { changed, record, labels, scheduleChanged, hasMeals } from "./nutrition-state.mjs";
import { focusInfo } from "./nutrition-review.mjs";
import { scheduled } from "./nutrition-week-model.mjs";

export function weekButton({ date, data }) {
  const edit = weekDays(date).some(iso => hasMeals(data.d[iso]));
  return button(icon(edit ? "calendar" : "add") + (edit ? "Edit week" : "Plan week"), "planWeek", "", "inline primary",
    `aria-description="${weekName(date)}" title="${weekName(date)}"`);
}

export function plannerAction(ctx, updatesOnly = false) {
  const { date, data, schedule } = ctx;
  const days = weekDays(date);
  const needsCheck = days.find(iso => scheduleChanged(data, iso, schedule));
  const pending = days.filter(iso => changed(data, iso, schedule));
  const publishing = pending.some(iso => hasMeals(data.d[iso])) || focusInfo(data, date).edited;
  const planned = days.filter(iso => hasMeals(data.d[iso]));
  if (needsCheck) return button(icon("reload") + "Review changes", "checks", "", "inline primary");
  if (publishing) return button(icon("share") + "Share changes", "weekShare", "", "inline");
  if (pending.length) return button("Review removals", "weekShare", "", "inline");
  const unplanned = days.filter(iso => !hasMeals(data.d[iso]) && scheduled(schedule(iso) || {}));
  if (!planned.length || unplanned.length) {
    return updatesOnly ? "" : weekButton(ctx);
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
  const pending = days.filter(iso => changed(ctx.data, iso, ctx.schedule)).length;
  if (!published && !pending && !rows.length && !focusInfo(ctx.data, ctx.date).edited) return "";
  const missing = days.filter(iso => !hasMeals(ctx.data.d[iso]) && scheduled(ctx.schedule(iso) || {}));
  const summary = pending ? `<span class="n-pending">${pending} ${pending === 1 ? "day" : "days"} with unshared changes</span>` :
    focusInfo(ctx.data, ctx.date).edited ? "Weekly focus · Draft" :
    missing.length ? missing.length + (missing.length === 1 ? " scheduled day without meals" : " scheduled days without meals") :
    published ? "" : "No club meals planned this week";
  return `<div class="n-metrics" role="group" aria-label="Weekly summary starting ${shortDate(days[0])}">
    ${ctx.format !== "month" && summary ? `<div class="n-scope">${summary}</div>` : ""}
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
