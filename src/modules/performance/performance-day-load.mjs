import { dateLabel } from "./performance-overview.mjs";
import { loadMetrics, formatLoad, summarizeLoadTargets } from "./performance-load-plan.mjs";
import { createSessionComparison } from "./performance-session-review-data.mjs";
import { deltaText, gpsSummaryMetrics, formatGpsValue } from "./performance-week-gps.mjs";

const mean = (values) => (values.length ? values.reduce((total, n) => total + n, 0) / values.length : null);

function activityAction({ escape }, activity, key, label) {
  return `<button type="button" data-pr-action="${key}" data-pr-value="${escape(activity.id)}"
    data-pr-date="${activity.date}">${label}</button>`;
}

// Additional GPS measures keep their own sample sizes. A recorded zero is a reading.
function otherMeasures(records) {
  return [["GPS time", "sessionDurationMinutes", "min"], ["HML", "hml", "m"], ["Top speed", "maxSpeed", "km/h"],
    ["Accelerations", "accelerations", ""], ["Decelerations", "decelerations", ""]].flatMap(([label, key, unit]) => {
    const values = records.map(row => key === "sessionDurationMinutes" ? row[key] : row.metrics?.[key]).filter(Number.isFinite);
    return values.length ? [{ label, value: Number(mean(values).toFixed(1)), unit, count: values.length }] : [];
  });
}

function moreMeasures(measures) {
  if (!measures.length) return "";
  const rows = measures.map(({label, value, unit, count}) =>
    `<div><dt>${label}</dt><dd>${value} ${unit} <small>· ${count} ${count === 1 ? "player" : "players"}</small></dd></div>`);
  return `<details class="pr-other-gps"><summary>GPS averages · ${rows.length} more ${rows.length === 1 ? "measure" : "measures"}</summary>
    <dl class="pr-brief-extras">${rows.join("")}</dl></details>`;
}

export function extraAverages(records) {
  return moreMeasures(otherMeasures(records));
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
  const extras = otherMeasures(teamPlayers.map(p => gps.getActual(p.id, activity.id)).filter(Boolean));
  const hasGps = extras.length > 0 || metrics.some(({ measured }) => measured.length);
  const hasPlan = metrics.some(({ targets }) => targets.length);
  const locked = metrics.filter(({ held }) => held);
  const available = metrics.filter(item => item.measured.length || item.targets.length);
  const figures = available.map(({ metric, summary, measured, targets }) => {
    const useGps = measured.length > 0;
    const values = useGps ? measured : targets;
    const count = values.length;
    const value = `${formatLoad(mean(values), metric)} <small>${metric.unit}</small>`;
    const coverage = `${count} of ${teamPlayers.length} ${useGps ? "measured" : "planned"}`;
    const pair = summary.count
      ? `<span>${deltaText(summary.actual, summary.plan, metric)} vs plan</span>
      <small>${formatGpsValue(summary.actual, metric)} / ${formatGpsValue(summary.plan, metric)} · ${summary.count} paired</small>`
      : "";
    const target =
      useGps && targets.length && !summary.count
        ? `<small>Plan ${formatGpsValue(mean(targets), metric)} · ${targets.length} unpaired</small>`
        : "";
    return `<div><dt>${metric.short}${!useGps && count && hasGps ? " · Plan" : ""}</dt><dd>${value}</dd><dd>${coverage}${count===1 && teamPlayers.length>1?" · individual":""}</dd>
      ${pair || target}</div>`;
  });
  // Keep all planned or comparable metrics visible. Never fill a speed zone with raw metres.
  const additional = extras.slice(0, 4 - figures.length);
  for (const {label, value, unit, count} of additional) {
    figures.push(`<div><dt>${label}</dt><dd>${value} <small>${unit}</small></dd>
      <dd>${count} of ${teamPlayers.length} measured</dd></div>`);
  }
  const noGps =
    gps.status === "unavailable"
      ? "GPS temporarily unavailable"
      : gps.status === "ready"
        ? "No verified GPS measurements"
        : "GPS not connected";
  const note = [!hasGps && activity.date <= today ? noGps : "", !hasPlan ? "No player targets set" : ""].filter(Boolean).join(" · ");
  const shareCount = locked.every(item => item.held === locked[0].held);
  const zones = shareCount && locked.length
    ? `${locked.map(item => item.metric.short).join(" &amp; ")} · ${locked[0].held} on hold${locked.length > 1 ? " each" : ""}`
    : locked.map(item => `${item.metric.short} · ${item.held} on hold`).join(" · ");
  return {
    hasPlan, hasGps, note,
    html: figures.length ? `<dl data-figures="${figures.length}">${figures.join("")}</dl>` : "",
    details: moreMeasures(extras.slice(additional.length)),
    warning: locked.length ? `<p class="pr-zone-link">${zones} · Speed thresholds in km/h unconfirmed.
      <button class="pr-link" type="button" data-pr-action="view" data-pr-value="data">Review source distances ›</button></p>` : "",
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
  const heading = metrics.hasGps ? "Session GPS" : metrics.hasPlan ? "Session targets" : "Session load";
  return `${sessions}<section class="pr-reading">
    <header><h3>${heading}${metrics.html ? "<span>Average per player</span>" : ""}</h3>
      <div class="pr-day-actions">${edit}${activityAction(ctx, activity, "open-compare", "Compare")}</div>
    </header>
    ${metrics.html}
    ${metrics.note || metrics.details ? `<div class="pr-reading-notes">${metrics.note ? `<p class="pr-day-note">${metrics.note}</p>` : ""}${metrics.details}</div>` : ""}
    ${metrics.warning}
  </section>`;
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

export function renderWeekPlot({ planning, overview, date, escape, overviewMetric }, dateControls) {
  const ready = planning?.phase === "ready";
  const days = ready ? planning.days : overview.days.map(({ date }) => ({ date, activities: [] }));
  const hasSessions = days.some(day => day.activities.length);
  const week = hasSessions ? days.map((day) => dailyValues(day, planning)) : [];
  const metrics = loadMetrics.filter((_, i) => week.some((row) => row[i].planned || row[i].measured));
  const metric = metrics.find((item) => item.key === overviewMetric) || metrics[0];
  const series = days.map((day, i) => (metric ? week[i][loadMetrics.indexOf(metric)] : { plan: day.plan?.minutes }));
  const plans = series.some(row => Number.isFinite(row.plan));
  const readings = series.some(row => Number.isFinite(row.gps));
  const max = Math.max(0, ...series.flatMap((row) => [row.plan, row.gps]).filter(Number.isFinite));
  const known = series.filter((row) => Number.isFinite(row.plan) || Number.isFinite(row.gps)).length;
  const chart = known > 1 || (known === 1 && Boolean(metric));
  const hasSamples = series.some(row => row.planned && row.measured && row.planned !== row.measured);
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
    const number = Number.isFinite(value) ? (metric ? formatLoad(value, metric) : value) : "—";
    return `<button type="button" data-pr-action="day" data-pr-value="${day.date}" data-pr-focus="day:${day.date}" aria-pressed="${day.date === date}"
      aria-label="${escape(label)}" title="${escape(label)}">
      ${known ? `<span class="pr-day-amount" data-measured="${Number.isFinite(gps)}">${number}${sample?`<small class="pr-plot-n">${sample}</small>`:""}</span>` : ""}
      ${chart ? `<span class="pr-day-bars">${bar("plan", plan)}${bar("gps", gps)}</span>` : ""}
      <span class="pr-day-weekday">${dateLabel(day.date, { weekday: "short" })} <b>${dateLabel(day.date, { day: "numeric" })}</b></span>
      ${hasSessions ? `<small>${day.activities.some((a) => a.type === "match") ? "Match" : escape(day.matchContext || (day.activities.length ? "Session" : ""))}</small>` : ""}
    </button>`;
  });
  return `<section class="pr-week-plot" aria-label="Training week">
    <header>${dateControls}
      ${metrics.length > 1 ? `<div class="pr-day-options" role="group" aria-label="Weekly measure">${metrics.map((m) => `<button type="button" aria-pressed="${metric === m}" data-pr-action="overview-metric" data-pr-focus="chart:${m.key}" data-pr-value="${m.key}">${m.short}</button>`).join("")}</div>` : ""}
      ${hasSessions ? '<button type="button" data-pr-action="view" data-pr-value="balance">Week balance</button>' : ""}
    </header>
    ${metric ? `<div class="pr-day-key">${metric.short} (${metric.unit}) · daily average incl. matches
      ${plans ? '<span class="pr-key-plan">Plan</span>' : ""}${readings ? '<span class="pr-key-gps">GPS</span>' : ""}</div>`
      : known ? '<div class="pr-day-key">Planned block minutes</div>' : ""}
    <div role="group" aria-label="Select day" class="pr-day-chart"${hasSamples ? " data-samples" : ""}>${columns.join("")}</div>
    ${metric && selected && caption(selected) ? `<footer>${dateLabel(date)} · ${caption(selected)}</footer>` : ""}
  </section>`;
}
