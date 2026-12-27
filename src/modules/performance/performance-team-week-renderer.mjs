import { weekGrid } from "./performance-training.mjs";
import { reasonField } from "./performance-target-history.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";
import { availabilityLabels, dateLabel, participationStatus } from "./performance-overview.mjs";
import { activityFormKey, averageLoad, loadMetrics, parseLoadInput, planningRole, playerTargetInputPrefix, summarizeLoadTargets, summarizeSquadWeek } from "./performance-load-plan.mjs";
import { amountInput, dayAndActivity, metricHeader } from "./performance-load-plan-fields.mjs";
import { pairedSquadWeeks, targetAverageLabels } from "./performance-session-review-data.mjs";
import { matchExposure, renderSessionComparison, renderSessionReview } from "./performance-session-review.mjs";
import { renderTeamWeekMatrix } from "./performance-team-week-matrix.mjs";
import { formatGpsValue, gpsSummaryMetrics, renderGpsAvailability, renderGpsMetric } from "./performance-week-gps.mjs";

function weekGoals({ escape, draft, week, canEdit, readTeamInput, status, feedbackForm, teamPlayers, goalsOpen }, planned) {
  const playerCount = teamPlayers.length;
  const saved = draft.getWeekGoalPerPlayer(week);
  const editable = canEdit && playerCount > 0;
  return `<section class="pr-team-goals" id="pr-week-goals-panel" aria-labelledby="pr-team-goals-title"${goalsOpen ? "" : " hidden"}>
    <h3 id="pr-team-goals-title">Weekly training goals</h3>
    <form data-pr-load-form="week-goal" novalidate>
      <div class="pr-plan-reference-fields">
        ${loadMetrics.map((metric) => `<label><span>${metric.name}</span>${amountInput(
          metric, metric.key, saved[metric.key], `Weekly per-player ${metric.name}`, escape, editable,
          { typed: readTeamInput("week-goal", metric.key), focus: `week-goal:${metric.key}` }
        )}<small>Plan avg · ${formatGpsValue(averageLoad(planned[metric.key]), metric)}</small></label>`).join("")}
      </div>
      <div class="pr-plan-form-foot">
        <span>Training and recovery per player · excludes matches${playerCount ? ` · ${playerCount} players in the planning roster` : ""}.</span>
        ${editable ? '<button type="submit" class="pr-plan-primary" data-pr-focus="save-week-goals">Save weekly goals</button>' : ""}
      </div>
      <p class="pr-team-feedback" data-pr-team-feedback="week-goal" aria-hidden="true">${feedbackForm === "week-goal" ? escape(status) : ""}</p>
    </form>
  </section>`;
}

function aggregateCell(planned, metric, rosterSize, activityCount = 0, actual, pairedPlan, pairedActual) {
  const coverage = (summary, label) => activityCount
    ? `<small>${summary.entries} / ${activityCount * rosterSize} ${label}</small>`
    : "";
  return `<td><strong>${formatGpsValue(averageLoad(planned), metric)}</strong>
    <small>${planned.count} / ${rosterSize} players planned</small>${coverage(planned, "activity targets set")}
    ${actual ? `<small class="pr-gps-aggregate">GPS avg · ${formatGpsValue(averageLoad(actual), metric)}</small>
      <small>${actual.count} / ${rosterSize} players in GPS avg</small>${coverage(actual, "GPS activity values")}` : ""}
    ${pairedPlan?.count ? `<small class="pr-gps-aggregate">Paired avg · ${formatGpsValue(averageLoad(pairedPlan), metric)} plan / ${formatGpsValue(averageLoad(pairedActual), metric)} GPS</small>
      <small>${pairedPlan.count} / ${rosterSize} players · ${pairedPlan.entries} paired values</small>` : ""}
  </td>`;
}

function activityPicker(days, activityId, escape, editableActivity) {
  return `<label class="pr-plan-select">
    <span>Activity to edit</span>
    <select data-pr-team-activity data-pr-focus="team-activity-selector">
      <option value=""${activityId ? "" : " selected"}>Select an activity</option>
      ${days.flatMap((day) => day.activities.filter(({ id }) => editableActivity(id)).map((activity) => {
        const title = activity.title || activity.type;
        const context = activity.type === "match" ? " · Match estimate" : "";
        return `<option value="${escape(activity.id)}"${activity.id === activityId ? " selected" : ""}>${dateLabel(day.date)} · ${escape(title)}${context}</option>`;
      })).join("")}
    </select>
  </label>`;
}

function unitPicker(players, escape) {
  const units = [...new Set(players.map(p => positionGroup(p)).filter(Boolean))];
  if (!units.length) return "";
  return `<label class="pr-plan-select"><span>Select by unit</span><select data-pr-bulk-unit>
    <option value="">Select players</option>
    ${units.map(unit => `<option value="${escape(unit)}">${escape(unit)}</option>`).join("")}
  </select></label>`;
}

function targetHeaders(averages) {
  return averages.map(({ short, unit, key, session }) => `<th scope="col">${short} (${unit})
    <small data-pr-session-avg="${key}">${session}</small></th>`).join("");
}

function targetWeek(averages) {
  return `<details class="pr-average-detail pr-target-week">
    <summary>Training week averages</summary>
    <p>Average per player including unsaved changes. Matches are excluded.</p>
    <dl>${averages.map(({ key, short, week }) => `<div><dt>${short}</dt>
      <dd data-pr-week-avg="${key}">${week}</dd></div>`).join("")}</dl>
  </details>`;
}

function activityEditor(context) {
  const { escape, draft, players, teamPlayers, days, activityId, editableActivity, readTeamInput, status, feedbackForm, gps, showGps,
    reviewMode = false, review, recommendation, getTargetSource, matchGps } = context;
  const activity = days.flatMap((day) => day.activities).find(({ id }) => id === activityId);
  if (!players.length || !days.some(({ activities }) => activities.length)) return "";
  const waiting = players.length - teamPlayers.length;
  const note = waiting ? `<p class="pr-plan-explanation">${waiting} Squad profiles are waiting for sync.</p>` : "";
  if (!teamPlayers.length || !days.some(({ activities }) => activities.some(({ id }) => editableActivity(id)))) {
    return `<div class="pr-team-editor"><p class="pr-plan-explanation">Player targets become editable when Squad and Schedule have synced.</p></div>`;
  }
  const picker = activityPicker(days, activityId, escape, editableActivity);
  if (!activity) return `<div class="pr-team-editor">${picker}${note}</div>`;
  const formKey = activityFormKey(activity.id);
  const match = reviewMode && review.match;
  const showRecommendation = reviewMode && activity.type !== "match" && recommendation?.size > 0;
  const rows = teamPlayers.map((player) => {
    const targets = draft.getTargets(player.id, activity.id);
    const prefix = playerTargetInputPrefix(player.id);
    const role = planningRole(player);
    const measured = showGps ? gps.getActual(player.id, activity.id) : null;
    const name = escape(player.name);
    const groupSelector = reviewMode
      ? `<input type="checkbox" class="pr-review-select-player" data-pr-role="${escape(positionGroup(player))}" name="selected-player" value="${escape(player.id)}" aria-label="Select ${name} for group targets">`
      : "";
    return `<tr><th scope="row"><div class="pr-review-player-name">${groupSelector}<span>${name}${role ? `<small class="pr-team-role">${escape(role)}</small>` : ""}</span></div></th>
      ${match ? `<td class="pr-target-context"><small>Match GPS</small> ${matchExposure(matchGps, player.id, match)}</td>` : ""}
      ${showRecommendation ? `<td class="pr-target-context">${availabilityLabels[participationStatus(recommendation.get(player.id))]}</td>` : ""}
      ${loadMetrics.map((metric) => {
        const field = prefix + metric.key;
        const typed = readTeamInput(formKey, field);
        const plannedMarkup = amountInput(metric, field, targets?.[metric.key], `${player.name} ${metric.name}`, escape, true, {
          typed, focus: `team-target:${field}`,
        });
        const planned = typed === undefined ? targets?.[metric.key] : parseLoadInput(typed, metric);
        const source = getTargetSource(activity.id, field) || "";
        const showActual = showGps && (!reviewMode || Number.isFinite(measured?.metrics?.[metric.key]));
        return `<td class="pr-target-value">${showActual ? renderGpsMetric(plannedMarkup, planned, measured, metric) : plannedMarkup}
          ${reviewMode ? `<small class="pr-review-target-source" data-pr-target-source>${source}</small>` : ""}</td>`;
      }).join("")}</tr>`;
  }).join("");

  const averages = reviewMode ? targetAverageLabels(days, teamPlayers, activity.id, draft, readTeamInput) : null;
  const feedback = `<p class="pr-team-feedback" data-pr-team-feedback="team-activity" aria-hidden="true">${feedbackForm === "team-activity" ? escape(status) : ""}</p>`;
  const save = '<button type="submit" class="pr-plan-primary" data-pr-focus="save-team-targets">Save player targets</button>';
  return `<section class="pr-team-editor${reviewMode ? " pr-review-editor" : ""}" aria-labelledby="pr-team-target-title">
    <header class="pr-team-editor-head"><h3 id="pr-team-target-title">Player targets</h3>${reviewMode ? "" : picker}</header>
    ${note}
    <form data-pr-load-form="team-activity" data-pr-activity-id="${escape(activity.id)}" novalidate>
      ${reviewMode ? `<div class="pr-target-actions">
        <details class="pr-group-targets"><summary>Set group targets</summary>` : ""}
      <div class="pr-team-bulk">
        <div class="pr-plan-reference-fields">
          ${loadMetrics.map((metric) => {
            const name = "bulk-" + metric.key;
            return `<label><span>${metric.name}</span>${amountInput(metric, name, null, `All players ${metric.name}`, escape, true, {
              typed: readTeamInput(formKey, name), focus: name,
            })}</label>`;
          }).join("")}
        </div>
        <div class="pr-review-bulk-actions">
          ${reviewMode ? unitPicker(teamPlayers, escape) : ""}
          <button type="button" data-pr-action="plan-team-fill" class="pr-team-secondary">Fill empty targets</button>
          ${reviewMode ? '<button type="button" data-pr-action="plan-team-fill-selected" class="pr-team-secondary">Replace targets for selected players</button>' : ""}
        </div>
      </div>
      <p class="pr-plan-explanation">Enter a team proposal to fill empty targets.${reviewMode ? " Check player rows to apply a group adjustment to just those players." : ""}</p>
      ${reviewMode ? `<section data-pr-reuse class="pr-reuse"></section></details>
        ${targetWeek(averages)}
        <div class="pr-target-save">${reasonField(true)}${save}</div>
      </div>${feedback}` : ""}
      <div class="pr-plan-table-wrap"><table class="pr-plan-table${reviewMode ? " pr-review-edit-table" : ""}" aria-label="Player targets for selected activity">
        <thead><tr><th scope="col">Player${reviewMode ? "<small>Session avg · players</small>" : ""}</th>${match ? '<th scope="col">Match GPS time</th>' : ""}
        ${showRecommendation ? '<th scope="col">Availability</th>' : ""}${reviewMode ? targetHeaders(averages) : metricHeader()}</tr></thead><tbody>${rows}</tbody>
      </table></div>
      <div class="pr-plan-form-foot">
        <span>Blank means no target set. Use 0 for planned zero.</span>
        ${reviewMode ? "" : reasonField() + save}
      </div>
      ${reviewMode ? "" : feedback}
    </form>
  </section>`;
}

function renderActivitySummary(context, activities, plannedWeeks, actualWeeks, getActual, paired) {
  const { escape, draft, players, teamPlayers, days, canEdit, activityId, editableActivity, showGps } = context;
  const rosterSize = players.length;
  const rows = days.flatMap((day) => {
    if (!day.activities.length) return [`<tr class="pr-plan-rest"><th scope="row">${dayAndActivity(day, null, escape)}</th><td colspan="3">—</td></tr>`];
    return day.activities.map((activity) => {
      const summary = summarizeLoadTargets(players.map((player) => draft.getTargets(player.id, activity.id)));
      const actual = showGps ? summarizeLoadTargets(players.map(({ id }) => getActual(id, activity.id))) : null;
      const active = activity.id === activityId;
      return `<tr><th scope="row">${dayAndActivity(day, activity, escape)}
        ${canEdit && teamPlayers.length && editableActivity(activity.id) ? `<button type="button" data-pr-action="plan-team-activity" data-pr-value="${escape(activity.id)}"
          aria-pressed="${active}" aria-label="Edit player targets for ${escape(activity.title || activity.type)} on ${dateLabel(day.date)}"
          class="pr-plan-reference-link pr-team-row-action">${active ? "Editing player targets" : "Edit player targets"}</button>` : ""}</th>
        ${loadMetrics.map((metric) => aggregateCell(summary[metric.key], metric, rosterSize, 0, actual?.[metric.key])).join("")}</tr>`;
    });
  }).join("");

  return `<p class="pr-plan-explanation">Averages use players with a value for that metric. Weekly averages use each player’s weekly subtotal.${showGps ? " Paired weekly averages use the same player and activity values on both sides." : ""}</p>
    <div class="pr-plan-table-wrap"><table class="pr-plan-table"><thead><tr><th scope="col">Activity · Periodization</th>${metricHeader()}</tr></thead>
    <tbody>${rows}</tbody>
    <tfoot>${[["training", "Training week"], ["matches", "Match estimates"]].map(([key, label]) => {
      const activityCount = activities.filter(({ type }) => (type === "match") === (key === "matches")).length;
      return `<tr><th scope="row">${label} <small>Average per player</small></th>
        ${loadMetrics.map((metric) => aggregateCell(
          plannedWeeks[key][metric.key], metric, rosterSize, activityCount, actualWeeks?.[key][metric.key],
          paired?.plan[key][metric.key], paired?.actual[key][metric.key]
        )).join("")}</tr>`;
    }).join("")}</tfoot></table></div>
    ${canEdit ? activityEditor(context) : ""}`;
}

const sessionViews = [["review", "Session review"], ["compare", "Compare"], ["grid", "Week grid"]];
const planningViews = [["activities", "By activity"], ["players", "By player"]];

function viewButtons(views, teamView) {
  return views.map(([id, label]) =>
    `<button type="button" data-pr-action="plan-team-view" data-pr-value="${id}" data-pr-focus="team-view:${id}" aria-pressed="${teamView === id}">${label}</button>`
  ).join("");
}

export function planningShortcuts(teamView) {
  return teamView === "compare" ? viewButtons(planningViews, teamView) : "";
}

export function teamViewTools({ teamView, goalsOpen, canEdit, teamPlayers, showGps }) {
  const editLayout = teamView === "activities" || teamView === "players";
  return `<div class="pr-team-view-tools">
      <div class="pr-plan-switches" role="group" aria-label="Team week layout">
        ${viewButtons(sessionViews, teamView)}
        ${teamView === "compare" ? "" : viewButtons(planningViews, teamView)}
      </div>
      ${teamView !== "compare" ? `<button class="pr-plan-reference-link pr-review-goals-link" type="button" data-pr-action="plan-week-goals"
        data-pr-focus="week-goals" aria-expanded="${goalsOpen}" aria-controls="pr-week-goals-panel">
        ${goalsOpen ? "Hide goals" : canEdit && teamPlayers.length ? "Edit weekly goals" : "View weekly goals"}
      </button>` : ""}
      ${editLayout || teamView==="grid" ? `<button class="pr-team-secondary pr-team-gps-toggle" type="button" data-pr-action="plan-team-gps" data-pr-focus="team-gps" aria-pressed="${showGps}">Plan vs GPS</button>` : ""}
    </div>`;
}

export function renderTeamWeek(context) {
  const { days, draft, players, teamView, gps, showGps } = context;
  const activities = days.flatMap((day) => day.activities);
  const plannedWeeks = summarizeSquadWeek(players, activities, draft.getTargets);
  const getActual = (playerId, activityId) => gpsSummaryMetrics(gps.getActual(playerId, activityId));
  const actualWeeks = showGps && teamView === "activities" ? summarizeSquadWeek(players, activities, getActual) : null;
  const editLayout = teamView === "activities" || teamView === "players";
  const paired = actualWeeks && gps.hasRows ? pairedSquadWeeks(players, activities, draft.getTargets, gps) : null;
  return `${teamView !== "compare" ? weekGoals(context, plannedWeeks.training) : ""}
    ${editLayout && showGps ? renderGpsAvailability(gps) : ""}
    ${teamView === "grid" ? weekGrid(context) : teamView === "review" ? renderSessionReview(context, activityEditor) : teamView === "compare" ? renderSessionComparison(context) : teamView === "players"
      ? renderTeamWeekMatrix(context) : renderActivitySummary(context, activities, plannedWeeks, actualWeeks, getActual, paired)}`;
}
