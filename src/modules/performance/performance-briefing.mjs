import { dateLabel } from "./performance-overview.mjs";
import { averageLoad, loadMetrics, summarizeSquadWeek } from "./performance-load-plan.mjs";
import { createSessionComparison } from "./performance-session-review-data.mjs";
import { deltaText, formatGpsValue, gpsSummaryMetrics } from "./performance-week-gps.mjs";

function action(type, value, label, extra = "") {
  return `<button type="button" class="pr-link" data-pr-action="${type}" data-pr-value="${value}" ${extra}>${label}</button>`;
}

function reviewLink(activity, escape, label) {
  return action("open-review", escape(activity.id), label, `data-pr-date="${activity.date}"`);
}

function coverage(rows, key) {
  const values = rows.map(row => row[key]).filter(Number.isFinite);
  return { count: values.length, total: values.reduce((n, value) => n + value, 0) };
}

function sessionSummary(activity, planning, escape) {
  const { teamPlayers, draft, gps } = planning;
  const differences = [];
  let plannedPlayers = false;
  const paired = loadMetrics.map(metric => {
    const summary = createSessionComparison(teamPlayers, activity.id, metric, draft.getTargets, gps);
    const actual = coverage(summary.rows, "actual");
    const planned = coverage(summary.rows, "plan");
    plannedPlayers ||= planned.count > 0;
    if (metric.key === "distance") {
      const rows = summary.rows.filter(row => row.comparable && Number.isFinite(row.plan) && row.actual !== row.plan);
      rows.sort((a, b) => Math.abs(b.actual - b.plan) - Math.abs(a.actual - a.plan));
      for (const { player, plan, actual } of rows) {
        differences.push(`<tr><th scope="row">${escape(player.name)}</th><td>${formatGpsValue(plan, metric)}</td>
          <td>${formatGpsValue(actual, metric)}</td><td>${deltaText(actual, plan, metric)}</td></tr>`);
      }
    }
    const held = summary.rows.filter(row => row.status === "Zones unconfirmed").length;
    const value = (data, matched, label) => {
      const all = formatGpsValue(data.count ? data.total / data.count : null, metric);
      if (summary.count && summary.count !== data.count) {
        return `${formatGpsValue(matched, metric)}<small>All ${data.count} · ${all}</small>`;
      }
      return `${all}<small>${data.count} ${label}</small>`;
    };
    const difference = summary.count ? deltaText(summary.actual, summary.plan, metric) : "—";
    const note = summary.count ? `${summary.count} paired` : held ? "Check zones" : !planned.count ? "No targets" : "No pairs";
    return `<tr><th scope="row">${metric.short}</th>
      <td>${value(planned, summary.plan, "planned")}</td>
      <td>${value(actual, summary.actual, "measured")}</td>
      <td>${difference}<small>${note}</small></td></tr>`;
  });
  const records = teamPlayers.map(({ id }) => gps.getActual(id, activity.id)).filter(Boolean);
  const measured = records.length;
  const extras = [["GPS time", "sessionDurationMinutes", "min"], ["HML", "hml", "m"], ["Top speed", "maxSpeed", "km/h"],
    ["Accelerations", "accelerations", ""], ["Decelerations", "decelerations", ""]].flatMap(([label, key, unit]) => {
    const data = coverage(records.map(row => key === "sessionDurationMinutes" ? row : row.metrics), key);
    if (!data.count) return [];
    return [`<div><dt>${label}</dt><dd>${Number((data.total / data.count).toFixed(1))} ${unit} <small>· ${data.count} players</small></dd></div>`];
  });
  const status = gps.status === "ready" ? `${measured} of ${teamPlayers.length} with linked GPS`
    : gps.status === "unavailable" ? "GPS temporarily unavailable" : "GPS not connected";
  return `<article class="pr-brief-session">
    <header><h3>${reviewLink(activity, escape, escape(activity.title || activity.type) + " ›")}</h3><span>${status}</span></header>
    ${plannedPlayers || measured ? `<table class="pr-brief-table"><thead><tr><th scope="col">Per player</th><th scope="col">Plan</th><th scope="col">GPS</th><th scope="col">Paired Δ</th></tr></thead>
    <tbody>${paired.join("")}</tbody></table>` : '<p class="pr-footnote">No individual targets or linked GPS for this session.</p>'}
    ${differences.length ? `<details><summary>Distance differences · ${differences.length} ${differences.length === 1 ? "player" : "players"}</summary>
      <table class="pr-brief-table"><thead><tr><th>Player</th><th>Plan</th><th>GPS</th><th>Δ</th></tr></thead>
      <tbody>${differences.join("")}</tbody></table></details>` : ""}
    ${extras.length ? `<details><summary>GPS averages · ${extras.length} more measures</summary><dl class="pr-brief-extras">${extras.join("")}</dl></details>` : ""}
    </article>`;
}

function weekSummary(planning, date) {
  const { teamPlayers, days, draft, gps, week } = planning;
  const activities = days.flatMap(day => day.activities).filter(item => item.type !== "match");
  const goals = draft.getWeekGoalPerPlayer(week);
  const plan = summarizeSquadWeek(teamPlayers, activities, draft.getTargets).training;
  const measured = summarizeSquadWeek(teamPlayers, activities.filter(item => item.date <= date),
    (id, activity) => gpsSummaryMetrics(gps.getActual(id, activity))).training;
  if (!loadMetrics.some(({ key }) => plan[key].count || measured[key].count || Number.isFinite(goals[key]))) {
    return `<section class="pr-brief-week"><header><h3>Training week</h3></header>
      <p class="pr-footnote">No training targets or measured load to date. ${action("view", "load-plan", "Open Team week ›")}</p></section>`;
  }
  return `<section class="pr-brief-week"><header><h3>Training week</h3><span>Per player · excluding matches</span></header>
    <table class="pr-brief-table"><thead><tr><th scope="col">Measure</th><th scope="col">Goal</th><th scope="col">Plan</th><th scope="col">GPS to date</th></tr></thead>
    <tbody>${loadMetrics.map(metric => {
      const { key, short } = metric;
      const cell = data => `<td>${formatGpsValue(averageLoad(data), metric)}<small>${data.count} players</small></td>`;
      return `<tr><th scope="row">${short}</th><td>${formatGpsValue(goals[key], metric)}</td>${cell(plan[key])}${cell(measured[key])}</tr>`;
    }).join("")}</tbody></table></section>`;
}

function availability({ overview: { squad, counts }, escape }) {
  const groups = [["full", "Full training"], ["modified", "Modified"], ["unavailable", "Unavailable"], ["unknown", "Not set"]];
  return `<section class="pr-brief-roster">
    <header><h3>Availability</h3><span>${squad.length} in Squad</span></header>
    <div class="pr-brief-track" aria-hidden="true">${groups.map(([key]) =>
      counts[key] ? `<i style="flex:${counts[key]};background:var(--pr-${key})"></i>` : "").join("")}</div>
    ${groups.map(([key, label]) => {
      const names = squad.filter(player => player.availability === key).map(player => escape(player.name));
      return `<div class="pr-brief-group">${action("availability", key, `<span>${label}</span><strong>${names.length} ›</strong>`)}
        ${["modified", "unavailable"].includes(key) && names.length ? `<p>${names.join(" · ")}</p>` : ""}</div>`;
    }).join("")}
    <p class="pr-footnote">Medical recommendation for this date. Attendance is recorded separately.</p>
  </section>`;
}

function checkinSummary({ reviewCheckins: data, date, escape }, activities) {
  if (!data) return "";
  if (data.phase !== "ready") return `<p role="status">${data.phase === "loading" ? "Loading check-ins…" : "Check-ins unavailable"}</p>`;
  const answers = new Set(data.wellness.filter(item => item.date === date).map(item => item.playerId));
  const ratings = data.rpe.filter(row => activities.some(activity => activity.id === row.activityId) && Number.isInteger(row.rating));
  const totals = activities.map(activity => {
    const requests = data.rpe.filter(row => row.activityId === activity.id);
    const submitted = requests.filter(row => Number.isInteger(row.rating)).length;
    const auto = data.activities?.find(a => a.id === activity.id)?.autoRpe;
    const expected = auto ? new Set([...data.linkedPlayerIds,...requests.map(row=>row.playerId)]).size : requests.length;
    const count = expected ? submitted+" of "+expected+(auto?" eligible players responded":" assigned players responded") : "No RPE requests";
    return `<p>${escape(activity.title || activity.type)} · ${count}</p>`;
  });
  const waiting = data.players.filter(player => !answers.has(player.id));
  return `<section class="pr-brief-checkins"><header><h3>${action("view", "checkins", "Wellness &amp; RPE ›")}</h3>
    <span>${data.linkedPlayerIds.length} of ${data.players.length} accounts linked</span></header>
    <p>${answers.size} wellness entries · ${ratings.length} session ratings</p>
    ${totals.join("")}
    ${activities.length ? action("view", "exposure", "Minutes & session RPE ›") : ""}
    ${waiting.length ? `<details><summary>${waiting.length} without wellness</summary>
      ${waiting.map(player => action("player-checkins", escape(player.id), escape(player.name) + " ›")).join(" ")}</details>` : ""}
    </section>`;
}

function briefingCoverage({teamPlayers,draft,gps},activities,date,today,day) {
  const pairs = activities.flatMap(a => teamPlayers.map(p => [p.id,a.id]));
  const targets = pairs.filter(([id,a]) => loadMetrics.every(m => Number.isFinite(draft.getTargets(id,a)?.[m.key]))).length;
  const coverage = pairs.filter(([id,a]) => Number.isFinite(gps.getActual(id,a)?.metrics?.distance)).length;
  const parts = [targets+" / "+pairs.length+" complete player plans"];
  if (date <= today) parts.push(gps.status === "ready" ? coverage+" / "+pairs.length+" distances recorded" : "GPS not available");
  if (!day.plan && activities.some(a => a.type !== "match")) parts.push("No block plan");
  if (activities.filter(a => a.type !== "match").length > 1 && day.plan) parts.push("Block plan covers the day");
  return `<p class="pr-footnote pr-day-coverage">${parts.join(" · ")} · ${action("view","balance","Week balance ›")}</p>`;
}

export function renderBriefing(ctx) {
  const { overview, planning, view, date, escape } = ctx;
  const coach = view === "coach";
  const day = overview.selected;
  const ready = planning?.phase === "ready";
  const activities = ready ? planning.days.find(item => item.date === date)?.activities ?? [] : [];
  const previous = ready ? planning.days.flatMap(item => item.activities)
    .filter(item => item.date < date && planning.teamPlayers.some(player => planning.gps.getActual(player.id, item.id))).at(-1) : null;
  const plan = day.plan?.minutes;
  const context = [day.matchDay, day.physicalLoad, plan != null ? `${plan} min planned${day.plan.hasUntimedBlocks ? " (timed blocks)" : ""}` : ""].filter(Boolean);
  const missing = !planning ? "Squad and Schedule access required." : planning.phase === "error" ? "Plan unavailable." : "Loading plan…";
  return `<section class="pr-brief pr-panel">
    <header class="pr-brief-head">
      <div><p>${coach ? "Coach view" : "Today"} · ${dateLabel(date, { weekday: "long", day: "numeric", month: "long" })}</p>
      <h2>${escape((ready ? activities : day.events).filter(event => ["training", "recovery", "match"].includes(event.type))
        .map(event => event.title || event.type).join(" · ") || day.sessionType || "No session scheduled")}</h2></div>
      <strong>${escape(context.join(" · "))}</strong>
    </header>
    ${ready && activities.length ? briefingCoverage(planning,activities,date,ctx.today,day) : ""}
    <div class="pr-brief-body"><div>
      ${ready ? activities.map(item => sessionSummary(item, planning, escape)).join("") :
        `<p role="status">${missing} ${planning?.phase === "error" ? action("plan-reload", "", "Retry") : ""}</p>`}
      ${previous ? `<details class="pr-brief-previous"${activities.length ? "" : " open"}><summary>Last measured session this week · ${dateLabel(previous.date)}</summary>${sessionSummary(previous, planning, escape)}</details>` : ""}
      ${ready ? weekSummary(planning, date) : ""}
      <p class="pr-footnote">When players have both a plan and verified GPS, the session row compares those players. All other averages show their own coverage.</p>
    </div><aside>${planning?.phase === "loading" ? "" : availability(ctx)}${coach ? "" : checkinSummary(ctx, activities)}
      ${day.plan?.blocks.length ? `<details class="pr-brief-blocks"><summary>Session Planner · ${day.plan.blocks.length} blocks</summary>
        ${day.plan.blocks.map(block => `<div>${escape(block.title)} <b>${block.minutes == null ? "—" : block.minutes + " min"}</b></div>`).join("")}</details>` : ""}
    </aside></div>
  </section>`;
}
