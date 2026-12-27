import { availabilityLabels, dateLabel } from "./performance-overview.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";
import { loadMetrics, summarizeLoadTargets } from "./performance-load-plan.mjs";
import { formatGpsValue, gpsSummaryMetrics } from "./performance-week-gps.mjs";

// The roster and the profile must use exactly the same confirmed activities and speed zones.
export function trainingWeek({ days, draft, gps }, date) {
  const sessions = days.flatMap(day => day.activities).filter(item => item.type !== "match");
  const elapsed = sessions.filter(item => item.date <= date);
  return {
    scheduled: sessions.length,
    elapsed: elapsed.length,
    totals: playerId => ({
      plan: summarizeLoadTargets(sessions.map(({ id }) => draft.getTargets(playerId, id))),
      measured: summarizeLoadTargets(elapsed.map(({ id }) => gpsSummaryMetrics(gps.getActual(playerId, id)))),
    }),
  };
}

const groupName = player => positionGroup(player) || "Position not set";
const normalize = text => String(text).normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const shortDate = date => dateLabel(date, { day: "numeric", month: "short" });

function filters(ctx, groups, action) {
  const { escape, playerFilters } = ctx;
  const buttons = Object.entries({ all: "All", ...availabilityLabels }).map(([key, label]) =>
    action(escape, "availability", key, `${label} <span data-pr-count="${key}"></span>`,
      ` aria-label="${label}" aria-pressed="${key === playerFilters.status}"`)).join("");
  return `<div class="pr-roster-controls">
    <label class="pr-roster-search">
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="m12.5 12.5 5 5"/></svg>
      <input type="search" data-pr-focus="roster-search" data-pr-search placeholder="Name or number" aria-label="Search by name or number" value="${escape(playerFilters.search)}">
    </label>
    <select aria-label="Filter by position" data-pr-focus="roster-position" data-pr-group>
      <option value="">All positions</option>${groups.map(group => `<option${group === playerFilters.group ? " selected" : ""}>${escape(group)}</option>`).join("")}
    </select>
    <div role="group" class="pr-roster-status" aria-label="Filter players">${buttons}</div>
  </div>`;
}

// Search only within the mounted, authorized squad. No refresh, focus change or data request.
export function filterRoster(root, state) {
  const roster = root.querySelector(".pr-roster");
  if (!roster) return;
  state.search = roster.querySelector("[data-pr-search]").value;
  state.group = roster.querySelector("[data-pr-group]").value;
  const search = normalize(state.search).replace(/^#/, "");
  const counts = new Map();
  let total = 0;
  for (const row of roster.querySelectorAll("[data-pr-athlete]")) {
    const { prAthlete, prNumber, prPositionGroup, prStatus } = row.dataset;
    const match = (!state.group || state.group === prPositionGroup) &&
      (!search || prAthlete.includes(search) || prNumber === search);
    if (match) {
      total++;
      counts.set(prStatus, (counts.get(prStatus) || 0) + 1);
    }
    row.hidden = !match || (state.status !== "all" && state.status !== prStatus);
  }
  counts.set("all", total);
  for (const span of roster.querySelectorAll("[data-pr-count]")) {
    const count = counts.get(span.dataset.prCount) ?? 0;
    span.textContent = count;
    span.parentElement.setAttribute("aria-description", count + (count === 1 ? " player" : " players"));
  }
  const visible = counts.get(state.status) ?? 0;
  const filtered = state.status !== "all" || state.group || state.search;
  roster.querySelector("[data-pr-results]").textContent = visible + (visible === 1 ? " player" : " players");
  roster.querySelector("[data-pr-clear]").hidden = !filtered;
  roster.querySelector("[data-pr-empty]").hidden = Boolean(visible);
  for (const section of roster.querySelectorAll("[data-pr-rows]")) {
    const count = section.querySelectorAll("[data-pr-athlete]:not([hidden])").length;
    section.hidden = !count;
    const label = section.querySelector("[data-pr-size]");
    if (label) label.textContent = count;
  }
}

function availableColumns(week, rows) {
  if (!week?.scheduled) return [];
  return loadMetrics.flatMap(metric => {
    const series = [
      { key: "plan", label: "Plan", sessions: week.scheduled },
      { key: "measured", label: "GPS", sessions: week.elapsed },
    ].filter(({ key }) => rows.some(row => row[key][metric.key].count));
    return series.length ? [{ metric, series }] : [];
  });
}

function contextLine(ctx, week, columns, action) {
  const { planning, sources, escape, date } = ctx;
  if (!planning) return "";
  if (!week) return planning.phase === "loading" ? "Loading training week…" : "Training plan unavailable";
  if (!week.scheduled) {
    const end = planning.days.at(-1).date;
    const next = sources.events.filter(event => event.date > end && event.type === "training" &&
      !event.cancelled && !event.canceled && !["cancelled", "canceled"].includes(event.status))
      .map(event => event.date).sort()[0];
    return "No training or recovery scheduled this week" + (next ? " " +
      action(escape, "day", next, "Next training · " + dateLabel(next) + " ›", ' class="pr-link"') : "");
  }
  const measured = columns.some(column => column.series.some(item => item.key === "measured"));
  const gps = measured ? "GPS through " + shortDate(date)
    : planning.gps.status === "unavailable" ? "GPS unavailable"
    : planning.gps.status !== "ready" ? "GPS not connected"
    : !week.elapsed ? "Training starts later this week" : "No verified GPS through " + shortDate(date);
  const plan = columns.some(column => column.series.some(item => item.key === "plan")) ? "" : " · No player targets";
  return `${shortDate(planning.week)} – ${shortDate(planning.days.at(-1).date)} · Training &amp; recovery${plan} · ${gps}`;
}

function measures(row, { metric, series }) {
  const values = [...series].reverse().map(({ key, label, sessions }) => {
    const { total, count } = row[key][metric.key];
    const coverage = count && count < sessions ? `<small>${count}/${sessions} sessions</small>` : "";
    return `<span class="pr-roster-${key}${count ? "" : " pr-roster-blank"}"><span class="pr-roster-caption">${label} </span>${formatGpsValue(total, metric)}${coverage}</span>`;
  });
  return `<span class="pr-roster-metric"><span class="pr-roster-caption">${metric.short}</span>${values.join("")}</span>`;
}

function distanceWeek({ planning, date }, playerId) {
  return planning.days.map(day => {
    const distances = day.activities.filter(a => day.date <= date && a.type !== "match")
      .map(a => planning.gps.getActual(playerId, a.id)?.metrics.distance).filter(Number.isFinite);
    return distances.length ? distances.reduce((sum, n) => sum + n, 0) : null;
  });
}

function weekGlyph(values, max) {
  return `<span class="pr-roster-week" aria-hidden="true">${values.map(value =>
    `<i${value === null ? "" : ` style="height:${Math.max(8, value * 100 / max)}%" data-value`}></i>`).join("")}</span>`;
}

function playerRow({ escape }, { player, ...row }, columns, action, daily = "") {
  const { id, name, number, availability } = player;
  const position = groupName(player);
  const shirt = String(number ?? "");
  const role = columns.length || (player.position && player.position !== position) ? player.position || position : "";
  const label = availabilityLabels[availability];
  const status = availability === "unknown" ? '<span class="pr-visually-hidden">Not set</span><span aria-hidden="true" title="Availability not set">—</span>' : label;
  const hasData = columns.some(({ metric, series }) => series.some(({ key }) => row[key][metric.key].count));
  const load = !columns.length || hasData ? columns.map(column => measures(row, column)).join("")
    : '<span class="pr-roster-missing">No training values</span>';
  const body = `<span class="pr-roster-identity"><span class="pr-roster-shirt">${escape(shirt || "–")}</span>
    <span><strong>${escape(name)}</strong>${role ? `<small>${escape(role)}</small>` : ""}</span></span>
    <span class="pr-roster-availability pr-tone-${availability}">${status}</span>
    ${daily}${load}<span class="pr-roster-arrow" aria-hidden="true">›</span>`;
  return action(escape, "player", id, body, ` class="pr-roster-row" data-pr-athlete="${escape(normalize(name))}"
    data-pr-number="${escape(shirt)}" data-pr-position-group="${escape(position)}" data-pr-status="${availability}"`);
}

function measuredList(ctx, rows, columns, action) {
  const weekly = columns.some(c => c.metric.key === "distance" && c.series.some(s => s.key === "measured"));
  const series = weekly ? rows.map(row => distanceWeek(ctx, row.player.id)) : [];
  const max = Math.max(1, ...series.flat());
  const header = columns.map(({ metric }) => `<div>${metric.short}</div>`).join("");
  return `<section data-pr-rows class="pr-roster-load" style="--pr-measures:${columns.length}"${weekly ? " data-weekly" : ""}>
    <div class="pr-roster-labels" aria-hidden="true"><div>Player</div><div>Availability</div>
      ${weekly ? '<div title="GPS distance, Monday to Sunday">Daily km</div>' : ""}${header}</div>
    ${rows.map((row, i) => playerRow(ctx, row, columns, action, weekly ? weekGlyph(series[i], max) : "")).join("")}
    <p class="pr-footnote">Plan covers the full week. Totals exclude matches, missing values and unconfirmed speed zones. A dash means no value.</p>
  </section>`;
}

function positionList(ctx, groups, rows, action) {
  return `<div class="pr-roster-groups">${groups.map(position =>
    `<section data-pr-rows><h3>${ctx.escape(position)} <span data-pr-size></span></h3>
      ${rows.filter(row => groupName(row.player) === position).map(row => playerRow(ctx, row, [], action)).join("")}
    </section>`).join("")}</div>`;
}

export function renderPlayers(ctx, action, medicalLink) {
  const { planning, overview: { squad }, date } = ctx;
  const groups = [...new Set(squad.map(groupName))];
  const week = planning?.phase === "ready" ? trainingWeek(planning, date) : null;
  const rows = squad.map(player => ({ player, ...week?.totals(player.id) }));
  const columns = availableColumns(week, rows);
  return `<section class="pr-panel pr-roster">
    <header><h2 data-pr-results aria-live="polite"></h2><p>${contextLine(ctx, week, columns, action)}</p>
      ${action(ctx.escape, "reset-players", "", "Clear filters", ' class="pr-link" data-pr-clear hidden')}
    </header>
    ${filters(ctx, groups, action)}
    <p data-pr-empty hidden>${squad.length ? "No players match these filters." : "No players in this squad."}</p>
    ${columns.length ? measuredList(ctx, rows, columns, action) : positionList(ctx, groups, rows, action)}
    <footer>Availability · ${dateLabel(date)}${medicalLink ? " · " + medicalLink : ""}</footer>
  </section>`;
}
