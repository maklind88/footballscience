import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { activeFocusStatuses } from "./domain/idp-focus-selection.mjs";
import { formatGoalDate } from "./idp-goal-progress.mjs";
import {
  buildIdpPlayerBoardBlock,
  listIdpPlayerBoardInterventions,
} from "./idp-player-board-helpers.mjs";
import { renderIdpPlayerBoardExerciseVisual } from "./idp-player-board-renderer.mjs";
import { reviewContext } from "./idp-review.mjs";

const nextArrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>';
const calendar = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4"/></svg>';

function renderExercise(detail, exercise) {
  if (!exercise) return `
    <div class="idp-plan-empty">
      No linked exercise
      <button type="button" data-idp-profile-view="player-board">Open Exercise Bank ${nextArrow}</button>
    </div>`;
  // Legacy empty diagrams receive a default player in the editor. Only preview
  // persisted tactics here, leaving uploaded images and legacy boards in the bank.
  const state = exercise.boardState;
  const block = (state?.tacticalFrames?.length || state?.tacticalElements?.length) && !state.visualImage
    ? buildIdpPlayerBoardBlock(detail, { intervention: exercise }) : null;
  const preview = block?.tacticalElements.length
    ? `<div class="idp-plan-pitch" inert>${renderIdpPlayerBoardExerciseVisual(block)}</div>`
    : "";
  const description = exercise.objective || exercise.coachingCue;
  return `<div class="idp-plan-exercise">
    ${preview}
    <button type="button" data-idp-profile-exercise="${escapeHtml(exercise.id)}">
      <strong>${escapeHtml(exercise.title || "Individual exercise")}</strong>
      ${description ? `<small>${escapeHtml(description)}</small>` : ""}
    </button>
  </div>`;
}

function renderReview(detail, focus, canEdit) {
  let date = focus.reviewDate;
  if (!date && detail.focuses?.length === 1 && detail.profile?.nextReviewOn && !reviewContext(detail, focus.id).previous) {
    date = detail.profile.nextReviewOn;
  }
  return `<footer>
    <span>${calendar}<strong>Next review</strong>
      ${date ? `<time datetime="${escapeHtml(date)}">${escapeHtml(formatGoalDate(date))}</time>` : "Not set"}
    </span>
    ${canEdit ? `<button type="button" data-idp-action="review" data-focus-id="${escapeHtml(focus.id)}"
      aria-haspopup="dialog">Review ${nextArrow}</button>` : ""}
  </footer>`;
}

export function renderFocusPlan(detail, focus, exercises, { canEdit = false } = {}) {
  const active = focus?.id && !focus.id.startsWith("legacy-") && activeFocusStatuses.includes(focus.status)
    && detail.profile?.status !== "none" && (!focus.playerId || focus.playerId === detail.profile?.playerId);
  // The Exercise Bank has no scheduling field. Offer the most recently updated
  // linked exercise as a suggestion without implying a booking in Schedule.
  const exercise = active && listIdpPlayerBoardInterventions({ interventions: exercises })[0];
  return `<article class="idp-focus-plan" aria-label="Next session">
    <header><h3>Next session</h3>${exercise ? "<small>Suggested exercise</small>" : ""}</header>
    ${renderExercise(detail, exercise)}
    ${active ? renderReview(detail, focus, canEdit) : ""}
  </article>`;
}
