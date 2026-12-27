import { dateLabel } from "./performance-overview.mjs";
import { loadMetrics, formatLoad, summarizeLoadTargets } from "./performance-load-plan.mjs";
import { createSessionComparison } from "./performance-session-review-data.mjs";
import { deltaText, gpsSummaryMetrics, formatGpsValue } from "./performance-week-gps.mjs";

const mean = (values) => (values.length ? values.reduce((total, n) => total + n, 0) / values.length : null);

function activityAction({ escape }, activity, key, label) {
  return `<button type="button" data-pr-action="${key}" data-pr-value="${escape(activity.id)}"
    data-pr-date="${activity.date}">${label}</button>`;
}

function sessionMetrics({ planning, today }, activity) {
  const { teamPlayers, draft, gps } = planning;
  const metrics = loadMetrics.map((metric) => {
    const summary = createSessionComparison(teamPlayers, activity.id, metric, draft.getTargets, gps);
    const measured = summary.rows.map((row) => row.actual).filter(Number.isFinite);
    const targets = summary.rows.map((row) => row.plan).filter(Number.isFinite);
    const held = summary.rows.filter((row) => row.status === "Zones unconfirmed").length;
    return { metric, summary, measured, targets, held };
  });
  const hasGps = metrics.some(({ measured }) => measured.length);
  const hasPlan = metrics.some(({ targets }) => targets.length);
  const locked = metrics.some(({ held }) => held);
  const figures = metrics.map(({ metric, summary, measured, targets, held }) => {
    const useGps = measured.length > 0;
    const values = useGps ? measured : targets;
    const count = values.length;
    const value = count ? `${formatLoad(mean(values), metric)} <small>${metric.unit}</small>` : "—";
    const coverage = count
      ? `${count} of ${teamPlayers.length} ${useGps ? "measured" : "planned"}`
      : held
        ? `${held} on hold`
        : hasGps
          ? "No reading"
          : "No target";
    const pair = summary.count
      ? `<span>${deltaText(summary.actual, summary.plan, metric)} vs plan</span>
      <small>${formatGpsValue(summary.actual, metric)} / ${formatGpsValue(summary.plan, metric)} · ${summary.count} paired</small>`
      : "";
    const target =
      useGps && targets.length && !summary.count
        ? `<small>Plan ${formatGpsValue(mean(targets), metric)} · ${targets.length} unpaired</small>`
        : "";
    return `<div><dt>${metric.short}${!useGps && count && hasGps ? " · Plan" : ""}</dt><dd>${value}</dd><dd>${coverage}${count===1 && teamPlayers.length>1?" · individual":""}</dd>
      ${held && count ? `<small>${held} on hold</small>` : ""}${pair || target}</div>`;
  });
  const noGps =
    gps.status === "unavailable"
      ? "GPS temporarily unavailable"
      : gps.status === "ready"
        ? "No verified GPS measurements"
        : "GPS not connected";
  const note = [!hasGps && activity.date <= today ? noGps : "", !hasPlan ? "No player targets set" : ""].filter(Boolean).join(" · ");
  return {
    hasPlan, hasGps,
    html: `${
      hasPlan || hasGps
        ? `<div class="pr-reading"><h3>${hasGps ? "Session GPS" : "Session targets"} <span>Average per player · counts per measure</span></h3>
    <dl>${figures.join("")}</dl></div>`
        : ""
    }
    ${note ? `<p class="pr-day-note">${note}</p>` : ""}
    ${locked ? `<p class="pr-zone-link">${metrics.filter(item => item.held).map(item => item.metric.short).join(" &amp; ")} · Speed thresholds in km/h unconfirmed.
      <button class="pr-link" type="button" data-pr-action="view" data-pr-value="data">Review source distances ›</button></p>` : ""}`,
  };
}

export function renderDayLoad(ctx) {
  const { planning, escape } = ctx;
  const {
    review: { activity, day },
  } = planning;
  if (!activity) return "";
  const metrics = sessionMetrics(ctx, activity);
  const sessions =
    day.activities.length > 1
      ? `<div class="pr-day-options" role="group" aria-label="Sessions on selected day">
    ${day.activities
      .map(
        (item) => `<button type="button" data-pr-action="overview-activity" data-pr-value="${escape(item.id)}"
      data-pr-focus="session:${escape(item.id)}" aria-pressed="${item.id === activity.id}">${escape([item.time, item.title || item.type].filter(Boolean).join(" · "))}</button>`,
      )
      .join("")}</div>`
      : "";
  const canPlan = planning.canEdit && planning.teamPlayers.length && planning.editableActivity(activity.id);
  const edit = canPlan ? activityAction(ctx, activity, "open-targets", metrics.hasPlan ? "Edit targets" : "Set targets") : "";
  return `${sessions}${metrics.html}
    <div class="pr-day-actions">
      ${edit}
      ${activityAction(ctx, activity, "open-compare", "Compare")}
    </div>`;
}

// A player counts once per metric and day, including on double-session days.
// Show the denominators separately. Only the session-level matched rows produce deltas.
function dailyValues(day, planning) {
  const { teamPlayers, draft, gps } = planning;
  const summaries = (get) =>
    teamPlayers.map((player) => summarizeLoadTargets(day.activities.map((activity) => get(player.id, activity.id))));
  const plans = summaries(draft.getTargets);
  const readings = summaries((player, activity) => gpsSummaryMetrics(gps.getActual(player, activity)));
  return loadMetrics.map(({ key }) => {
    const planned = plans.map((row) => row[key].total).filter(Number.isFinite);
    const measured = readings.map((row) => row[key].total).filter(Number.isFinite);
    return { plan: mean(planned), gps: mean(measured), planned: planned.length, measured: measured.length };
  });
}

export function renderWeekPlot({ planning, date, escape, overviewMetric }) {
  const { days } = planning;
  const week = days.map((day) => dailyValues(day, planning));
  const metrics = loadMetrics.filter((_, i) => week.some((row) => row[i].planned || row[i].measured));
  const metric = metrics.find((item) => item.key === overviewMetric) || metrics[0];
  const series = days.map((day, i) => (metric ? week[i][loadMetrics.indexOf(metric)] : { plan: day.plan?.minutes }));
  const max = Math.max(0, ...series.flatMap((row) => [row.plan, row.gps]).filter(Number.isFinite));
  const known = series.filter((row) => Number.isFinite(row.plan) || Number.isFinite(row.gps)).length;
  const chart = known > 1 || (known === 1 && Boolean(metric));
  const format = (value) => (metric ? formatGpsValue(value, metric) : `${value} min`);
  const bar = (key, value) =>
    Number.isFinite(value) && value > 0 ? `<i class="pr-column-${key}" style="height:${max ? (100 * value) / max : 0}%"></i>` : "";
  const selected = series[days.findIndex((day) => day.date === date)];
  const describe = (label, value, count) =>
    Number.isFinite(value)
      ? `${label} ${format(value)}${count ? " · " + count + (count === 1 ? " player" : " players") : ""}`
      : "";
  const caption = ({ plan, gps, planned, measured }) =>
    [describe("Plan", plan, planned), describe("GPS", gps, measured)].filter(Boolean).join(" / ");
  const columns = days.map((day, index) => {
    const { plan, gps, planned, measured } = series[index];
    const sample = metric && planned !== measured && planned && measured ? `Plan ${planned} · GPS ${measured}` : "";
    const label = [dateLabel(day.date), ...day.activities.map((a) => a.title || a.type), caption(series[index])]
      .filter(Boolean)
      .join(", ");
    const value = gps ?? plan;
    const number = Number.isFinite(value) ? (metric ? formatLoad(value, metric) : value) : "";
    return `<button type="button" data-pr-action="day" data-pr-value="${day.date}" data-pr-focus="day:${day.date}" aria-pressed="${day.date === date}"
      aria-label="${escape(label)}" title="${escape(label)}">
      ${known ? `<span class="pr-day-amount" data-measured="${Number.isFinite(gps)}">${number}${sample?`<small class="pr-plot-n">${sample}</small>`:""}</span>` : ""}
      ${chart ? `<span class="pr-day-bars">${bar("plan", plan)}${bar("gps", gps)}</span>` : ""}
      <span class="pr-day-weekday">${dateLabel(day.date, { weekday: "short" })}</span><b>${dateLabel(day.date, { day: "numeric" })}</b>
      <small>${day.activities.some((a) => a.type === "match") ? "Match" : escape(day.matchContext || (day.activities.length ? "Session" : ""))}</small>
    </button>`;
  });
  return `<section class="pr-week-plot">
    <header><h3>${dateLabel(days[0].date)} – ${dateLabel(days.at(-1).date)}</h3>
      <div class="pr-day-options">${metrics.map((m) => `<button type="button" aria-pressed="${metric === m}" data-pr-action="overview-metric" data-pr-focus="chart:${m.key}" data-pr-value="${m.key}">${m.short}</button>`).join("")}</div>
    </header>
    ${metric ? `<div class="pr-day-key">Daily average · ${metric.unit} · incl. matches <span>Plan</span><span>GPS</span></div>` : known ? '<div class="pr-day-key">Planned block minutes</div>' : ""}
    <div role="group" aria-label="Select day" class="pr-day-chart">${columns.join("")}</div>
    <footer>${metric && selected && caption(selected) ? `<span>${dateLabel(date)} · ${caption(selected)}</span>` : ""}<button type="button" data-pr-action="view" data-pr-value="balance">Week balance</button></footer>
  </section>`;
}
