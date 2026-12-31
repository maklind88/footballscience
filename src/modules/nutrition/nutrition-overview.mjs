import { button, clean, icon, tag } from "./nutrition-renderer.mjs";
import { weekDays, weekName, shortDate } from "./nutrition-dates.mjs";
import { openRequests, record, labels, scheduleChanged } from "./nutrition-state.mjs";

export function conversations({ roster, data }) {
  const players = new Map(roster.map(p => [p.id, p]));
  return Object.entries(data.plans).flatMap(([key, plan]) => {
    const player = players.get(key.slice(0, -11)), latest = plan.chat?.at(-1);
    const open = openRequests(plan);
    const waiting = !!open.length || latest?.type === "Question";
    return player && latest ? [{ key, player, latest, waiting, open }] : [];
  }).sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.latest.n.localeCompare(a.latest.n));
}

function queue({ data, date, roster, schedule, today }) {
  const rows = [];
  for (const iso of weekDays(date)) {
    if (scheduleChanged(data, iso, schedule)) {
      rows.push(["Schedule changed", shortDate(iso) + " · Check meal times", "date", iso]);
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

function ribbon(ctx, rows, messages) {
  const days = weekDays(ctx.date);
  const published = days.filter(date => ctx.data.p[date]).length;
  const todo = days.flatMap(date => Object.values(ctx.data.d[date]?.m || {})).filter(m => !m[4]).length;
  const metric = (symbol, name, count, act, key = "", scope = "") => button(
    `<span class="n-symbol">${icon(symbol)}</span><span><b>${count}</b><small>${name}${scope ? " · " + scope : ""}</small></span>${icon("right")}`,
    act, key, "n-metric", `aria-label="${name} · ${count}"` + (scope ? ` aria-description="${scope}"` : ""));
  const first = days[0].slice(0, 4), last = days.at(-1).slice(0, 4);
  const period = weekName(ctx.date) + " · " + (first === last ? first : first + "/" + last.slice(2));
  return `<div class="n-metrics" role="group" aria-label="Week of ${shortDate(days[0])}">
    <div class="n-scope"><small>Selected week</small><b>${period}</b></div>
    ${metric("done", "Published", published + " / 7", "weekShare", "all")}
    ${metric("orders", "To order", todo, "catering", "todo")}
    ${metric("reload", "Needs review", rows.length, "checks")}
    ${metric("chat", "Messages", messages.filter(m => m.waiting).length, "inbox", "", "All weeks")}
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
  if (view === "inbox") {
    const html = conversations(ctx).map(({ player, latest, waiting, open, key }) => button(
      `<span><b>${clean(player.name)}</b><small>${shortDate(latest.n)} · ${latest.type} · ${clean(latest.text)}</small></span>
       ${open.length ? tag(open.length + " open", "wait") : waiting ? tag("To reply", "wait") : tag(latest.type === "Reply" ? "Replied" : "Resolved", "shared")}${icon("right")}`, "thread", key, "n-thread")).join("");
    return list("Messages", "Private conversations · All weeks", html, "No private messages yet.");
  }
  if (view === "checks") {
    const html = queue(ctx).map(([name, detail, act, key]) => button(
      `<span><b>${clean(name)}</b><small>${clean(detail)}</small></span>${icon("right")}`, act, key, "n-thread")).join("");
    return list("Needs review", weekName(ctx.date) + " · Orders, schedule and personal plans", html, "You’re up to date.");
  }
  return tab === "calendar" && !view ? ribbon(ctx, queue(ctx), conversations(ctx)) : "";
}

export function overviewAction(ctx, action, key) {
  if (["inbox", "checks"].includes(action)) return { view: action };
  if (action === "thread") {
    const thread = conversations(ctx).find(row => row.key === key);
    if (thread) return { tab: "plans", player: thread.player, view: "chat", date: thread.latest.n };
  }
  if (action === "checkProfile" || action === "checkPlayer") {
    const profile = action === "checkProfile";
    const player = ctx.roster.find(row => row.id === (profile ? key : key.slice(0, -11)));
    if (player) return { tab: "plans", player, date: profile ? ctx.date : key.slice(-10), view: profile ? "profile" : "review" };
  }
}
