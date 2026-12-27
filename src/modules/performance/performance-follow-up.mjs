import { createSessionComparison } from "./performance-session-review-data.mjs";
import { loadMetrics, averageLoad, summarizeSquadWeek } from "./performance-load-plan.mjs";
import { dateLabel } from "./performance-overview.mjs";
import { formatGpsValue, deltaText } from "./performance-week-gps.mjs";

export function renderFollowUp({planning, overviewMetric, escape, view, date, today}) {
  const {teamPlayers,review,draft,gps,days} = planning;
  const {activity} = review;
  const coach = view === "coach";
  const next = days.flatMap(day => day.activities).find(a => a.type !== "match" &&
    (a.date > date || (a.date === date && activity?.time && a.time && a.time > activity.time)));
  const nextGoals = next && summarizeSquadWeek(teamPlayers, [next], draft.getTargets).training;
  const preview = next && (coach || next.date !== date) ? `<section class="pr-next-training"><h3>Next training this week</h3>
    <p>${dateLabel(next.date)} · ${escape(next.title || next.type)}${next.minutes == null ? "" : " · "+next.minutes+" min"}</p>
    <small>${loadMetrics.flatMap(metric => {
      const data = nextGoals[metric.key];
      return data.count ? [metric.short+" "+formatGpsValue(averageLoad(data),metric)+" ("+data.count+")"] : [];
    }).join(" · ") || "No individual targets set"}</small>
    ${coach ? "" : `<button type="button" class="pr-link" data-pr-action="open-review" data-pr-value="${escape(next.id)}" data-pr-date="${next.date}">Open next session</button>`}</section>` : "";
  if (!activity) return preview;
  const metric = loadMetrics.find(m => m.key === overviewMetric) || loadMetrics[0];
  const summary = createSessionComparison(teamPlayers, activity.id, metric, draft.getTargets, gps);
  const held = summary.rows.filter(r => r.status === "Zones unconfirmed").length;
  const paired = summary.rows.filter(r => r.comparable && Number.isFinite(r.plan));
  const ordered = paired.filter(r => r.plan !== r.actual)
    .sort((a,b) => Math.abs(b.actual-b.plan) - Math.abs(a.actual-a.plan));
  if (!coach && !paired.length && !held) return preview;
  const targeted = summary.rows.filter(row=>Number.isFinite(row.plan)).length;
  const measured = summary.rows.filter(row=>Number.isFinite(row.actual)).length;
  const reason = paired.length ? "All paired readings match their targets." :
    held ? "Speed definitions need review." : activity.date > today ? "Follow-up opens after training." :
    gps.status !== "ready" ? "GPS unavailable." : !measured ? "Waiting for session GPS." :
    !targeted ? "GPS is available. No individual targets were set." : "Targets and GPS refer to different players.";
  return `<div class="pr-follow">
    <header><h3>Follow up</h3><span>${metric.short} · ${coach ? paired.length ? paired.length+" players compared" : targeted+" of "+teamPlayers.length+" planned" : paired.length+" paired"}</span></header>
    <small>${escape(activity.title || activity.type)} · ${ordered.length ? "Largest gaps to individual targets" : reason}</small>
    ${ordered.slice(0,3).map(({player,plan,actual}) => {
      const number = player.number == null || player.number === "" ? "·" : escape(String(player.number));
      const content = `<span class="pr-kit" aria-hidden="true">${number}</span><span><strong>${escape(player.name)}</strong>
        <small>${formatGpsValue(actual,metric)} of ${formatGpsValue(plan,metric)}</small></span>
        <b>${deltaText(actual,plan,metric)}</b>`;
      return coach ? `<div class="pr-gap">${content}</div>` :
        `<button class="pr-gap" type="button" data-pr-action="player" data-pr-value="${escape(player.id)}">${content}</button>`;
    }).join("")}
    ${held ? `<p class="pr-hold">${held} on hold · confirm ${metric.short} zones</p>` : ""}
  </div>${preview}`;
}

export function playerPass({planning,date,escape},player) {
  if (planning?.phase !== "ready" || !planning.review.activity) return "";
  const {activity} = planning.review;
  const row = planning.gps.getActual(player.id, activity.id);
  const data = [["GPS time",row?.sessionDurationMinutes,"min"], ["HML",row?.metrics.hml,"m"],
    ["Top speed",row?.metrics.maxSpeed,"km/h"], ["Acc",row?.metrics.accelerations,""], ["Dec",row?.metrics.decelerations,""]]
    .filter(([, value]) => Number.isFinite(value));
  return `<section class="pr-pass-player"><header><h3>${planning.review.day.activities.length > 1 ? "Session load" : escape(activity.title || activity.type)}</h3>
    <button class="pr-link" type="button" data-pr-action="compare-player" data-pr-value="${escape(player.id)}" data-pr-date="${date}">Compare with position and team</button></header>
    <table class="pr-brief-table"><thead><tr><th>Measure</th><th>Plan</th><th>GPS</th><th>Δ</th></tr></thead>
    <tbody>${loadMetrics.map(metric => {
      const {rows:[r],count} = createSessionComparison([player],activity.id,metric,planning.draft.getTargets,planning.gps);
      return `<tr><th scope="row">${metric.short}</th><td>${formatGpsValue(r.plan,metric)}</td>
        <td>${r.status === "Zones unconfirmed" ? "Check zones" : formatGpsValue(r.actual,metric)}</td>
        <td>${count ? deltaText(r.actual,r.plan,metric) : "—"}</td></tr>`;
    }).join("")}</tbody></table>
    ${data.length ? `<dl class="pr-person-session-data">${data.map(([name, value, unit]) =>
      `<div><dt>${name}</dt><dd>${Number(value.toFixed(1))} <small>${unit}</small></dd></div>`).join("")}</dl>` : ""}
    ${planning.canEdit ? `<details data-pr-target-history data-player="${escape(player.id)}" data-week="${planning.week}" data-activity="${escape(activity.id)}">
      <summary>Target history · last 10 versions</summary><ol aria-live="polite"></ol></details>` : ""}
    </section>`;
}
