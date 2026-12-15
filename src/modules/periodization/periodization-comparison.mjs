import { createLoadPlanApi } from "../performance/performance-load-plan-api.mjs";
import { createLoadPlanDraft, loadMetrics } from "../performance/performance-load-plan.mjs";
import { createSessionComparison } from "../performance/performance-session-review-data.mjs";
import { createWeekGps, deltaText, formatGpsValue } from "../performance/performance-week-gps.mjs";

export function renderComparison(result, events, escape) {
  const gps = createWeekGps(result.gpsActuals);
  if (gps.sample || gps.status !== "ready") return "No verified GPS data available.";
  const { playerIds = [], activityIds = [] } = result.planningSources || {};
  const players = [...new Set(playerIds)].map(id => ({ id }));
  const { getTargets } = createLoadPlanDraft({ records: result.records });
  const markup = events.filter(event => activityIds.includes(event.id)).map(event => {
    const rows = loadMetrics.map(metric => {
      const { count, plan, actual } = createSessionComparison(players, event.id, metric, getTargets, gps);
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

export async function loadComparison(date, events, options) {
  const monday = new Date(date + "T00:00:00Z");
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const result = await createLoadPlanApi(options.getToken).read(monday.toISOString().slice(0, 10));
  return renderComparison(result, events, options.escape);
}
