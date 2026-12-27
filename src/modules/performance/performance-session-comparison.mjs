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

function averageCell(measure, roster, getActual, label) {
  const values = roster.map(({ id }) => measure.read(getActual(id))).filter(Number.isFinite);
  const average = values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
  return `<td data-pr-group="${label}"><strong>${valueLabel(average, measure)}</strong><small title="${values.length} of ${roster.length} measured">${values.length} / ${roster.length}</small></td>`;
}


function comparisonPlot(selected, groups, get, escape) {
  if (!selected) return "";
  const roster = [{label:escape(selected.name),roster:[selected]}, ...groups];
  const panels = [1,3,4,7,8,9].map(i => {
    const m = measures[i];
    const rows = roster.map(({label,roster}) => {
      const known = roster.map(p=>m.read(get(p.id))).filter(Number.isFinite);
      const avg = known.length ? known.reduce((a,b)=>a+b,0)/known.length : null;
      return {label,avg,coverage:known.length+" / "+roster.length};
    });
    const max = Math.max(0,...rows.map(r=>r.avg));
    return `<div data-pr-display="${i}" ${i===1?"":"hidden"}>
      ${rows.map(({label,avg,coverage},idx)=>`<div class="pr-compare-bar" ${idx ? `data-pr-group="${label}"`:""}>
        <span>${label}</span><i><b style="width:${max && avg ? 100*avg/max : 0}%"></b></i>
        <strong>${valueLabel(avg,m)}${avg===null?"":" "+m.unit}</strong><small>${coverage}</small></div>`).join("")}
    </div>`;
  });
  return `<section class="pr-compare-plot" data-pr-switch>
    <header><h3>Player and group averages</h3>
      <select aria-label="Chart measure" data-pr-choice>${[1,3,4,7,8,9].map(i=>`<option value="${i}">${measures[i].label.replace(" rate","")} · ${measures[i].unit}</option>`).join("")}</select>
    </header>${panels.join("")}<small>Measured / group · rates use individual GPS time.</small></section>`;
}

export function renderComparisonTable({ review, players, selected, gps, escape, reviewCheckins, participation }) {
  const teams = squadRoleGroups.map((group) => ({
    label: groupLabels[group], roster: players.filter((player) => groupOf(player) === group),
  })).filter(({ roster }) => roster.length);
  const getActual = (id) => gps.getActual(id, review.activity.id);
  const staff = staffComparison(review.activity, reviewCheckins, participation);
  const sections = [{ measures, get: getActual }];
  if (staff) sections.push({measures: staff.measures, get: staff.read});
  const missing = [];
  for (const section of sections) {
    section.measures = section.measures.filter(measure => {
      if (players.some(player => Number.isFinite(measure.read(section.get(player.id))))) return true;
      missing.push(measure.label);
      return false;
    });
  }
  const groups = [{ label: "Squad avg", roster: players }, ...teams];
  const collected = players.reduce((count, { id }) => count + Number(Boolean(getActual(id))), 0);
  const coverage = gps.status === "unavailable" ? "GPS temporarily unavailable"
    : collected ? `${collected} of ${players.length} players with linked GPS` : "No linked GPS for this activity";
  const held = players.filter(({ id }) => speedNeedsReview(getActual(id))).length;
  return `<div class="pr-comparison-toolbar">
    <div><strong>${escape(review.activity.title || (review.activity.type === "match" ? "Match" : "Training"))}</strong>
    <small>${coverage}${gps.sample ? " · Example data" : ""}</small></div>
    <label class="pr-plan-select"><span>Compare player</span><select data-pr-plan-player data-pr-focus="compare-player">
      ${selected ? "" : '<option value="" disabled selected>Select a player</option>'}
      ${players.map((player) => `<option value="${escape(player.id)}"${player.id === selected?.id ? " selected" : ""}>${escape(player.name)}</option>`).join("")}
    </select></label>
    ${teams.length ? `<label class="pr-plan-select"><span>Position group</span>
      <select data-pr-position data-pr-focus="compare-position"><option value="">All positions</option>
        ${teams.map(({label}) => `<option>${label}</option>`).join("")}</select></label>` : ""}
  </div>
  ${held ? `<p class="pr-quality-note">Unconfirmed speed zones · HSR or sprint excluded for ${held} ${held === 1 ? "player" : "players"}.
    <button class="pr-link" type="button" data-pr-action="view" data-pr-value="data">Review data ›</button></p>` : ""}
  ${collected ? comparisonPlot(selected,groups,getActual,escape) : ""}
  ${sections.some(section => section.measures.length) ? `<div class="pr-comparison-scroll" tabindex="0" role="region" aria-label="Scrollable GPS comparison">
    <table class="pr-table pr-comparison-table">
      <caption class="pr-visually-hidden">GPS comparison for the selected activity</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col" class="pr-comparison-player">${selected ? escape(selected.name) : "Player"}</th>
        ${groups.map(({ label }) => `<th scope="col" data-pr-group="${label}">${label}</th>`).join("")}</tr></thead>
      <tbody>${sections.map(({measures, get}) => measures.map((measure) => `<tr>
        <th scope="row">${measure.label}${measure.unit ? ` <small>${measure.unit}</small>` : ""}</th>
        <td class="pr-comparison-player"><strong>${valueLabel(measure.read(selected ? get(selected.id) : null), measure)}</strong></td>
        ${groups.map(({ roster, label }) => averageCell(measure, roster, get, label)).join("")}</tr>`).join("")).join("")}</tbody>
    </table>
  </div>` : '<p class="pr-placeholder">No comparable measurements for this activity.</p>'}
  ${missing.length ? `<details class="pr-review-day-plan"><summary>Measures without comparable data · ${missing.length}</summary><p>${missing.join(" · ")}</p></details>` : ""}
  <p class="pr-footnote">Averages use measured values for this activity. Counts show measured players / group size. Groups follow current Squad profiles. GPS time is device duration. Rates average each player’s metres per recorded GPS minute.</p>
  ${staff ? `<p class="pr-footnote">${staff.note} <button type="button" class="pr-link" data-pr-action="view" data-pr-value="exposure">Review participation ›</button></p>` : ""}`;
}
