import { createLoadPlanApi } from "../performance/performance-load-plan-api.mjs";
import { createLoadPlanDraft, loadMetrics } from "../performance/performance-load-plan.mjs";
import { createSessionComparison } from "../performance/performance-session-review-data.mjs";
import { createWeekGps, deltaText, formatGpsValue } from "../performance/performance-week-gps.mjs";

function comparisonSource(result) {
  const gps = createWeekGps(result.gpsActuals);
  const { playerIds = [], activityIds = [] } = result.planningSources || {};
  const players = [...new Set(playerIds)].map(id => ({ id }));
  const { getTargets } = createLoadPlanDraft({ records: result.records });
  return {
    verified: !gps.sample && gps.status === "ready",
    allowed: event => activityIds.includes(event.id),
    compare: (event, metric) => createSessionComparison(players, event.id, metric, getTargets, gps),
  };
}

export function renderComparison(result, events, escape) {
  const source = comparisonSource(result);
  if (!source.verified) return "No verified GPS data available.";
  const markup = events.filter(source.allowed).map(event => {
    const rows = loadMetrics.map(metric => {
      const { count, plan, actual } = source.compare(event, metric);
      if (!count) return "";
      return `<tr><th scope="row">${metric.name} <small>(${count} ${count === 1 ? "player" : "players"})</small></th>
        <td>${formatGpsValue(plan, metric)}</td><td>${formatGpsValue(actual, metric)}</td><td>${deltaText(actual, plan, metric)}</td></tr>`;
    }).join("");
    if (!rows) return "";
    return `<table>
      <caption>${escape([event.time, event.title || event.type].filter(Boolean).join(" · "))} · GPS averages</caption>
      <thead><tr><th>Metric</th><th>Planned</th><th>Actual</th><th>Change</th></tr></thead>
      <tbody>${rows}</tbody></table>`;
  }).join("");
  return markup || "No comparable plan and GPS records for this day.";
}

function weekCell(source, event, metric) {
  if (!source.allowed(event)) return { status: "Activity not linked" };
  if (!source.verified) return { status: "GPS unavailable" };
  const { count, plan, actual, rows } = source.compare(event, metric);
  if (count) return { count, target: formatGpsValue(plan, metric), gps: formatGpsValue(actual, metric),
    difference: deltaText(actual, plan, metric) };
  const measured = rows.filter(row => row.status !== "No linked GPS");
  const reasons = new Set(measured.map(row => row.status));
  const status = !measured.length ? "No linked GPS" : reasons.size === 1 ? measured[0].status : "No comparable data";
  // There is no paired mean here. Show a plan-only average, never a made-up zero actual.
  const targets = rows.map(row => row.plan).filter(Number.isFinite);
  const target = targets.length ? formatGpsValue(targets.reduce((a, b) => a + b, 0) / targets.length, metric) : "";
  return { status, target };
}

export function weekComparison(result, events) {
  const source = comparisonSource(result);
  return loadMetrics.map(metric => ({
    key: metric.key, name: metric.name,
    cells: events.map(event => weekCell(source, event, metric)),
  }));
}

export async function loadWeekComparison(start, events, getToken) {
  const result = await createLoadPlanApi(getToken).read(start);
  return weekComparison(result, events);
}

export async function loadComparison(date, events, options) {
  const monday = new Date(date + "T00:00:00Z");
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const result = await createLoadPlanApi(options.getToken).read(monday.toISOString().slice(0, 10));
  return renderComparison(result, events, options.escape);
}
