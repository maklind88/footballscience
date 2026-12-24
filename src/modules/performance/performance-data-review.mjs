import { dateLabel } from "./performance-overview.mjs";

const finite = Number.isFinite;
export function matchingSpeedValues(metrics) {
  return finite(metrics?.hsr) && metrics.hsr > 0 && metrics.sprint === metrics.hsr;
}

export function speedNeedsReview(row) {
  return ["hsr", "sprint"].some(key => finite(row?.metrics?.[key]) && !row.comparable?.includes(key));
}

function qualityRows({ teamPlayers, review, gps }, escape) {
  const records = teamPlayers.map(player => ({ player, row: gps.getActual(player.id, review.activity.id) }));
  const checks = [
    ["No linked GPS", row => !row, "Check participation and the Squad and Schedule links. Absence of GPS does not confirm absence from training."],
    ["Device time missing", row => row && !finite(row.sessionDurationMinutes), "Verify recorder start and stop times in the export. Do not substitute planned or official minutes."],
    ["Speed zones unconfirmed", speedNeedsReview, "Check the provider’s thresholds, units and zone version. Unconfirmed values are excluded from comparisons."],
    ["Identical HSR and sprint", row => matchingSpeedValues(row?.metrics), "Verify the original columns and speed zones before treating the two distances as independent measures."],
    ["Distance missing", row => row && !finite(row.metrics.distance), "Check the source distance and unit before reimport."],
  ];
  return checks.map(([label, matches, note]) => {
    const selected = records.filter(({ row }) => matches(row));
    const body = `<span>${label}</span><strong>${selected.length} / ${records.length}</strong>`;
    return selected.length ? `<details><summary>${body}</summary>
      <p>${note}</p><p>${selected.map(({ player }) => escape(player.name)).join(" · ")}</p></details>`
      : `<div>${body}</div>`;
  }).join("");
}

export function renderQuality(ctx) {
  const { planning, escape } = ctx;
  if (!planning) return "";
  const { review, phase, gps } = planning;
  const activity = review.activity;
  const selector = review.day.activities.length > 1 ? `<label class="pr-plan-select">Activity
    <select data-pr-quality-activity data-pr-focus="quality-activity">${review.day.activities.map(item =>
      `<option value="${escape(item.id)}"${item.id === activity?.id ? " selected" : ""}>${escape([item.time, item.title || item.type].filter(Boolean).join(" · "))}</option>`).join("")}</select></label>` : "";
  const message = phase === "error" ? "Week unavailable." : phase !== "ready" ? "Loading GPS…"
    : !activity ? "No session selected on this date." : gps.status === "unavailable" ? "GPS temporarily unavailable."
      : gps.status !== "ready" ? "GPS source not connected." : "";
  return `<section class="pr-panel pr-quality"><header class="pr-panel-head"><div>
    <h2>GPS checks</h2><p>${dateLabel(ctx.date)}${activity ? " · " + escape(activity.title || activity.type) : ""}</p></div>
    ${ctx.gpsHistoryEnabled ? '<button type="button" class="pr-link" data-pr-action="view" data-pr-value="gps-history">Review source records ›</button>' : ""}</header>
    ${selector}
    ${message ? `<p role="status">${message}</p>` : `<div class="pr-quality-lines">${qualityRows(planning, escape)}</div>
      <p class="pr-footnote">Counts use the current squad and may overlap. Open a row to see players and next steps.</p>`}
    ${activity ? '<button type="button" class="pr-link" data-pr-action="open-review">Open session review ›</button>' : ""}
    </section>`;
}
