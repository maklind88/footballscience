import { dateLabel } from "./performance-overview.mjs";

const types = new Set(["training", "recovery", "match"]);

// Use the confirmed plan for this week and the existing Schedule snapshot after Sunday.
// Navigation is by date so a day with multiple sessions never opens an arbitrary target editor.
function nextDays({ planning, sources, date }) {
  const byDate = new Map();
  const end = planning.days.at(-1).date;
  const add = event => {
    if (event.date <= date || !types.has(event.type) || event.cancelled || event.canceled ||
      ["cancelled", "canceled"].includes(event.status)) return;
    const group = byDate.get(event.date) || [];
    group.push(event);
    byDate.set(event.date, group);
  };
  for (const day of planning.days) day.activities.forEach(add);
  for (const event of sources.events) if (event.date > end) add(event);
  return [...byDate.keys()].sort().slice(0, 3).map(date => ({
    date, events: byDate.get(date).sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99")),
  }));
}

function dateRow({ date, events }, ctx) {
  const { escape, sources } = ctx;
  const period = sources.getPeriodization(date);
  const focus = [period.matchDay, period.physicalLoad].filter(value => value && value !== "—").join(" · ");
  const year = date.slice(0, 4) === ctx.date.slice(0, 4) ? {} : { year: "numeric" };
  const title = events.map(event => event.title || (event.type === "match" ? "Match" :
    event.type === "recovery" ? "Recovery" : "Training")).join(" · ");
  const time = events.length > 1 ? `${events.length} sessions` : events[0].time || "";
  return `<button type="button" data-pr-action="day" data-pr-value="${date}" data-pr-focus="day:${date}">
    <time datetime="${date}"><span>${dateLabel(date, { weekday: "short" })}</span>
      ${dateLabel(date, { day: "numeric", month: "short", ...year })}</time>
    <span><strong>${escape(title)}</strong>${focus ? `<small>${escape(focus)}</small>` : ""}</span>
    <span>${escape(time)}</span><span aria-hidden="true">›</span>
  </button>`;
}

export function renderAgenda(ctx) {
  if (!ctx.canRead("schedule")) return "";
  const days = nextDays(ctx);
  if (!days.length) return "";
  return `<section class="pr-agenda" aria-label="Upcoming sessions">
    <header><h3>Coming up</h3></header>
    ${days.map(day => dateRow(day, ctx)).join("")}
  </section>`;
}

export function renderDayHeading(ctx, day, activity, sessionCount) {
  const { date, planning, escape, canRead } = ctx;
  const ready = planning?.phase === "ready";
  const dayLabel = dateLabel(date, {weekday: "long", day: "numeric", month: "long"});
  const minutes = day.plan?.minutes;
  const matchDay = day.matchContext || day.matchDay;
  const info = [activity?.time, day.physicalLoad,
    minutes != null ? `${minutes} min planned${day.plan.hasUntimedBlocks ? " (timed blocks)" : ""}${sessionCount > 1 ? " (day)" : ""}` : ""
  ].filter(value => value && value !== "—");
  const scheduled = day.events.some(event => types.has(event.type));
  const rest = !ready ? "" : scheduled ? "No verified session for this date"
    : "No training or match scheduled";
  const action = activity ? `<button type="button" class="pr-link" data-pr-action="view" data-pr-value="session">Session details</button>
      <button type="button" class="pr-start" data-pr-action="open-review" data-pr-date="${date}" data-pr-value="${escape(activity.id)}">Review players</button>`
    : canRead("schedule") ? `<button type="button" class="pr-link" data-pr-action="source" data-pr-date="${date}" data-pr-value="schedule">Open Schedule <span aria-hidden="true">↗</span></button>` : "";
  return `<header class="pr-brief-head"><div>
    ${activity ? `<p><time datetime="${date}">${dayLabel}</time>${matchDay && matchDay !== "—" ? `<span>${escape(matchDay)}</span>` : ""}</p>` : ""}
    <h2>${escape(activity ? activity.title || activity.type : dayLabel)}</h2>
    ${activity && info.length ? `<div class="pr-session-plan">${escape(info.join(" · "))}</div>` : ""}
    ${!activity && rest ? `<p>${rest}</p>` : ""}
    ${ready && planning.gps.sample ? "<small>Example GPS data</small>" : ""}
  </div><div class="pr-session-info">${action}</div></header>`;
}
