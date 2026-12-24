import { loadMetrics } from "./performance-load-plan.mjs";
import { formatGpsValue, gpsSummaryMetrics, deltaText } from "./performance-week-gps.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";
import { table, options, esc } from "./performance-register-views.mjs";

function sum(values) {
  return values.length && values.every(Number.isFinite) ? values.reduce((n, v) => n + v, 0) : null;
}
export function weekBalance(planning, date, metric, match = false) {
  const { draft, days, teamPlayers, gps } = planning;
  const events = days
    .flatMap((day) => day.activities)
    .filter((a) => planning.editableActivity(a.id) && (a.type === "match") === match);
  const elapsed = events.filter((a) => a.date <= date);
  const rows = teamPlayers.map((player) => {
    const target = (a) => draft.getTargets(player.id, a.id)?.[metric.key];
    const all = events.map(target);
    const actuals = elapsed.map((a) => {
      const record = gps.getActual(player.id, a.id);
      return record?.comparable?.includes(metric.key) ? gpsSummaryMetrics(record)?.[metric.key] : null;
    });
    const plan = sum(all),
      toDate = sum(elapsed.map(target)),
      actual = sum(actuals);
    const known = actuals.filter(Number.isFinite);
    return {
      player,
      group: positionGroup(player) || "Unassigned",
      plan,
      toDate,
      actual,
      remaining: plan != null && actual != null ? plan - actual : null,
      plannedCount: all.filter(Number.isFinite).length,
      plannedSum: sum(all.filter(Number.isFinite)),
      measured: known.length,
      observed: sum(known),
    };
  });
  return { rows, elapsed, events };
}
export function renderBalance({ planning, date, today, balance }) {
  if (planning?.phase !== "ready") return '<p class="pr-panel" role="status">Weekly plan unavailable or loading.</p>';
  const metric = loadMetrics.find((item) => item.key === balance.metric) || loadMetrics[0];
  const cutoff = date < today ? date : today;
  const { rows, elapsed, events } = weekBalance(planning, cutoff, metric, balance.match);
  const groups = [...new Set(rows.map((r) => r.group))];
  const chosen = groups.includes(balance.group) ? balance.group : "";
  const members = rows.filter((r) => !chosen || r.group === chosen);
  const fmt = (n) => formatGpsValue(n, metric);
  const control = (action, value, label, on) =>
    `<button type="button" data-pr-action="balance-${action}" data-pr-value="${value}" aria-pressed="${on}">${label}</button>`;
  const matched = members.filter((r) => r.toDate != null && r.actual != null);
  const complete = members.filter((r) => r.plan != null);
  const mean = (list, key) => (list.length ? list.reduce((total, r) => total + r[key], 0) / list.length : null);
  const paired = mean(matched, "actual"),
    expected = mean(matched, "toDate");
  const goal = planning.draft.getWeekGoalPerPlayer(planning.week)?.[metric.key];
  const summaries = [
    ["Full week", fmt(mean(complete, "plan")), complete.length + " complete plans"],
    ["Plan to date", fmt(expected), matched.length + " paired"],
    ["GPS to date", fmt(paired), matched.length + " paired"],
    ["GPS minus plan", paired == null ? "—" : deltaText(paired, expected, metric), "Through " + cutoff],
  ];
  if (!balance.match) summaries.unshift(["Team reference", fmt(goal), "Per player"]);
  const detail = members.map((r) => [
    `<button type="button" class="pr-link" data-pr-action="plan-player" data-pr-value="${esc(r.player.id)}">${esc(r.player.name)} ›</button>`,
    esc(r.group),
    fmt(r.plannedSum) + " · " + r.plannedCount + "/" + events.length,
    fmt(r.toDate),
    fmt(r.observed) + " · " + r.measured + "/" + elapsed.length,
    r.actual == null || r.toDate == null ? "—" : deltaText(r.actual, r.toDate, metric),
    r.remaining == null
      ? elapsed.length
        ? "Incomplete"
        : "—"
      : r.remaining === 0
        ? "Met"
        : fmt(Math.abs(r.remaining)) + (r.remaining < 0 ? " over" : " left"),
  ]);
  return `<section class="pr-panel pr-register"><header><h2>Week balance</h2>
    <label>Unit<select data-pr-unit>${options([["", "All positions"], ...groups.map((g) => [g, g])], chosen)}</select></label>
    <div>${control("type", "training", "Training", !balance.match)}${control("type", "match", "Matches", balance.match)}</div>
    <div>${loadMetrics.map((m) => control("metric", m.key, m.short, m.key === metric.key)).join("")}</div></header>
    ${
      events.length
        ? `<p>${members.length} players · ${events.length} ${balance.match ? (events.length === 1 ? "match" : "matches") : events.length === 1 ? "training or recovery session" : "training and recovery sessions"} · average per player</p>
      <dl class="pr-balance-summary">${summaries.map(([k, v, h]) => `<div><dt>${k}</dt><dd>${v}<small>${h}</small></dd></div>`).join("")}</dl>
      ${table(["Player", "Unit", "Week plan · entries", "Planned to date", "GPS · entries", "Paired Δ", "Week balance"], detail)}
      <p>Rows show known values and coverage. Blank targets are unknown. Use 0 for planned rest. Week averages need complete plans. Comparisons require every session through the selected date and matching speed zones. Staff decide any adjustment.</p>`
        : "<p>No scheduled activities of this type in the week.</p>"
    }</section>`;
}

export function renderMethod() {
  return `<section class="pr-panel pr-register">
    <h2>Planning references</h2><dl>
    <dt>1 · Start with the fixture list</dt>
    <dd>Use match days and training intent from Periodization. Check turnaround time and separate recovery, training and matches. A study of 32 microcycles in one professional women’s squad examined different gaps between matches.
      <a href="https://pubmed.ncbi.nlm.nih.gov/40182727/" target="_blank" rel="noopener noreferrer">Posse-Álvarez et al. · 2025 ↗</a></dd>
    <dt>2 · Choose a relevant comparison</dt>
    <dd>Check session type, role, minutes and speed zones. Compare similar tasks. A study of six positions in elite women’s football distinguishes full-game and peak demands.
      <a href="https://pubmed.ncbi.nlm.nih.gov/33749045/" target="_blank" rel="noopener noreferrer">Position-specific demands · 2021 ↗</a></dd>
    <dt>3 · Set individual targets</dt>
    <dd>Staff set distance (km), HSR (m) and sprint (m) in Team week. The 28-day window and three-session minimum are FS settings. A historical average or intensity label alone cannot determine a player's target.</dd>
    <dt>4 · Follow up in Participation</dt>
    <dd>Review the player's effort rating alongside measurements. FS multiplies actual participation minutes by the 1–10 rating. Planned minutes and GPS recording time remain separate.
      <a href="https://pubmed.ncbi.nlm.nih.gov/11708692/" target="_blank" rel="noopener noreferrer">Foster et al. · 2001 ↗</a></dd></dl>
    <div><button type="button" class="pr-source" data-pr-action="view" data-pr-value="balance">Open week balance ›</button></div>
  </section>`;
}
