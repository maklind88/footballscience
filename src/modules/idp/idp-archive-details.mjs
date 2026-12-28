import { escapeHtml as esc, newestFirst } from "./idp-view-helpers.mjs";
import { formatGoalDate, formatGoalValue } from "./idp-goal-progress.mjs";
import { formatIdpClipLinkLabel } from "./idp-clip-bank-renderer.mjs";
import { isPersistedIdpPlayerBoardInterventionId } from "./idp-player-board-helpers.mjs";
import { reviewHistoryRows } from "./idp-review.mjs";
import { reflectionView } from "./idp-focus-mode.mjs";
import { historyFeedbackRows } from "./idp-history-feedback.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";

function group(label, rows, render) {
  if (!rows.length) return "";
  return `<section><h4>${esc(label)} <span>${rows.length}</span></h4>
    ${rows.map(row => `<div>${render(row)}</div>`).join("")}</section>`;
}

function text(value) {
  return value ? `<p>${esc(value)}</p>` : "";
}

function entry(title, date = "") {
  return `<div class="idp-archive-caption"><strong>${esc(title)}</strong>
    ${date ? `<small>${esc(formatGoalDate(date))}</small>` : ""}</div>`;
}

function goalProgress(goal) {
  const values = [];
  if (goal.currentValue != null) values.push(`Current ${formatGoalValue(goal.currentValue, goal.unit)}`);
  if (goal.targetValue != null) values.push(`Target ${formatGoalValue(goal.targetValue, goal.unit)}`);
  return text([goal.metricLabel, goal.cadence, ...values].filter(Boolean).join(" · "));
}

function reflectionRows(focus, goal, clip, options) {
  const feedback = options.playerFeedback;
  if (!options.canEdit || !canSharePlayerDevelopment(options) || feedback?.status !== "ready") return [];
  const links = new Map([[focus.id, { goal, clip }]]);
  const linked = reflectionView({ focuses: [focus], selected: focus, links }, feedback);
  return newestFirst(historyFeedbackRows(linked.feedback.entries), "sortDate");
}

function focusGroups(item, current, archived, options) {
  const linked = row => row.focusId === item.id;
  const links = (field, kind) => {
    const rows = [...current(field), ...archived.filter(row => row.kind === kind)].filter(linked);
    return [...new Map(rows.map(row => [row.id, row])).values()];
  };
  const goals = links("goals", "goal");
  const exercises = links("interventions", "exercise").filter(row => isPersistedIdpPlayerBoardInterventionId(row.id));
  const notes = newestFirst(current("evidence").filter(linked));
  const clipIds = new Set(notes.filter(row => row.evidenceType === "Video Clip").map(row => row.clipBankItemId));
  const clips = current("clipBank").filter(row => row.linkedFocusId === item.id || clipIds.has(row.id));
  const reviews = newestFirst(current("reviews").filter(linked));
  const reflections = reflectionRows(item, goals, clips, options);
  const linkedTitle = row => entry(row.title + (row.archivedAt ? " · Archived" : ""));
  return [
    group("Goals", goals, row => linkedTitle(row) + goalProgress(row)),
    group("Exercises", exercises, linkedTitle),
    group("Videos", clips, row => text(formatIdpClipLinkLabel(row))),
    group("Observations", notes, row => entry(row.evidenceType, row.createdAt) + text(row.note)),
    group("Reviews", reviews, row => entry("Review", row.createdAt) + reviewHistoryRows(row)
      .filter(field => field.label !== "Focus").map(field => text(field.label + " · " + field.value)).join("")),
    group("Player reflections", reflections, row => entry("FS Player", row.day) + text(row.feedback.message)),
  ].join("");
}

function goalDetails(item, current) {
  const checkins = current("goalCheckins").filter(row => row.goalId === item.id && row.entrySource !== "player_attempts");
  return goalProgress(item) + group("Coach check-ins", newestFirst(checkins, "checkinOn"), row => {
    const summary = [formatGoalValue(row.value, item.unit), row.confidence ? `Confidence ${row.confidence}/5` : ""];
    return entry(summary.filter(Boolean).join(" · "), row.checkinOn || row.createdAt) + text(row.note);
  });
}

export function renderArchiveDetails(item, detail = {}, archiveItems = [], options = {}) {
  const playerId = detail.profile?.playerId;
  const owned = row => row?.id && (!row.playerId || row.playerId === playerId);
  if (!playerId || !owned(item)) return "";
  const current = field => (detail[field] || []).filter(row => owned(row) && !row.deletedAt && !row.deleted_at
    && !/^(archived|deleted|hidden)$/i.test(row.status));
  const archived = archiveItems.filter(owned);
  let body = text(item.description);
  if (item.kind === "focus") {
    body += focusGroups(item, current, archived, options);
  } else {
    const focus = current("focuses").find(row => row.id === item.focusId)
      || archived.find(row => row.kind === "focus" && row.id === item.focusId);
    if (focus) body += text("Focus · " + focus.title);
    if (item.kind === "goal") body += goalDetails(item, current);
    if (item.kind === "exercise") {
      body += text(item.objective);
      if (item.coachingCue) body += entry("Coaching cue") + text(item.coachingCue);
    }
  }
  return `<div class="idp-archive-breakdown">${body || text("No additional details recorded.")}</div>`;
}
