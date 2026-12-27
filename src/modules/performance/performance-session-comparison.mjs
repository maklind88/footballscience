import { staffComparison } from "./performance-internal-load.mjs";
import { speedNeedsReview } from "./performance-data-review.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";
import { gpsSummaryMetrics } from "./performance-week-gps.mjs";
import { squadRoleGroups } from "../squad/players.mjs";

function perMinute(key) {
  return record => {
    const metres = gpsSummaryMetrics(record)?.[key];
    const minutes = record?.sessionDurationMinutes;
    return Number.isFinite(metres) && Number.isFinite(minutes) && minutes > 0 ? metres / minutes : null;
  };
}

export const measures = [
  ["GPS time", "min", 1, 1, (record) => record?.sessionDurationMinutes],
  ["Distance", "km", 1000, 2, (record) => record?.metrics?.distance],
  ["HML", "m", 1, 0, (record) => record?.metrics?.hml],
  ["High-speed running", "m", 1, 0, (record) => gpsSummaryMetrics(record)?.hsr],
  ["Sprint distance", "m", 1, 0, (record) => gpsSummaryMetrics(record)?.sprint],
  ["Accelerations", "", 1, 1, (record) => record?.metrics?.accelerations],
  ["Decelerations", "", 1, 1, (record) => record?.metrics?.decelerations],
  ["Distance rate", "m/min", 1, 1, perMinute("distance")],
  ["HSR rate", "m/min", 1, 1, perMinute("hsr")],
  ["Sprint rate", "m/min", 1, 1, perMinute("sprint")],
  ["Top speed", "km/h", 1, 1, (record) => record?.metrics?.maxSpeed],
].map(([label, unit, scale, maximumFractionDigits, read]) => ({
  label, unit, scale, read, display: new Intl.NumberFormat("en-GB", { maximumFractionDigits }),
}));

const groupLabels = { goalkeeper: "Goalkeepers", defender: "Defenders", midfielder: "Midfielders", forward: "Forwards" };

function groupOf(player) {
  const group = positionGroup(player).toLowerCase();
  return squadRoleGroups.includes(group) ? group : "";
}

export function valueLabel(value, { display, scale }) {
  return Number.isFinite(value) ? display.format(value / scale) : "—";
}

function measureRow(measure, get, selected, groups, id) {
  const values = new Map(groups[0].roster.map(({ id }) => [id, measure.read(get(id))]));
  const averages = groups.map(({ label, roster }) => {
    const known = roster.map(p => values.get(p.id)).filter(Number.isFinite);
    const value = known.length ? known.reduce((sum, n) => sum + n, 0) / known.length : null;
    return { label, value, count: known.length, size: roster.length, includesPlayer: roster.some(p => p.id === selected?.id) };
  });
  return { id, measure, value: values.get(selected?.id), averages };
}

function comparisonRow({ measure, value, averages }) {
  return `<tr>
    <th scope="row">${measure.label}${measure.unit ? ` <small>${measure.unit}</small>` : ""}</th>
    <td class="pr-comparison-player"><strong>${valueLabel(value, measure)}</strong></td>
    ${averages.map(({ label, value, count, size }) => `<td data-pr-group="${label}"><strong>${valueLabel(value, measure)}</strong><small title="${count} of ${size} measured">${count} / ${size}</small></td>`).join("")}
  </tr>`;
}

function difference(value, reference, measure) {
  if (!Number.isFinite(value)) return "No comparable player value";
  if (!reference.count) return "No measured values in this group";
  if (reference.count === 1 && reference.includesPlayer) return "Only player measured in this group";
  const change = value - reference.value;
  const delta = valueLabel(Math.abs(change), measure);
  const name = reference.label.toLowerCase();
  if (delta === "0") return `Matches ${name}`;
  const unit = measure.unit.startsWith("/") ? "" : " " + measure.unit;
  return `${change > 0 ? "+" : "−"}${delta}${unit} vs ${name}`;
}

function comparisonPlot({ id, measure, value, averages }, player) {
  const bars = [{ label: player, value }, ...averages];
  const max = Math.max(0, ...bars.map(row => row.value).filter(Number.isFinite));
  return `<div data-pr-display="${id}" class="pr-compare-focus" hidden>
    <div class="pr-compare-result">
      <span>${measure.label.replace(" rate", " per minute")}</span>
      <strong>${valueLabel(value, measure)}${Number.isFinite(value) ? ` <small>${measure.unit}</small>` : ""}</strong>
      ${averages.map((ref, i) => `<span data-pr-difference="${ref.label}"${i ? " hidden" : ""}>${difference(value, ref, measure)}</span>`).join("")}
    </div>
    <div class="pr-compare-series">
      ${bars.map(({ label, value, count, size }, i) => `<div class="pr-compare-bar" ${i ? `data-pr-group="${label}"` : ""}>
        <span>${label}${i ? ` <small title="${count} of ${size} measured">${count}/${size}</small>` : ""}</span>
        <i aria-hidden="true">${Number.isFinite(value) ? `<b style="width:${max ? 100 * value / max : 0}%"></b>` : ""}</i>
        <strong>${valueLabel(value, measure)}${Number.isFinite(value) ? " " + measure.unit : ""}</strong>
      </div>`).join("")}
    </div>
  </div>`;
}

function measurePicker(rows) {
  const preferred = rows.find(r => r.measure === measures[1]) ?? rows[0];
  return `<label class="pr-plan-select">Measure
    <select aria-label="Chart measure" data-pr-choice data-pr-focus="compare-measure">
      ${rows.map(row => {
        const { label, unit } = row.measure;
        return `<option value="${row.id}"${row === preferred ? " selected" : ""}>${label.replace(" rate", "")}${unit ? " · " + unit : ""}</option>`;
      }).join("")}
    </select></label>`;
}

function groupPicker(teams, selected) {
  const own = selected && groupLabels[groupOf(selected)];
  return `<label class="pr-plan-select">Compare with
    <select aria-label="Position group" data-pr-position data-pr-own="${own || "squad"}" data-pr-focus="compare-position">
      <option value="auto">${own ? "Same position" : "Squad"}</option>
      ${own ? '<option value="squad">Squad only</option>' : ""}
      <option value="">All positions</option>
      ${teams.map(({ label }) => `<option>${label}</option>`).join("")}
    </select></label>`;
}

function customGroup(players, chosen, escape) {
  return `<details class="pr-selection" data-pr-custom>
    <summary>Custom group${chosen.size ? " (" + chosen.size + ")" : ""}</summary>
    <div>${players.map(p => `<label><input type="checkbox" value="${escape(p.id)}" ${chosen.has(p.id) ? "checked" : ""}>${escape(p.name)}</label>`).join("")}</div>
    <footer><button type="button" class="pr-link" data-pr-clear-selection>Clear selection</button>
    <button type="button" class="pr-link" data-pr-done>Done</button></footer>
  </details>`;
}

export function renderComparisonTable({ review, players, selected, gps, escape, reviewCheckins, participation, days = [], comparisonIds = new Set() }) {
  const teams = squadRoleGroups.map(group => ({
    label: groupLabels[group], roster: players.filter(player => groupOf(player) === group),
  })).filter(({ roster }) => roster.length);
  const outfield = players.filter(player => ["defender", "midfielder", "forward"].includes(groupOf(player)));
  if (outfield.length && outfield.length !== players.length) teams.push({ label: "Outfield", roster: outfield });
  const chosen = players.filter(p => comparisonIds.has(p.id));
  if (chosen.length) teams.push({ label: "Selection", roster: chosen });
  const groups = [{ label: "Squad avg", roster: players }, ...teams];
  const getActual = id => gps.getActual(id, review.activity.id);
  const staff = staffComparison(review.activity, reviewCheckins, participation);
  const metrics = measures.map((m, i) => measureRow(m, getActual, selected, groups, i));
  if (staff) metrics.push(...staff.measures.map((m, i) => measureRow(m, staff.read, selected, groups, i + measures.length)));
  const rows = metrics.filter(row => row.averages[0].count);
  const missing = metrics.filter(row => !row.averages[0].count).map(row => row.measure.label);
  const collected = players.filter(({ id }) => getActual(id)).length;
  const coverage = gps.status === "unavailable" ? "GPS temporarily unavailable"
    : collected ? `${collected} of ${players.length} players with linked GPS` : "No linked GPS for this activity";
  const held = players.filter(({ id }) => speedNeedsReview(getActual(id))).length;
  const player = selected ? escape(selected.name) : "Player";
  const session = escape(review.activity.title || (review.activity.type === "match" ? "Match" : "Training"));
  const hasData = rows.length > 0;
  return `<div data-pr-switch>
    <div class="pr-comparison-toolbar">
      <div class="pr-compare-session"><strong>${session}</strong>
        <small>${coverage}${gps.sample ? " · Example data" : ""}</small></div>
      ${hasData ? `<label class="pr-plan-select">Player
        <select aria-label="Compare player" data-pr-plan-player data-pr-focus="compare-player">
          ${selected ? "" : '<option value="" disabled selected>Select a player</option>'}
          ${players.map(p => `<option value="${escape(p.id)}"${p.id === selected?.id ? " selected" : ""}>${escape(p.name)}</option>`).join("")}
        </select></label>
        ${teams.length ? groupPicker(teams, selected) : ""}
        ${measurePicker(rows)}` : ""}
    </div>
    ${hasData ? `<div class="pr-compare-plot" aria-live="polite">
      ${rows.map(row => comparisonPlot(row, player)).join("")}
    </div>
    <div class="pr-compare-detail"><h3>All measures</h3>${customGroup(players, comparisonIds, escape)}</div>` : ""}
    ${held ? `<p class="pr-zone-exclusions">Unconfirmed speed zones · HSR or sprint excluded for ${held} ${held === 1 ? "player" : "players"}.
      <button class="pr-link" type="button" data-pr-action="view" data-pr-value="data">Review data ›</button></p>` : ""}
    ${hasData ? `<div class="pr-comparison-scroll" tabindex="0" role="region" aria-label="Scrollable GPS comparison">
      <table class="pr-table pr-comparison-table">
        <caption class="pr-visually-hidden">GPS comparison for the selected activity</caption>
        <thead><tr><th scope="col">Measure</th><th scope="col" class="pr-comparison-player">${player}</th>
          ${groups.map(({ label }) => `<th scope="col" data-pr-group="${label}">${label}</th>`).join("")}</tr></thead>
        <tbody>${rows.map(comparisonRow).join("")}</tbody>
      </table>
    </div>` : '<p class="pr-placeholder">No comparable measurements for this activity.</p>'}
  </div>
  ${selected ? previousSession(selected, review.activity, days, gps, escape) : ""}
  ${missing.length ? `<details class="pr-review-day-plan"><summary>Measures without comparable data · ${missing.length}</summary><p>${missing.join(" · ")}</p></details>` : ""}
  ${hasData ? `<details class="pr-review-day-plan"><summary>How averages are calculated</summary>
    <p class="pr-footnote">Counts show measured players / group size. Averages include every measured player in the current group, including the selected player when they belong to that group. GPS time is device duration. Rates average each player’s metres per recorded GPS minute.</p>
    ${staff ? `<p class="pr-footnote">${staff.note} <button type="button" class="pr-link" data-pr-action="view" data-pr-value="exposure">Review participation ›</button></p>` : ""}
  </details>` : ""}`;
}

function previousSession(player, activity, days, gps, escape) {
  const earlier = days.flatMap(day=>day.activities).filter(a=>a.type===activity.type &&
    (a.date<activity.date || (a.date===activity.date && a.time && activity.time && a.time<activity.time)) &&
    gps.getActual(player.id,a.id)).sort((a,b)=>(a.date+(a.time||"")).localeCompare(b.date+(b.time||""))).at(-1);
  if (!earlier) return "";
  const rows = measures.flatMap(m=>{
    const last = m.read(gps.getActual(player.id,earlier.id));
    const now = m.read(gps.getActual(player.id,activity.id));
    if (![last,now].every(Number.isFinite)) return [];
    return [`<tr><th scope="row">${m.label} ${m.unit}</th><td>${valueLabel(last,m)}</td><td>${valueLabel(now,m)}</td>
      <td>${now>last?"+":""}${valueLabel(now-last,m)}</td></tr>`];
  });
  if (!rows.length) return "";
  return `<details class="pr-review-day-plan"><summary>${escape(player.name)} · previous ${escape(activity.type)} this week</summary>
    <p>${escape([earlier.date,earlier.time,earlier.title].filter(Boolean).join(" · "))}. Check duration before comparing volumes.</p>
    <div class="pr-table-wrap"><table class="pr-table"><thead><tr><th>Measure</th><th>Previous</th><th>Selected</th><th>Change</th></tr></thead>
    <tbody>${rows.join("")}</tbody></table></div></details>`;
}
