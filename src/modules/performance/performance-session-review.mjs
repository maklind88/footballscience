import { sessionTools, daySources } from "./performance-session-tools.mjs";
import { sessionResponses } from "./performance-session-responses.mjs";
import { loadMetrics, planningRole, previewTeamTargets } from "./performance-load-plan.mjs";
import { availabilityLabels, dateLabel, participationStatus } from "./performance-overview.mjs";
import { createSessionComparison, trainingPlanAverages } from "./performance-session-review-data.mjs";
import { renderComparisonTable } from "./performance-session-comparison.mjs";
import { deltaText, formatGpsValue } from "./performance-week-gps.mjs";

const title = (activity) => activity.title || (activity.type === "match" ? "Match" : "Training");
const timeFormat = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });

function weekStrip({ days, review, escape }) {
  return `<div role="group" aria-label="Week days" class="pr-review-days">
    ${days.map((day) => {
      const selected = day.date === review.day.date;
      const hasMatch = day.activities.some(({ type }) => type === "match");
      const [firstActivity] = day.activities;
      const label = day.activities.length > 1 ? `${day.activities.length} activities`
        : firstActivity ? (hasMatch ? `Match · ${title(firstActivity)}` : title(firstActivity))
          : day.events[0]?.title || "No activity";
      return `<button type="button" data-pr-action="plan-review-day" data-pr-value="${day.date}"
        data-pr-focus="review-day:${day.date}" aria-pressed="${selected}" data-active="${Boolean(firstActivity || day.events.length)}" title="${escape(label)}"${hasMatch ? ' class="pr-review-match-day"' : ""}>
        <span>${dateLabel(day.date, { weekday: "short" })} <strong>${dateLabel(day.date, { day: "numeric" })}</strong>
          ${day.matchContext ? `<small>${escape(day.matchContext)}</small>` : ""}</span>
        <span class="pr-review-day-type">${escape(label || "Other activity")}</span>
      </button>`;
    }).join("")}
  </div>`;
}

function activityButton(activity, label, escape, inWeek = true) {
  return `<button type="button" class="pr-plan-reference-link" data-pr-action="${inWeek ? "plan-review-activity" : "plan-review-jump"}"
    data-pr-value="${escape(activity.id)}" data-pr-date="${escape(activity.date)}"
    data-pr-focus="review-activity:${escape(activity.id)}">${escape(label)}</button>`;
}

function emptyDay(day, days, escape) {
  const sessions = days.flatMap(item => item.activities);
  const actions = sessions.length
    ? sessions.map(item => activityButton(item, `${dateLabel(item.date)} · ${title(item)}`, escape)).join("")
    : '<button type="button" class="pr-plan-reference-link" data-pr-action="view" data-pr-value="microcycle">View week structure ›</button>';
  return `<p class="pr-review-empty">${dateLabel(day.date)} · No training or match scheduled.</p>
    <div class="pr-source-links" role="group" aria-label="Other sessions this week">${actions}</div>`;
}

function recentFixture(activity, other) {
  return other && Math.abs(Date.parse(activity.date) - Date.parse(other.date)) <= 7 * 86400000;
}

function sessionHeading(context) {
  const { review: { day, activity, match, followingTraining }, escape, canEdit, editableActivity, teamPlayers, reviewEditing } = context;
  const inWeek = (item) => context.days.some(({ date }) => date === item.date);
  const details = [dateLabel(day.date), activity.time, day.matchContext, activity.physicalLoad,
    activity.minutes != null ? `${activity.minutes} min planned${day.plan?.hasUntimedBlocks ? " (timed blocks)" : ""}` : null].filter(Boolean);
  return `${day.activities.length > 1 ? `<div role="group" aria-label="Sessions on selected day" class="pr-review-day-sessions">
    ${day.activities.map((item) => item.id === activity.id ? `<strong>${escape(title(item))}</strong>` : activityButton(item, title(item), escape)).join("")}
  </div>` : ""}
  <div class="pr-review-session-head">
    <div>
      <h3>${escape(title(activity))}</h3>
      <div class="pr-review-session-meta">${escape(details.join(" · "))}</div>
      ${!reviewEditing && recentFixture(activity, match) && match.id !== activity.id ? `<div class="pr-review-fixture">Previous match <span>${escape(dateLabel(match.date))} ·
        ${activityButton(match, title(match), escape, inWeek(match))}</span></div>` : ""}
      ${!reviewEditing && recentFixture(activity, followingTraining) ? `<div class="pr-review-fixture">Next training <span>${dateLabel(followingTraining.date)} ·
        ${activityButton(followingTraining, title(followingTraining), escape, inWeek(followingTraining))}</span></div>` : ""}
    </div>
    ${!reviewEditing && canEdit && teamPlayers.length && editableActivity(activity.id) ? `<button type="button"
      class="pr-plan-primary pr-review-edit" data-pr-action="plan-review-edit"
      data-pr-focus="review-edit" data-pr-value="${escape(activity.id)}">Edit player targets</button>` : ""}
  </div>`;
}

function weekDetail({ days, players, draft }, metric) {
  const { count, total } = trainingPlanAverages(days, players, draft.getTargets)[metric.key];
  return `<div><dt>Training week plan avg</dt><dd data-pr-review-week-avg>${formatGpsValue(count ? total / count : null, metric)}</dd>
    <small>${count} of ${players.length} players planned</small></div>`;
}

function analysis(context, metric, comparison) {
  const { gps, players, review, draft } = context;
  const activityId = review.activity.id;
  const planned = players.map(({ id }) => draft.getTargets(id, activityId)?.[metric.key]).filter(Number.isFinite);
  const planAverage = planned.length ? planned.reduce((total, value) => total + value, 0) / planned.length : null;
  const sources = {
    "not-connected": "GPS source not connected",
    unavailable: "GPS source unavailable",
    ready: gps.sample ? "Example GPS data" : "Linked GPS data",
  };
  const measured = comparison.rows.map(({ actual }) => actual).filter(Number.isFinite);
  const measuredAverage = measured.length ? measured.reduce((total, value) => total + value, 0) / measured.length : null;
  const unconfirmed = comparison.rows.filter(row => row.status === "Zones unconfirmed").length;
  const explanation = gps.status !== "ready" ? sources[gps.status]
    : unconfirmed ? "Speed zones unconfirmed" : !measured.length ? "No verified GPS for this measure"
      : !planned.length ? "No targets for this measure" : "Plan and GPS cover different players";
  const stat = (label, value) => `<div class="pr-session-stat"><span>${label}</span><strong>${value}</strong></div>`;
  const values = comparison.count
    ? stat("Plan", formatGpsValue(comparison.plan, metric)) + stat("GPS", formatGpsValue(comparison.actual, metric)) +
      stat("Difference", deltaText(comparison.actual, comparison.plan, metric))
    : planned.length ? stat(planned.length===1?"Individual plan":"Session plan avg", formatGpsValue(planAverage, metric))
      : measured.length ? stat(measured.length===1?"Individual GPS":"Session GPS avg", formatGpsValue(measuredAverage, metric)) : "";
  const coverage = comparison.count ? `${comparison.count} of ${players.length} players comparable`
    : planned.length ? `${planned.length} of ${players.length} players planned`
      : measured.length ? `${measured.length} of ${players.length} players measured` : "No player targets";
  return `<div class="pr-review-summary">
    <div class="pr-review-measures" role="group" aria-label="Review measure">
      ${loadMetrics.map(({ key, short }) => `<button type="button" data-pr-action="plan-review-metric"
        data-pr-value="${key}" data-pr-focus="review-metric:${key}" aria-pressed="${key === metric.key}">${short}</button>`).join("")}
    </div>
    ${values}
    <div class="pr-session-coverage">
      <strong>${coverage}</strong>
      <span>${comparison.count===1 ? "One individual comparison" : comparison.count ? "Average per player" : explanation}</span>
      ${unconfirmed ? '<button type="button" class="pr-link" data-pr-action="view" data-pr-value="data">Check zones ›</button>' : ""}
    </div>
    <details class="pr-average-detail">
      <summary>Averages</summary>
      <p>${sources[gps.status]} · ${comparison.count} of ${players.length} players comparable. Training week excludes matches.</p>
      <dl>
        <div><dt>Session GPS avg</dt><dd>${formatGpsValue(measuredAverage, metric)}</dd><small>${measured.length} of ${players.length} players measured</small></div>
        <div><dt>Session plan avg</dt><dd>${formatGpsValue(planAverage, metric)}</dd><small>${planned.length} of ${players.length} players planned</small></div>
        ${weekDetail(context, metric)}
      </dl>
    </details>
  </div>`;
}

export function matchExposure(gps, playerId, match) {
  const duration = match && gps?.getActual(playerId, match.id)?.sessionDurationMinutes;
  return Number.isFinite(duration) ? `${timeFormat.format(duration)} min` : "—";
}

function renderDayPlan(context) {
  const {review:{day,activity},escape} = context;
  const blocks = day.plan?.blocks;
  if (activity.type === "match" || !blocks?.length) return "";
  return `<details class="pr-review-day-plan">
    <summary>Day plan <span>· Session Planner · ${blocks.length} blocks</span></summary>
    ${daySources(context)}
    <ul>${blocks.map(({ title, minutes }) => `<li><span>${escape(title)}</span>
      <span>${minutes == null ? "—" : `${timeFormat.format(minutes)} min`}</span></li>`).join("")}</ul>
  </details>`;
}

function renderSessionRpe(view, { average, status }, activity, escape) {
  if (!view) return "";
  return `<div class="pr-review-rpe" aria-label="Session RPE">
    <strong>Session RPE</strong>
    ${average === null ? "" : `<b>${timeFormat.format(average)} / 10 average</b>`}
    <span role="status">${status}</span>
    ${activity ? `<button type="button" class="pr-plan-reference-link" data-pr-action="session-checkins"
      data-pr-value="${escape(activity.id)}" data-pr-date="${escape(activity.date)}">Manage session RPE</button>` : ""}
    <details><summary>RPE tools</summary>
    ${activity ? '<button type="button" class="pr-plan-reference-link" data-pr-action="view" data-pr-value="exposure">Minutes &amp; session load</button>' : ""}
    ${view.phase === "loading" ? "" : `<button type="button" class="pr-plan-reference-link" data-pr-action="checkins-refresh"
      data-pr-focus="review-rpe-refresh">Refresh RPE</button>`}
    </details>
  </div>`;
}

function comparisonTable(context, metric, comparison, ratings) {
  const { review: { match, activity }, escape, matchGps, recommendation, draft, canEdit, readTeamInput } = context;
  const showRecommendation = activity.type !== "match" && recommendation?.size > 0;
  const hasResults = comparison.rows.some(row => context.gps.getActual(row.player.id, activity.id));
  const rows = comparison.rows.map(({ player, plan, actual, comparable, status }) => {
    const role = planningRole(player);
    const target = canEdit ? previewTeamTargets(draft, player.id, activity.id, readTeamInput)[metric.key] : plan;
    const changed = !Object.is(target ?? null, plan ?? null);
    const recommendationLabel = showRecommendation ? availabilityLabels[participationStatus(recommendation.get(player.id))] : "";
    const rpe = ratings?.get(player.id);
    const rpeCell = Number.isInteger(rpe) ? `${rpe} / 10` : ratings?.has(player.id) ? "Pending" : "—";
    return `<tr><th scope="row"><button class="pr-plan-reference-link" type="button" data-pr-action="plan-player"
      data-pr-value="${escape(player.id)}">${escape(player.name)}</button>${role ? `<small>${escape(role)}</small>` : ""}</th>
      <td>${formatGpsValue(plan, metric)}${changed ? `<small>Draft ${formatGpsValue(target, metric)}</small>` : ""}</td>
      <td>${formatGpsValue(actual, metric)}</td>
      ${context.reviewCheckins ? `<td>${rpeCell}</td>` : ""}
      ${hasResults ? `<td>${comparable && Number.isFinite(plan) ? deltaText(actual, plan, metric) : "—"}</td>
        <td class="pr-review-row-note">${status || "Comparable"}</td>` : ""}
      ${match ? `<td>${matchExposure(matchGps, player.id, match)}</td>` : ""}
      ${showRecommendation ? `<td>${recommendationLabel}</td>` : ""}
    </tr>`;
  }).join("");
  return `<div class="pr-review-table-wrap" tabindex="0" role="region" aria-label="Scrollable session comparison">
    <table class="pr-review-table" aria-label="Session player comparison">
      <thead><tr><th scope="col">Player</th><th scope="col">Plan</th><th scope="col">GPS</th>
        ${context.reviewCheckins ? '<th scope="col">RPE</th>' : ""}
        ${hasResults ? '<th scope="col">Δ</th><th scope="col">Comparison</th>' : ""}
        ${match ? '<th scope="col">Match GPS time</th>' : ""}
        ${showRecommendation ? '<th scope="col">Availability</th>' : ""}
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

export function renderSessionReview(context, renderEditor) {
  const { review: { activity, day, match }, reviewMetric, reviewEditing, teamPlayers: players, reviewCheckins } = context;
  const strip = weekStrip(context);
  if (!activity) return strip + emptyDay(day, context.days, context.escape);
  const metric = loadMetrics.find(({ key }) => key === reviewMetric);
  const header = strip + sessionHeading(context);
  const showMatch = recentFixture(activity, match) && players.some(({ id }) =>
    Number.isFinite(context.matchGps?.getActual(id, match.id)?.sessionDurationMinutes));
  if (!showMatch) context = { ...context, review: { ...context.review, match: null } };
  if (reviewEditing) return `<section class="pr-session-review is-editing" aria-label="Session review">
    <header class="pr-edit-heading">
      <h2>Player targets <span>${context.weekLabel}${context.persisted ? "" : " · Draft in this tab"}</span></h2>
      <button type="button" class="pr-plan-reference-link" data-pr-action="plan-review-edit"
        data-pr-focus="review-edit" data-pr-value="">Back to review</button>
    </header>
    ${header}
    ${renderEditor({ ...context, showGps: true, reviewMode: true })}
  </section>`;
  const comparison = createSessionComparison(players, activity.id, metric, context.draft.getTargets, context.gps);
  const rpeActivity = reviewCheckins?.activities?.find(({ id }) => id === activity.id);
  const responses = sessionResponses(reviewCheckins, activity.id, players, rpeActivity);
  return `<section class="pr-session-review" aria-label="Session review">
    ${header}
    ${analysis({ ...context, players }, metric, comparison)}
    <div class="pr-session-extras">
      ${renderDayPlan(context)}
      ${renderSessionRpe(reviewCheckins, responses, rpeActivity, context.escape)}
    </div>
    ${sessionTools(context,responses.ratings)}
    ${context.review.match ? '<p class="pr-review-minute-note">Match GPS time is the recorded device session. Official playing minutes are unavailable.</p>' : ""}
    ${players.length ? comparisonTable(context, metric, comparison, responses.ratings) : '<p class="pr-review-empty">No Squad players for this week.</p>'}
  </section>`;
}

export function renderSessionComparison(context) {
  const { review: { activity, day }, reviewDays, escape, teamPlayers, selected } = context;
  const strip = weekStrip({ ...context, days: reviewDays });
  if (!activity) return strip + emptyDay(day, reviewDays, escape);
  const activities = day.activities.length > 1 ? `<div role="group" aria-label="Sessions on selected day" class="pr-review-day-sessions">
    ${day.activities.map((item) => item.id === activity.id ? `<strong>${escape(title(item))}</strong>` : activityButton(item, title(item), escape)).join("")}
    </div>` : "";
  return `<section class="pr-session-comparison" aria-label="Squad GPS comparison">
    ${strip}${activities}<div data-pr-comparison-body>${renderComparisonTable({
      ...context, players: teamPlayers, selected: teamPlayers.find(({ id }) => id === selected?.id) ?? teamPlayers[0],
    })}</div>
  </section>`;
}
