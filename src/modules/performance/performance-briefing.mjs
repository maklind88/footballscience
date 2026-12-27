import { playerWellnessSummary } from "../wellness/player-wellness-summary.mjs";
import { dailyCoverage, coachPitch, agendaActions } from "./performance-matchday.mjs";
import { renderAgenda, renderDayHeading } from "./performance-overview-agenda.mjs";
import { sessionResponses } from "./performance-session-responses.mjs";
import { renderDayLoad, renderWeekPlot } from "./performance-day-load.mjs";
import { dateLabel } from "./performance-overview.mjs";
import { renderFollowUp } from "./performance-follow-up.mjs";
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

function extraAverages(records) {
  const extras = [["GPS time", "sessionDurationMinutes", "min"], ["HML", "hml", "m"], ["Top speed", "maxSpeed", "km/h"],
    ["Accelerations", "accelerations", ""], ["Decelerations", "decelerations", ""]].flatMap(([label, key, unit]) => {
    const data = coverage(records.map(row => key === "sessionDurationMinutes" ? row : row.metrics), key);
    if (!data.count) return [];
    return [`<div><dt>${label}</dt><dd>${Number((data.total / data.count).toFixed(1))} ${unit} <small>· ${data.count} ${data.count === 1 ? "player" : "players"}</small></dd></div>`];
  });
  return extras.length ? `<details><summary>GPS averages · ${extras.length} more ${extras.length === 1 ? "measure" : "measures"}</summary><dl class="pr-brief-extras">${extras.join("")}</dl></details>` : "";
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
    const note = [summary.count ? `${summary.count} paired` : !planned.count ? "No targets" : "No pairs",
      held ? held+" on hold · check zones" : ""].filter(Boolean).join(" · ");
    return `<tr><th scope="row">${metric.short}</th>
      <td>${value(planned, summary.plan, "planned")}</td>
      <td>${!actual.count && held ? "Check zones" : value(actual, summary.actual, "measured")}</td>
      <td>${difference}<small>${note}</small></td></tr>`;
  });
  const records = teamPlayers.map(({ id }) => gps.getActual(id, activity.id)).filter(Boolean);
  const measured = records.length;
  const status = gps.status === "ready" ? `${measured} of ${teamPlayers.length} with linked GPS`
    : gps.status === "unavailable" ? "GPS temporarily unavailable" : "GPS not connected";
  return `<article class="pr-brief-session">
    <header><h3>${reviewLink(activity, escape, escape(activity.title || activity.type) + " ›")}</h3><span>${status}</span></header>
    ${plannedPlayers || measured ? `<table class="pr-brief-table"><thead><tr><th scope="col">Per player</th><th scope="col">Plan</th><th scope="col">GPS</th><th scope="col">Paired Δ</th></tr></thead>
    <tbody>${paired.join("")}</tbody></table>` : '<p class="pr-footnote">No individual targets or linked GPS for this session.</p>'}
    ${differences.length ? `<details><summary>Distance differences · ${differences.length} ${differences.length === 1 ? "player" : "players"}</summary>
      <table class="pr-brief-table"><thead><tr><th>Player</th><th>Plan</th><th>GPS</th><th>Δ</th></tr></thead>
      <tbody>${differences.join("")}</tbody></table></details>` : ""}
    ${extraAverages(records)}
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

function availability({ overview: { squad, counts }, escape, view, canRead, planning }) {
  const groups = [["full", "Full training"], ["modified", "Modified"], ["unavailable", "Unavailable"], ["unknown", "Not set"]];
  if (view === "overview") {
    if (!canRead("medical-team") || !squad.length) return "";
    return `<section class="pr-brief-roster">
      <header><h3>Availability</h3><span>${squad.length} players</span></header>
      ${groups.map(([key, label]) => {
        const count = counts[key];
        if (!count && !planning?.review?.activity) return "";
        const names = ["modified", "unavailable"].includes(key) ? squad.filter(p => p.availability === key) : [];
        const preview = names.slice(0, 3).map(p => escape(p.name)).join(" · ");
        const content = `<span>${label}</span> <strong>${count}</strong>`;
        return `<div class="pr-brief-group">
          ${count ? action("availability", key, content) : `<span class="pr-empty-count">${content}</span>`}
          ${preview ? `<p>${preview}${count > 3 ? " +" + (count - 3) : ""}</p>` : ""}
        </div>`;
      }).join("")}
    </section>`;
  }
  return `<section class="pr-brief-roster">
    <header><h3>Availability</h3><span>${squad.length} in Squad</span></header>
    <div class="pr-brief-track" aria-hidden="true">${groups.map(([key]) =>
      counts[key] ? `<i style="flex:${counts[key]};background:var(--pr-${key})"></i>` : "").join("")}</div>
    ${groups.map(([key, label]) => {
      const names = squad.filter(player => player.availability === key).map(player => escape(player.name));
      return `<div class="pr-brief-group">${action("availability", key, `<span>${label}</span> <strong>${names.length} ›</strong>`)}
        ${["modified", "unavailable"].includes(key) && names.length ? `<p>${names.join(" · ")}</p>` : ""}</div>`;
    }).join("")}
    <p class="pr-footnote">Medical recommendation for this date. Attendance is recorded separately.</p>
  </section>`;
}

function checkinSummary({ reviewCheckins: data, date, today, escape, checkinsEnabled, overview }, activity) {
  if (!checkinsEnabled) return "";
  const selected = data?.activities?.find(item => item.id === activity?.id && item.date === date);
  const label = 'Wellness &amp; RPE <span aria-hidden="true">›</span>';
  const wellness = selected ? action("session-checkins", escape(selected.id), label, `data-pr-date="${date}"`)
    : action("view", "checkins", label);
  const links = `<header><h3>${wellness}</h3>${activity ? action("view", "exposure", "Participation") : ""}</header>`;
  if (data?.phase !== "ready") return `<section class="pr-brief-checkins">${links}
    <p role="status">${data?.phase === "loading" ? "Loading check-ins…" : "Check-ins unavailable"}</p>
    ${data?.phase === "error" ? action("checkins-refresh", "", "Try again") : ""}</section>`;
  const roster = new Set(overview.squad.map(player => player.id));
  const players = data.players.filter(player => roster.has(player.id));
  const eligible = new Set(players.map(player => player.id));
  const entries = data.wellness.filter(item => item.date === date && eligible.has(item.playerId));
  const answers = new Set(entries.map(item => item.playerId));
  const reports = new Set(entries.filter(item => item.source === "player").map(item => item.playerId));
  const changes = entries.flatMap(row=>{
    if (row.source!=="player" || entries.filter(e=>e.playerId===row.playerId && e.source==="player").length!==1) return [];
    const summary = playerWellnessSummary(row);
    const player = players.find(p=>p.id===row.playerId);
    if (!player || !summary?.comparison) return [];
    return [{player,summary,delta:row.wellnessScore-row.seasonAverage}];
  }).sort((a,b)=>a.delta-b.delta);
  const responses = activity ? sessionResponses(data, activity.id, players, selected) : null;
  const waiting = players.filter(player => !answers.has(player.id));
  const linked = data.linkedPlayerIds.filter(id => eligible.has(id)).length;
  return `<section class="pr-brief-checkins">${links}
    ${date <= today ? `<p>${answers.size ? `${answers.size} of ${players.length} wellness reports` : "No wellness reports for this date"}</p>` : ""}
    ${responses ? `<p>${responses.average == null ? "" : `<b>RPE ${Number(responses.average.toFixed(1))} / 10</b> · `}
      <span>${responses.status}</span></p>` : ""}
    ${changes.length ? `<details><summary>Personal wellness changes · ${changes.length}</summary>
      <small>FS Player · current vs own season average</small>
      ${changes.map(({player,summary})=>action("player-checkins",escape(player.id),escape(player.name)+" · "+summary.score+" / 5 · "+summary.comparison+" ›")).join(" ")}
    </details>`:""}
    <details><summary>Response details</summary>
      ${answers.size ? `<small>${reports.size} from FS Player · imported scores stay on their own scale</small>` : ""}
      <p>${linked} of ${players.length} accounts linked</p>
      ${action("checkins-refresh","","Refresh responses")}
      ${!activity ? action("view","exposure","Participation") : ""}
      ${waiting.length && date <= today ? `<details><summary>${waiting.length} without wellness</summary>
        ${waiting.map(player => action("player-checkins", escape(player.id), escape(player.name) + " ›")).join(" ")}</details>` : ""}
    </details>
  </section>`;
}

function coachStatus({overview:{squad,counts},escape}) {
  const groups = [["modified","Modified"],["unavailable","Unavailable"]].map(([key,label])=>{
    const names = squad.filter(p=>p.availability===key).map(p=>escape(p.name));
    return names.length?`<p><strong>${label}</strong> · ${names.join(", ")}</p>`:"";
  });
  return `<section class="pr-coach-status"><h3>Training status</h3>${groups.join("")}
    <small>${counts.full} full training · ${counts.unknown} without a recorded status</small></section>`;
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
  const ready = planning?.phase === "ready";
  const day = ready ? planning.review.day : overview.selected;
  const activities = ready ? planning.days.find(item => item.date === date)?.activities ?? [] : [];
  const previous = ready ? planning.days.flatMap(item => item.activities)
    .filter(item => item.date < date && planning.teamPlayers.some(player => planning.gps.getActual(player.id, item.id))).at(-1) : null;
  const plan = day.plan?.minutes;
  const context = [day.matchContext || day.matchDay, day.physicalLoad, plan != null ? `${plan} min planned${day.plan.hasUntimedBlocks ? " (timed blocks)" : ""}` : ""].filter(Boolean);
  const missing = !planning ? "Squad and Schedule access required." : planning.phase === "error" ? "Plan unavailable." : "Loading plan…";
  if (!coach) {
    const activity = ready ? planning.review.activity : null;
    const hasWeek = ready && planning.days.some(item => item.activities.length);
    const agenda = ready && !activity ? renderAgenda(ctx) : "";
    const checkins = checkinSummary(ctx, activity);
    const squad = planning?.phase === "loading" ? "" : activity ? checkins + availability(ctx) : availability(ctx) + checkins;
    const followUp = activity ? renderFollowUp(ctx) + agendaActions(ctx) : "";
    const content = ready ? `${!activity ? agenda : ""}${hasWeek ? renderWeekPlot(ctx) : ""}${activity ? renderDayLoad(ctx) : ""}
      ${activity ? extraAverages(planning.teamPlayers.map(p => planning.gps.getActual(p.id, activity.id)).filter(Boolean)) : ""}
      ${!activity && previous ? `<p class="pr-last-session">${reviewLink(previous, escape,
        "Last measured session · " + dateLabel(previous.date) + " · " + escape(previous.title || previous.type) + " ›")}</p>` : ""}
      `.trim()
      : `<p role="status">${missing} ${planning?.phase === "error" ? action("plan-reload", "", "Retry") : ""}</p>`;
    return `<section class="pr-brief pr-panel pr-overview">
      ${renderDayHeading(ctx, day, activity, activities.length)}
      ${day.detachedPlan && ctx.canRead("schedule") ? `<p class="pr-quality-note">Unlinked Session Planner blocks excluded. ${action("view","data","Review source")}</p>` : ""}
      ${activity ? dailyCoverage(ctx) : ""}
      <div class="pr-brief-body">
        ${content ? `<div>${content}</div>` : ""}
        ${squad || activity ? `<aside>${followUp}
          ${activity ? '<div data-pr-meeting></div>' : ""}
          ${!activity && squad ? `<div class="pr-roundup">${squad}</div>` : ""}
        </aside>` : ""}
      </div>
      ${activity && squad ? `<div class="pr-roundup pr-details-row">${squad}</div>` : ""}
    </section>`;
  }
  return `<section class="pr-brief pr-panel pr-coaching">
    <header class="pr-brief-head">
      <div><p>Coach view${ready && planning.gps.sample ? " · Example GPS data" : ""} · ${dateLabel(date, { weekday: "long", day: "numeric", month: "long" })}</p>
      <h2>${escape((ready ? activities : day.events).filter(event => ["training", "recovery", "match"].includes(event.type))
        .map(event => event.title || event.type).join(" · ") || day.sessionType || "No session scheduled")}</h2></div>
      <strong>${escape(context.join(" · "))}</strong>
    </header>
    ${ready && activities.length > 1 ? `<div class="pr-day-options" role="group" aria-label="Briefing session">${activities.map(a =>
      action("overview-activity",escape(a.id),escape([a.time,a.title || a.type].filter(Boolean).join(" · ")),
        'aria-pressed="'+(a.id === planning.review.activity?.id)+'"')).join("")}</div>` : ""}
    ${ready && planning.review.activity ? `<section class="pr-coach-top"><div class="pr-coach-note"><div data-pr-meeting></div>
        ${ctx.canRead("medical-team") ? coachStatus(ctx) : ""}
        ${renderFollowUp(ctx)}</div>${coachPitch(ctx)}</section>` : ""}
    ${ready && activities.length ? briefingCoverage(planning,activities,date,ctx.today,day) : ""}
    <div class="pr-brief-body"><div>
      ${ready ? activities.map(item => sessionSummary(item, planning, escape)).join("") :
        `<p role="status">${missing} ${planning?.phase === "error" ? action("plan-reload", "", "Retry") : ""}</p>`}
      ${previous ? `<details class="pr-brief-previous"${activities.length ? "" : " open"}><summary>Last measured session this week · ${dateLabel(previous.date)}</summary>${sessionSummary(previous, planning, escape)}</details>` : ""}
      ${ready ? weekSummary(planning, date) : ""}
      <p class="pr-footnote">When players have both a plan and verified GPS, the session row compares those players. All other averages show their own coverage.</p>
    </div><aside>
      ${ready && activities.length ? `<div class="pr-day-options">${loadMetrics.map(m => action("overview-metric",m.key,m.short,'aria-pressed="'+(m.key === ctx.overviewMetric)+'"')).join("")}</div>` : ""}
      ${ready && !planning.review.activity ? renderFollowUp(ctx) : ""}
      ${planning?.phase === "loading" || !ctx.canRead("medical-team") ? "" : availability(ctx)}
      ${day.plan?.blocks.length ? `<details class="pr-brief-blocks"><summary>Session Planner · ${day.plan.blocks.length} blocks</summary>
        ${day.plan.blocks.map(block => `<div>${escape(block.title)} <b>${block.minutes == null ? "—" : block.minutes + " min"}</b></div>`).join("")}</details>` : ""}
    </aside></div>
  </section>`;
}
