import { dateLabel } from "./performance-overview.mjs";

const finite = Number.isFinite;
export function matchingSpeedValues(metrics) {
  return finite(metrics?.hsr) && metrics.hsr > 0 && metrics.sprint === metrics.hsr;
}

const speedFields = [["hsr", "HSR"], ["sprint", "Sprint"]];
const held = (row, key) => finite(row?.metrics?.[key]) && !row.comparable?.includes(key);

export function speedNeedsReview(row) {
  return speedFields.some(([key]) => held(row, key));
}

// Keep unconfirmed source measurements separate from the comparison pipeline.
// A matching distance is a prompt to check the export, never evidence of a threshold.
function sourceDistances(records, escape) {
  const pending = records.filter(({ row }) => speedNeedsReview(row));
  if (!pending.length) return "";
  const counts = speedFields.map(([key]) => pending.filter(({ row }) => held(row, key)).length);
  const pairs = pending.filter(({ row }) => finite(row.metrics.hsr) && finite(row.metrics.sprint));
  const identical = pairs.filter(({ row }) => matchingSpeedValues(row.metrics)).length;
  const columns = speedFields.map(([, label], index) =>
    `<th scope="col">${label} (m)<small>${counts[index]} on hold</small></th>`).join("");
  const rows = pending.map(({ player, row }) => {
    const values = speedFields.map(([key]) => {
      const value = row.metrics[key];
      if (!finite(value)) return '<td aria-label="Missing">—</td>';
      return `<td>${value}${held(row, key) ? "" : "<small>In comparison</small>"}</td>`;
    });
    return `<tr><th scope="row">${escape(player.name)}${matchingSpeedValues(row.metrics) ? "<small>Same distance</small>" : ""}</th>${values.join("")}</tr>`;
  }).join("");
  return `<section class="pr-zone-source" aria-label="Speed zone review">
    <h3>HSR &amp; sprint · Source distances</h3>
    <p>${speedFields.filter((_, i) => counts[i]).map(([, label]) => label).join(" and ")} · Thresholds in km/h unconfirmed.
      Values on hold are excluded from comparisons and totals.</p>
    ${identical ? `<p>${identical} of ${pairs.length} players with both values have identical positive distances. Check the source columns before using these as separate measures.</p>` : ""}
    <details><summary>View source distances by player (${pending.length})</summary>
      <table class="pr-brief-table" aria-label="HSR and sprint source distances">
        <thead><tr><th scope="col">Player</th>${columns}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p>— means no reading. Zero is a recorded value.</p>
    </details>
  </section>`;
}

function qualityRows(records, escape) {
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
  const records = message ? [] : planning.teamPlayers.map(player => ({ player, row: gps.getActual(player.id, activity.id) }));
  const detached = review.day.detachedPlan;
  const linked = records.filter(item => item.row);
  const timed = linked.filter(item => finite(item.row.sessionDurationMinutes));
  return `<section class="pr-panel pr-quality"><header class="pr-panel-head"><div>
    <h2>GPS checks</h2><p>${dateLabel(ctx.date)}${activity ? " · " + escape(activity.title || activity.type) : ""}</p></div>
    ${ctx.gpsHistoryEnabled ? '<button type="button" class="pr-link" data-pr-action="view" data-pr-value="gps-history">Review source records ›</button>' : ""}</header>
    ${selector}
    ${detached && ctx.canRead?.("schedule") ? `<p class="pr-quality-note">Session Planner · ${detached.blocks.length} unlinked blocks${detached.minutes != null ? " · " + detached.minutes + " min" : ""}.
      No scheduled training or recovery on this date. Excluded from weekly and season totals.
      <button class="pr-link" type="button" data-pr-action="source" data-pr-value="session-planner" data-pr-date="${ctx.date}">Check Session Planner</button></p>` : ""}
    ${records.length ? `<p class="pr-lineage">Squad · ${records.length} players &nbsp; / &nbsp; GPS linked · ${linked.length} &nbsp; / &nbsp; Device time · ${timed.length} of ${linked.length}</p>
    <p class="pr-footnote">Schedule identifies the session. GPS time is recorder time. Only confirmed participation minutes contribute to session RPE.</p>` : ""}
    ${sourceDistances(records, escape)}
    ${message ? `<p role="status">${message}</p>` : `<div class="pr-quality-lines">${qualityRows(records, escape)}</div>
      <p class="pr-footnote">Counts use the current squad and may overlap. Open a row to see players and next steps.</p>`}
    ${activity ? '<button type="button" class="pr-link" data-pr-action="open-review">Open session review ›</button>' : ""}
    </section>`;
}
