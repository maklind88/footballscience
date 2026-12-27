import { dateLabel } from "./performance-overview.mjs";
import { renderGpsRange } from "./performance-gps-range.mjs";

function periodTitle({ from, through }, range) {
  if (range === "season") return "Calendar year " + from.slice(0, 4);
  const start = { day: "numeric" };
  if (from.slice(0, 7) !== through.slice(0, 7)) start.month = "short";
  if (from.slice(0, 4) !== through.slice(0, 4)) start.year = "numeric";
  return dateLabel(from, start) + " – " + dateLabel(through, { day: "numeric", month: "long", year: "numeric" });
}

function periodControls(ctx, action) {
  const periods = ["7", "14", "28", "season"].map(value =>
    action(ctx.escape, "range", value, value === "season" ? "Season" : value + " days", ` aria-pressed="${ctx.range === value}"`));
  return `<header class="pr-analysis-header">
    <h2>${periodTitle(ctx.summary, ctx.range)}</h2>
    <div class="pr-segment" role="group" aria-label="Date range">${periods.join("")}</div>
  </header>`;
}

function latestGps(ctx, action) {
  const { search, searchEnd } = ctx.measuredRange;
  if (search === "loading") return '<p role="status">Looking for the latest GPS week…</p>';
  if (search === "empty") {
    const end = dateLabel(searchEnd, { day: "numeric", month: "short", year: "numeric" });
    return `<p role="status">No linked GPS in the last 365 days through ${end}.</p>`;
  }
  const error = search === "unavailable";
  return `${error ? '<p role="status">Could not check earlier weeks.</p>' : ""}
    ${action(ctx.escape, "latest-gps", "", error ? "Try again" : "Find latest GPS week",
    ' class="pr-analysis-find" title="Search up to 365 days back from this period, through today at the latest"')}`;
}

function emptyPeriod(ctx, action) {
  const { measuredRange: gps, summary, escape } = ctx;
  const scheduled = summary.scheduled.length > 0;
  if (gps?.status === "loading") return '<p role="status">Loading GPS…</p>';
  if (gps?.status === "unavailable") return `<h3>GPS temporarily unavailable</h3>
    ${action(escape, "gps-range-retry", "", "Try again", ' class="pr-link"')}`;
  if (gps?.status === "not-connected") return "<h3>GPS is not connected for this team</h3>";
  if (!gps && scheduled) return "";
  if (!ctx.canRead("schedule")) return "<h3>Schedule access required</h3>";
  const heading = scheduled ? "No verified GPS for these sessions" : "No sessions in this period";
  const description = !gps || gps.search ? "" : scheduled ? "Select a date to see the day plan."
    : summary.previous || summary.next ? "Choose a nearby session or look back up to 365 days for GPS."
    : "Look back up to 365 days for GPS.";
  return `<h3>${heading}</h3>${description ? `<p>${description}</p>` : ""}
    ${gps?.status === "ready" ? latestGps(ctx, action) : ""}`;
}

const typeNames = { training: "Training", recovery: "Recovery", match: "Match" };

function nearby(ctx, action) {
  const { summary, escape } = ctx;
  const rows = [["Previous session", summary.previous], ["Next session", summary.next]]
    .filter(([, event]) => event)
    .map(([label, event]) => {
      const options = { day: "numeric", month: "short", weekday: "short" };
      if (event.date.slice(0, 4) !== ctx.date.slice(0, 4)) options.year = "numeric";
      return action(escape, "analysis-date", event.date,
        `<span><small>${label}</small><strong>${escape(event.title || typeNames[event.type])}</strong></span>
          <time datetime="${event.date}">${dateLabel(event.date, options)}</time><span aria-hidden="true">›</span>`);
    });
  return rows.length ? `<nav class="pr-analysis-near" aria-label="Nearby sessions">${rows.join("")}</nav>` : "";
}

function sessionDay(ctx, action, date, events, plan) {
  const { escape, loadPlanningEnabled } = ctx;
  const duration = plan?.minutes == null ? "" : `<span>${plan.minutes} min</span>${plan.hasUntimedBlocks ? " timed" : " planned"}`;
  const day = action(escape, "day", date, `<time datetime="${date}">${dateLabel(date)}</time> ${duration}`,
    ' class="pr-analysis-day" title="Open day plan"');
  const rows = events.map(event => {
    const name = escape(event.title || typeNames[event.type]);
    const compare = loadPlanningEnabled ? action(escape, "open-compare", event.id, 'Compare <span aria-hidden="true">›</span>',
      ` class="pr-link" data-pr-date="${date}" aria-label="Compare session · ${name} · ${dateLabel(date)} ${escape(event.time || "")}"`) : "";
    return `<div><span>${name} ${event.time ? `<small>${escape(event.time)}</small>` : ""}</span>${compare}</div>`;
  });
  return `<li>${day}${rows.join("")}</li>`;
}

function sessions(ctx, action) {
  const { scheduled, plans, minutes, matches, trainings } = ctx.summary;
  const byDate = new Map();
  for (const event of scheduled) {
    if (!byDate.has(event.date)) byDate.set(event.date, []);
    byDate.get(event.date).push(event);
  }
  const recovery = scheduled.length - matches - trainings;
  const totals = [
    trainings && trainings + (trainings === 1 ? " training session" : " training sessions"), recovery && recovery + " recovery",
    matches && matches + (matches === 1 ? " match" : " matches"),
    minutes != null && minutes + (plans.some(item => item.plan.hasUntimedBlocks) ? " timed min" : " min planned"),
  ].filter(Boolean);
  const saved = new Map(plans.map(item => [item.date, item.plan]));
  const dates = [...byDate.keys()].reverse();
  // Show the days nearest the selected date first, even when the full year is open.
  const ordered = dates.sort((a, b) => Math.abs(Date.parse(a) - Date.parse(ctx.date)) - Math.abs(Date.parse(b) - Date.parse(ctx.date)));
  const days = values => `<ul>${values.map(date => sessionDay(ctx, action, date, byDate.get(date), saved.get(date))).join("")}</ul>`;
  return `<section class="pr-analysis-sessions" aria-label="Scheduled sessions">
    <h3>Sessions</h3><p>${totals.join(" · ")}</p>
    ${days(ordered.slice(0, 5))}
    ${ordered.length > 5 ? `<details><summary>${ordered.length - 5} more days</summary>${days(ordered.slice(5))}</details>` : ""}
  </section>`;
}

function reviewPlans({ summary: { detached }, escape }, action) {
  if (!detached.length) return "";
  return `<details class="pr-analysis-review">
    <summary>${detached.length} ${detached.length === 1 ? "day" : "days"} with plans outside the schedule</summary>
    <p>These blocks have no matching training or recovery session. They are excluded from planned minutes.</p>
    ${detached.map(({date, plan}) => action(escape, "quality-day", date,
      dateLabel(date) + (plan.minutes === null ? "" : " · " + plan.minutes + " min") + " ›", ' class="pr-link"')).join("")}
  </details>`;
}

export function renderAnalysis(ctx, action) {
  const { measuredRange: gps, summary } = ctx;
  const hasGps = gps?.status === "ready" && gps.all.activities > 0;
  const main = hasGps ? renderGpsRange(gps, summary, ctx.trend, ctx.loadPlanningEnabled) : emptyPeriod(ctx, action);
  const schedule = summary.scheduled.length ? sessions(ctx, action) : nearby(ctx, action);
  return `<section class="pr-panel pr-analysis">
    ${periodControls(ctx, action)}
    <div class="pr-analysis-body">
      ${main ? `<div class="${hasGps ? "pr-analysis-load" : "pr-analysis-empty"}">${main}</div>` : ""}
      ${schedule}
    </div>
    ${reviewPlans(ctx, action)}
  </section>`;
}
