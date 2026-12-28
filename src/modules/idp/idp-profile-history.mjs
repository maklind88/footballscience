import { renderIdpPlayerSharingButton } from "./idp-player-sharing.mjs";
import {
  escapeHtml,
  normalizeText,
  newestFirst,
  renderObservationDate,
  profileWorkflowPreviewLimit,
  optionList,
  renderWorkflowMore,
  timelineActorLabel,
  timelineSourceLabel,
} from "./idp-view-helpers.mjs";
import { coachLabel } from "./idp-status-presentation.mjs";
import { reviewHistoryRows, reviewMilestones } from "./idp-review.mjs";
import { renderReflectionCard } from "./idp-reflections.mjs";
import { historyFeedbackRows } from "./idp-history-feedback.mjs";
import { renderFeedbackThreadLink } from "./idp-feedback-thread.mjs";
import { renderStaffPlayerFeedbackButton } from "./idp-staff-player-feedback.mjs";
import { archiveEvents, renderHistoryControls, renderArchivedItems } from "./idp-archive-view.mjs";

function renderObservationButtons(item = {}, canEdit = false, canShare = false) {
  const share = canShare ? renderIdpPlayerSharingButton("observation", item) : "";
  const canManage = canEdit && item.id;
  if (!canManage && !share) return "";
  const id = escapeHtml(item.id);
  return `
    <div class="idp-stream-actions" role="group" aria-label="Observation actions">
      ${share}
      ${canManage ? `<details class="idp-observation-options" name="idp-observation-options">
        <summary class="idp-card-action-button" aria-label="More observation actions" title="More observation actions">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>
          </svg>
        </summary>
        <div>
          <button type="button" class="idp-card-action-button" data-idp-edit-evidence="${id}" aria-label="Edit observation">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4.5L19 9.5 14.5 5 4 15.5V20ZM13.5 6 18 10.5"/></svg>
            Edit
          </button>
          <button type="button" class="idp-card-action-button" data-idp-delete-evidence="${id}" aria-label="Delete observation">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M8 7l1-3h6l1 3M7 7l1 13h8l1-13"/></svg>
            Delete
          </button>
        </div>
      </details>` : ""}
    </div>
  `;
}

function isObservationMilestone(milestone = {}) {
  const raw = `${milestone.title || ""} ${milestone.milestoneType || ""}`.toLowerCase();
  return /evidence added|observation added|first evidence added|first observation added/.test(raw);
}

function timelineObservationType(item = null) {
  const type = coachLabel(item?.evidenceType || "");
  if (!type) return "";
  if (/^video clip$/i.test(type)) return "Clip Observation";
  return type;
}

function sameCalendarDate(first = "", second = "") {
  const firstDate = normalizeText(first, "").slice(0, 10);
  const secondDate = normalizeText(second, "").slice(0, 10);
  return Boolean(firstDate && secondDate && firstDate === secondDate);
}

function timelineObservationForMilestone(milestone = {}, evidenceById = new Map(), observations = []) {
  const sourceId = normalizeText(milestone.sourceId || milestone.source_id, "");
  if (sourceId && evidenceById.has(sourceId)) return evidenceById.get(sourceId);
  const milestoneDate = milestone.occurredOn || milestone.createdAt || "";
  return newestFirst(observations, "createdAt").find((item) => (
    sameCalendarDate(item.createdAt, milestoneDate)
    && (!milestone.playerId || !item.playerId || item.playerId === milestone.playerId)
    && (!milestone.focusId || !item.focusId || item.focusId === milestone.focusId)
  )) || null;
}

function timelineFocusForMilestone(milestone = {}, focusById = new Map()) {
  const sourceId = normalizeText(milestone.sourceId || milestone.source_id, "");
  if (sourceId && focusById.has(sourceId)) return focusById.get(sourceId);
  const focusId = normalizeText(milestone.focusId || milestone.focus_id, "");
  if (focusId && focusById.has(focusId)) return focusById.get(focusId);
  return null;
}

function isFocusMilestone(milestone = {}) {
  const raw = `${milestone.title || ""} ${milestone.milestoneType || ""}`.toLowerCase();
  return /current focus created|focus created|current focus updated|focus updated/.test(raw);
}

function timelineSnippet(value = "", maxLength = 220) {
  const text = normalizeText(value, "");
  if (!text) return "";
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trim()}…`;
}

function timelineObservationDetailLabel(observation = {}) {
  const type = timelineObservationType(observation);
  if (/reflection/i.test(type)) return "Reflection";
  if (/clip/i.test(type)) return "Clip note";
  return "Note";
}

function timelineMilestoneDetailRows(milestone = {}, lookups = {}) {
  if (milestone.archiveDetail) return [milestone.archiveDetail];
  if (milestone.review) return reviewHistoryRows(milestone.review, lookups.focusById.get(milestone.review.focusId));
  if (isObservationMilestone(milestone)) {
    const observation = timelineObservationForMilestone(milestone, lookups.evidenceById, lookups.observations);
    const note = timelineSnippet(observation?.note || "");
    return note ? [{ label: timelineObservationDetailLabel(observation), value: note }] : [];
  }
  if (isFocusMilestone(milestone)) {
    const focus = timelineFocusForMilestone(milestone, lookups.focusById);
    return [
      { label: "Focus", value: timelineSnippet(focus?.title || "") },
      { label: "Focus area", value: timelineSnippet(focus?.description || "") },
    ].filter((row) => row.value);
  }
  return [];
}

function renderTimelineDetailRows(rows = []) {
  if (!rows.length) return "";
  return `
        <dl class="idp-river-detail-list">
          ${rows.map((row) => `
            <div>
              <dt>${escapeHtml(row.label)}</dt>
              <dd>${escapeHtml(row.value)}</dd>
            </div>
          `).join("")}
        </dl>
  `;
}

function timelineMilestoneLabel(milestone = {}, lookups = {}) {
  if (isObservationMilestone(milestone)) {
    const observationType = timelineObservationType(timelineObservationForMilestone(milestone, lookups.evidenceById, lookups.observations));
    return observationType ? `${observationType} added` : "Observation added";
  }
  return coachLabel(milestone.title || milestone.milestoneType || "Timeline update");
}

function renderProfileObservationItem(item = {}, canEdit = false, focuses = [], canShare = false) {
  const linkedFocus = item.focusId && focuses.find((focus) => focus.id === item.focusId);
  const type = coachLabel(item.evidenceType) || "Observation";
  return `
    <div class="idp-stream-item" data-idp-focus-target="observation:${escapeHtml(item.id)}" tabindex="-1">
      <div class="idp-stream-heading">
        <strong title="${escapeHtml(type)}">${escapeHtml(linkedFocus?.title || type)}</strong>
        ${renderObservationButtons(item, canEdit, canShare)}
        ${renderObservationDate(item.createdAt)}
      </div>
      <span>${escapeHtml(item.note || item.sourceModule || "Observation logged")}</span>
      ${canShare ? `<small class="idp-player-seen" data-idp-player-seen data-idp-source-version="${escapeHtml(item.rowVersion || "")}" hidden></small>` : ""}
    </div>
  `;
}

export function renderProfileSignalStream(detail, canEdit, canShare, filter, focusId) {
  const all = newestFirst(detail.evidence || []);
  const types = [...new Set(all.map((item) => item.evidenceType).filter(Boolean))];
  const selected = types.includes(filter) ? filter : "";
  const evidence = selected ? all.filter((item) => item.evidenceType === selected) : all;
  const visibleEvidence = evidence.slice(0, profileWorkflowPreviewLimit);
  const hiddenEvidence = evidence.slice(profileWorkflowPreviewLimit);
  return `
    <article class="idp-signal-stream-panel">
      <header class="idp-observations-head">
        <h3>Observations <span aria-live="polite" aria-label="${evidence.length} captured signals">${evidence.length}</span></h3>
        <div>
          ${types.length ? `<label class="idp-note-filter" title="Filter observations">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M6 12h12m-9 6h6"/></svg>
            ${selected ? `<span>${escapeHtml(coachLabel(selected))}</span>` : ""}
            <select aria-label="Filter observations" data-idp-note-filter>
              <option value="">All observations</option>${optionList(types, selected, coachLabel)}
            </select>
          </label>` : ""}
          ${canEdit && focusId ? `<button type="button" data-idp-action="evidence" data-focus-id="${escapeHtml(focusId)}" aria-label="Add observation" aria-haspopup="dialog"><span aria-hidden="true">+</span> Add</button>` : ""}
        </div>
      </header>
      <div class="idp-signal-stream">
        ${evidence.length
          ? `
            ${visibleEvidence.map((item) => renderProfileObservationItem(item, canEdit, detail.focuses || [], canShare)).join("")}
            ${renderWorkflowMore(hiddenEvidence, (item) => renderProfileObservationItem(item, canEdit, detail.focuses || [], canShare))}
          `
          : `<div class="idp-empty-signal">No observations yet.</div>`}
      </div>
    </article>
  `;
}

export function renderPlayerReflections(feedback, options = {}) {
  const renderPlayerReflection = ({ feedback }) => renderReflectionCard(feedback, options);
  const rows = newestFirst(historyFeedbackRows(feedback.entries), "sortDate");
  const count = rows.length === 50 ? "50+" : rows.length;
  let notice = "";
  if (feedback.status === "loading") notice = "Loading reflections…";
  else if (feedback.status === "unavailable") notice = `Could not load reflections. <button type="button" data-idp-retry-reflections>Try again</button>`;
  else if (!rows.length) notice = options.scoped ? "No reflections linked to this focus." : "No reflections from FS Player yet.";
  return `<article class="idp-player-reflections" aria-label="Player reflections">
    <header class="idp-observations-head">
      <h3>Player reflections ${feedback.status === "ready" ? `<span>${count}</span>` : ""}</h3>
      ${renderStaffPlayerFeedbackButton()}
    </header>
    <div class="idp-signal-stream">
      ${notice ? `<div class="idp-empty-signal" role="status">${notice}</div>` : ""}
      ${rows.slice(0, profileWorkflowPreviewLimit).map(renderPlayerReflection).join("")}
      ${renderWorkflowMore(rows.slice(profileWorkflowPreviewLimit), renderPlayerReflection)}
    </div>
  </article>`;
}

const historyDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

function renderHistoryDate(value = "", timestamp = "") {
  const original = normalizeText(value);
  const calendarDate = original.slice(0, 10);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(calendarDate)
    ? new Date(`${calendarDate}T00:00:00Z`)
    : null;
  if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== calendarDate) {
    return `<span class="idp-history-date">${escapeHtml(original || "No date")}</span>`;
  }
  return `<time class="idp-history-date" datetime="${escapeHtml(timestamp || calendarDate)}">${historyDateFormatter.format(parsed)}</time>`;
}

function renderHistoryEntry({ label, date, timestamp, actorText, source, details }) {
  return `
    <li class="idp-river-item">
      ${renderHistoryDate(date, timestamp)}
      <div class="idp-history-entry">
        <div class="idp-history-entry-head">
          <h3>${escapeHtml(label)}</h3>
          <p>${escapeHtml(actorText)}${source ? ` <span>· ${escapeHtml(source)}</span>` : ""}</p>
        </div>
        ${details}
      </div>
    </li>
  `;
}

function renderTimelineRiverItem(milestone, options, lookups) {
  const actor = timelineActorLabel(milestone, options);
  return renderHistoryEntry({
    label: timelineMilestoneLabel(milestone, lookups),
    date: milestone.occurredOn || milestone.createdAt || "",
    actorText: actor === "Actor not captured" ? actor : `By ${actor}`,
    source: timelineSourceLabel(milestone.sourceModule),
    details: renderTimelineDetailRows(timelineMilestoneDetailRows(milestone, lookups)),
  });
}

function renderHistoryFeedback({ feedback, day }, playerName) {
  return renderHistoryEntry({
    label: "Player feedback",
    date: day,
    timestamp: feedback.createdAt,
    actorText: `By ${playerName || "Player"}`,
    source: "Player App",
    details: `<p class="idp-history-feedback-message">${escapeHtml(feedback.message)}</p>${renderFeedbackThreadLink(feedback)}`,
  });
}

function renderProfileTimelineRiver(detail = {}, options = {}) {
  const observations = detail.evidence || [];
  const evidenceById = new Map(observations.map((item) => [item.id, item]).filter(([id]) => id));
  const archive = options.archive;
  const focuses = [...(detail.focuses || []), ...(archive?.items || []).filter(item => item.kind === "focus")];
  const focusById = new Map(focuses.map((item) => [item.id, item]).filter(([id]) => id));
  const lookups = { evidenceById, focusById, observations };
  const feedback = options.playerFeedback;
  const filter = archive?.filter || "all";
  const entries = newestFirst([
    ...reviewMilestones(detail.milestones, detail.reviews).map((milestone) => ({
      kind: milestone.review || /review/i.test(milestone.milestoneType) ? "review"
        : isFocusMilestone(milestone) ? "focus" : isObservationMilestone(milestone) ? "observation" : "",
      milestone, sortDate: milestone.occurredOn || milestone.createdAt || "",
    })),
    ...historyFeedbackRows(feedback?.entries).map(row => ({ ...row, kind: "reflection" })),
    ...archiveEvents(archive),
  ].filter(row => filter === "all" || row.kind === filter), "sortDate");
  const visible = entries.slice(0, profileWorkflowPreviewLimit);
  const earlier = entries.slice(profileWorkflowPreviewLimit);
  const feedbackStatus = feedback?.status === "loading" ? "Loading player feedback…"
    : feedback?.status === "unavailable" ? "Could not load player feedback." : "";
  const updateLabel = (count, kind = "update") => `${count} ${kind}${count === 1 ? "" : "s"}`;
  const renderEntries = (items) => `<ol class="idp-history-list" role="list">
    ${items.map((item) => item.feedback
      ? renderHistoryFeedback(item, detail.profile?.playerName)
      : renderTimelineRiverItem(item.milestone, options, lookups)).join("")}
  </ol>`;
  return `
    <article class="idp-river-panel">
      <header class="idp-history-head">
        <h2>History</h2>
        ${archive?.view !== "archive" && entries.length ? `<span>${updateLabel(entries.length)}</span>` : ""}
      </header>
      ${renderHistoryControls(archive)}
      ${archive?.view === "archive" ? renderArchivedItems(detail, options) : `<div class="idp-timeline-river">
        ${feedbackStatus ? `<p class="idp-history-empty" role="status">${feedbackStatus}</p>` : ""}
        ${visible.length ? renderEntries(visible) : feedbackStatus ? "" : `<p class="idp-history-empty">${filter === "all" ? "No history yet." : "No matching updates."}</p>`}
        ${earlier.length ? `
          <details class="idp-history-more">
            <summary data-idp-timeline-more>
              <span class="idp-history-more-closed">Show ${updateLabel(earlier.length, "earlier update")}</span>
              <span class="idp-history-more-open">Hide earlier updates</span>
            </summary>
            ${renderEntries(earlier)}
          </details>` : ""}
      </div>`}
    </article>
  `;
}

export function renderProfileHistoryPage(detail = {}, options = {}) {
  return `
    <section class="idp-profile-subpage idp-profile-history-page">
      ${renderProfileTimelineRiver(detail, options)}
    </section>
  `;
}
