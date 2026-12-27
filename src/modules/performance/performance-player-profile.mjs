import { availabilityLabels, dateLabel } from "./performance-overview.mjs";
import { loadMetrics, formatLoad, summarizeLoadTargets } from "./performance-load-plan.mjs";
import { formatGpsValue, deltaText, gpsSummaryMetrics } from "./performance-week-gps.mjs";
import { referenceStrip } from "./performance-load-plan-renderer.mjs";
import { playerPass } from "./performance-follow-up.mjs";
import { trainingWeek } from "./performance-players.mjs";
import { profileReports } from "./performance-profile-reports.mjs";

const short = date => dateLabel(date, { day: "numeric", month: "short" });
const link = ' class="pr-link"';

function identity(ctx, player, action, back) {
  const { escape, overview: { squad } } = ctx;
  const shirt = String(player.number ?? "");
  return `<header class="pr-person-head">
    <div class="pr-person-back">${back}</div>
    <div class="pr-person-name">
      ${shirt ? `<span class="pr-roster-shirt">${escape(shirt)}</span>` : ""}
      <div><h2>${escape(player.name)}</h2>
      <p>${player.position ? escape(player.position) + " · " : ""}<span class="pr-tone-${player.availability}">${availabilityLabels[player.availability]}</span> · ${short(ctx.date)}</p></div>
    </div>
    <div class="pr-person-actions">
      <label class="pr-person-switch">Switch player
        <select data-pr-profile-player data-pr-focus="profile-player" aria-label="Switch player">
          ${squad.map(p => `<option value="${escape(p.id)}"${p.id === player.id ? " selected" : ""}>${escape(p.name)}</option>`).join("")}
        </select>
      </label>
      ${ctx.loadPlanningEnabled ? action(escape, "plan-player", player.id, "Player plan", ' class="pr-person-plan" aria-label="Open player&#39;s load plan"') : ""}
    </div>
  </header>`;
}

// The weekly chart and the roster use the same cutoff and exclude matches.
function dayLoad(day, { planning, date }, id, metric) {
  const sessions = day.activities.filter(s => s.type !== "match");
  const plan = summarizeLoadTargets(sessions.map(s => planning.draft.getTargets(id, s.id)))[metric.key];
  const gps = summarizeLoadTargets(day.date <= date
    ? sessions.map(s => gpsSummaryMetrics(planning.gps.getActual(id, s.id))) : [])[metric.key];
  return { ...day, plan, gps, sessions: sessions.length, match: day.activities.some(s => s.type === "match") };
}

function weekChart(ctx, player, metric, action) {
  const days = ctx.planning.days.map(day => dayLoad(day, ctx, player.id, metric));
  const max = Math.max(1, ...days.flatMap(d => [d.plan.total, d.gps.total]));
  const height = n => 100 * n / max;
  return `<div class="pr-person-days" role="group" aria-label="Daily training load">
    ${days.map(({ date, activities, plan, gps, match, sessions }) => {
      const titles = activities.map(a => a.title || a.type).join(", ") || "No session";
      const active = ctx.date === date;
      const label = [dateLabel(date), titles, "Plan " + formatGpsValue(plan.total, metric),
        "GPS " + formatGpsValue(gps.total, metric), gps.count + " of " + sessions + " training or recovery sessions measured"].join(" · ");
      const bar = gps.count ? `<i style="height:${height(gps.total)}%"${gps.total === 0 ? " data-zero" : ""}></i>` : "";
      const tick = plan.count ? `<b${plan.count < sessions ? " data-partial" : ""} style="bottom:${height(plan.total)}%"></b>` : "";
      const reading = gps.count ? formatLoad(gps.total, metric) + (gps.count < sessions ? "*" : "") : match && !sessions ? "Match" : "—";
      const body = `<span>${reading}</span><span class="pr-person-track">${bar}${tick}</span>
        <span>${dateLabel(date, {weekday:"short"})} <strong>${dateLabel(date, {day:"numeric"})}</strong></span>`;
      return action(ctx.escape, "day", date, body, ` aria-pressed="${active}" title="${ctx.escape(label)}" aria-label="${ctx.escape(label)}"`);
    }).join("")}
  </div>`;
}

function quietWeek({ sources, planning, escape }, action) {
  const end = planning.days.at(-1).date;
  const training = sources.events.filter(a => ["training", "recovery"].includes(a.type) &&
    !a.cancelled && !a.canceled && !["cancelled", "canceled"].includes(a.status)).map(a => a.date).sort();
  const previous = training.filter(day => day < planning.week).at(-1);
  const next = training.find(day => day > end);
  return `<div class="pr-person-quiet"><p>No training or recovery scheduled this week.</p>
    ${previous ? action(escape, "day", previous, "Previous training · " + dateLabel(previous), link) : ""}
    ${next ? action(escape, "day", next, "Next training · " + dateLabel(next), link) : ""}</div>`;
}

function weekSummary(ctx, player, action) {
  const { planning, date, escape } = ctx;
  const week = trainingWeek(planning, date);
  const { plan, measured } = week.totals(player.id);
  const metric = loadMetrics.find(m => m.key === ctx.playerFilters.measure) || loadMetrics[0];
  const result = measured[metric.key];
  const coverage = planning.gps.status === "unavailable" ? "GPS unavailable" :
    planning.gps.status !== "ready" ? "GPS not connected" : week.elapsed
    ? `${result.count} of ${week.elapsed} sessions measured through ${short(date)}` : "No training through " + short(date);
  const targets = plan[metric.key];
  if (!week.scheduled) return `<section class="pr-person-week"><h3>Training week <small>${short(planning.week)} – ${short(planning.days.at(-1).date)}</small></h3>
    ${quietWeek(ctx, action)}${weekChart(ctx, player, metric, action)}</section>`;
  return `<section class="pr-person-week">
    <header><h3>Training week <small>${short(planning.week)} – ${short(planning.days.at(-1).date)}</small></h3>
    <div class="pr-person-metrics" role="group" aria-label="Training metric">${loadMetrics.map(m =>
      action(escape, "profile-metric", m.key, m.short, ` aria-pressed="${metric === m}"`)).join("")}</div></header>
    <div class="pr-person-reading">
      <strong>${formatLoad(result.total, metric)} <small>${metric.unit}</small></strong>
      <span>${targets.count ? "Week plan " + formatGpsValue(targets.total, metric) + (targets.count < week.scheduled ? ` · ${targets.count}/${week.scheduled} targets` : "") : "No targets for this measure"}</span>
    </div>
    <div class="pr-person-legend"><span>${coverage}${planning.gps.sample ? " · Example data" : ""}</span>
      <span><i></i> GPS <b></b> Plan</span></div>
    ${weekChart(ctx, player, metric, action)}
    <p class="pr-person-note">Training &amp; recovery only. ${planning.days.some(d => d.activities.filter(a => a.type !== "match").length > 1)
      ? "A dashed target or * indicates partial coverage." : "Select a day to see its sessions."}</p>
  </section>`;
}

function totals({ planning, date }, player) {
  const { plan, measured } = trainingWeek(planning, date).totals(player.id);
  const elapsed = planning.days.flatMap(d => d.activities).filter(a => a.type !== "match" && a.date <= date);
  return `<section class="pr-person-totals">
    <h3>Training totals</h3>
    <table class="pr-brief-table"><thead><tr><th>Measure</th><th>Week plan</th><th>GPS to date</th><th>Matched Δ</th></tr></thead>
    <tbody>${loadMetrics.map(metric => {
      const cell = data => `<td>${formatGpsValue(data.total, metric)}<small>${data.count} ${data.count === 1 ? "session" : "sessions"}</small></td>`;
      const paired = elapsed.flatMap(a => {
        const target = planning.draft.getTargets(player.id, a.id)?.[metric.key];
        const row = planning.gps.getActual(player.id, a.id);
        const actual = row?.metrics?.[metric.key];
        return Number.isFinite(target) && Number.isFinite(actual) && row.comparable?.includes(metric.key) ? [actual - target] : [];
      });
      const gap = paired.length ? deltaText(paired.reduce((sum, v) => sum + v, 0), 0, metric) : "—";
      return `<tr><th scope="row">${metric.short}</th>${cell(plan[metric.key])}${cell(measured[metric.key])}
        <td>${gap}<small>${paired.length} matched</small></td></tr>`;
    }).join("")}</tbody></table>
    <p class="pr-person-note">Differences use only sessions with both a target and comparable GPS.</p>
  </section>`;
}

function daySession(ctx, player, action) {
  const { date, planning, escape } = ctx;
  const { day, activity } = planning.review;
  const options = day.activities.map(a => action(escape, "plan-review-activity", a.id,
    escape([a.time, a.title || a.type].filter(Boolean).join(" · ")), ` data-pr-date="${date}" aria-pressed="${a === activity}"`));
  return `<section class="pr-person-session">
    <header><h3>${dateLabel(date)} <small>${escape(day.matchContext || "")}</small></h3></header>
    ${options.length > 1 ? `<div class="pr-person-options" role="group" aria-label="Select session">${options.join("")}</div>` : ""}
    ${activity ? playerPass(ctx, player) : '<p class="pr-person-note">No scheduled session for this day.</p>'}
  </section>`;
}

function baselines({ planning, date, escape }, player, action) {
  const type = planning.review.activity?.type || "training";
  const label = { training: "Training", recovery: "Recovery", match: "Match" }[type] || "Training";
  const sessions = planning.days.flatMap(d => d.activities).filter(a => a.type === type && a.date <= date);
  const totals = summarizeLoadTargets(sessions.map(a => gpsSummaryMetrics(planning.gps.getActual(player.id, a.id))));
  return `<section class="pr-person-progress" data-pr-progress="${escape(type)}">
    <header><h3>Development</h3></header>
    <p class="pr-person-note">${label} · GPS average per session</p>
    <table class="pr-brief-table" aria-label="Development by session type">
      <thead><tr><th>Measure</th><th>This week</th><th>Prior 28 days</th><th>Change</th></tr></thead>
      <tbody>${loadMetrics.map(m => {
        const { count, total } = totals[m.key];
        const value = count ? total / count : null;
        return `<tr data-pr-progress-row="${m.key}" data-average="${value ?? ""}">
          <th scope="row">${m.short}</th><td>${formatGpsValue(value, m)}<small>${count} ${count === 1 ? "session" : "sessions"}</small></td>
          <td data-pr-prior>—</td><td data-pr-change>—</td></tr>`;
      }).join("")}</tbody>
    </table>
    <p class="pr-person-note" data-pr-progress-note></p>
    <header class="pr-person-base-title"><h3>Baselines</h3>
      ${action(escape, "open-baselines", player.id, planning.canEdit ? "Edit baselines" : "View baselines", link)}</header>
    ${referenceStrip(planning.draft.getReference(player), player.id, escape)}
  </section>`;
}

export function renderPlayerProfile(ctx, action, sourceLink) {
  const { escape, planning, overview, playerId } = ctx;
  const player = overview.squad.find(p => p.id === playerId);
  const back = action(escape, "view", "players", "‹ Back to players", link);
  if (!player) return `<section class="pr-panel">${back}<p>This player is unavailable in the selected Squad view.</p></section>`;
  const ready = planning?.phase === "ready";
  const unavailable = planning?.phase === "loading" ? "Loading training week…" : "Training plan unavailable.";
  return `<article class="pr-panel pr-person">
    ${identity(ctx, player, action, back)}
    <div class="pr-person-body">
      ${ready ? weekSummary(ctx, player, action) : `<p role="status">${unavailable}</p>`}
      ${ctx.checkinsEnabled ? profileReports(ctx, player, action) : ""}
      ${ready ? daySession(ctx, player, action) + baselines(ctx, player, action) + totals(ctx, player) : ""}
    </div>
    <footer>${ctx.checkinsEnabled ? action(escape, "player-tests", player.id, "Physical tests ›", link) : ""}
      ${sourceLink(ctx, "player-profiles", "Squad")}${sourceLink(ctx, "idp", "Player Development")}</footer>
  </article>`;
}
