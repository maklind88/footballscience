import { renderClipBankOrganizer, renderIdpClipPreviewOverlay } from "./idp-clip-bank-renderer.mjs";
import { activeProfileFocuses } from "./domain/idp-focus-selection.mjs";
import { linkedFocusItems, mainProfileFocus, renderFocusOverview } from "./idp-focus-overview.mjs";
import { developmentView, reflectionView, renderModeSwitch } from "./idp-focus-mode.mjs";
import { escapeHtml, activeFocus, isInactiveIdpProfile, defaultUiState, profileWorkflowPreviewLimit } from "./idp-view-helpers.mjs";
import { renderProfileGoalsPage, renderProfileGoalPanel } from "./idp-profile-goals.mjs";
import { renderIdpPlayerBoardPage } from "./idp-player-board-renderer.mjs";
import { renderTrainingBoard } from "./idp-training-view.mjs";
import { findOriginalPractice } from "./idp-original-practices.mjs";
import { buildFocusAreaSummary, renderWorkspaceHeader, renderOverviewBoard } from "./idp-dashboard-view.mjs";
import {
  renderProfileSignalStream,
  renderPlayerReflections,
  renderProfileHistoryPage,
} from "./idp-profile-history.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";
import { renderPlayerBio } from "./idp-player-bio.mjs";
import { renderActionOverlay } from "./idp-profile-dialogs.mjs";

function normalizeProfileView(value = "") {
  if (value === "player-profile") return value;
  if (value === "clip-bank") return "clip-bank";
  if (value === "player-board") return "player-board";
  if (value === "goals") return "goals";
  if (value === "history") return "history";
  return "development";
}

function renderProfileMenu(profileView = "development", view) {
  const normalizedView = normalizeProfileView(profileView);
  const isDevelopment = normalizedView === "development";
  const isGoals = normalizedView === "goals";
  const isClipBank = normalizedView === "clip-bank";
  const isPlayerBoard = normalizedView === "player-board";
  const isHistory = normalizedView === "history";
  return `
    <div class="idp-profile-toolbar">
      <button type="button" class="idp-profile-back" data-idp-back-overview title="Back to squad">
        <span aria-hidden="true">←</span> Squad
      </button>
      <nav class="idp-profile-menu" aria-label="Player profile navigation">
        <button type="button" data-idp-profile-view="player-profile" aria-pressed="${normalizedView === "player-profile"}">Player Profile</button>
        <button type="button" data-idp-profile-view="development" aria-pressed="${isDevelopment}">IDP</button>
        <button type="button" data-idp-profile-view="goals" aria-pressed="${isGoals}">Goals</button>
        <button type="button" data-idp-profile-view="clip-bank" aria-pressed="${isClipBank}">Clip Bank</button>
        <button type="button" data-idp-profile-view="player-board" aria-pressed="${isPlayerBoard}">Player Board</button>
        <button type="button" data-idp-profile-view="history" aria-pressed="${isHistory}">History</button>
      </nav>
      ${renderModeSwitch(view)}
    </div>
  `;
}

function renderProfileClipBankPage(detail = {}, canEdit = false, ui = {}, canShare = false) {
  return `
    <section class="idp-profile-subpage idp-profile-clip-bank-page">
      ${renderClipBankOrganizer(detail, canEdit, ui, canShare)}
    </section>
  `;
}

function renderLinkedPage(detail, ui, canEdit, canShare, options) {
  const focus = activeProfileFocuses(detail).find((item) => item.id === ui.linkedFocusId);
  const valid = focus && ui.selectedPlayerId === detail.profile.playerId;
  const links = valid ? linkedFocusItems(detail, focus.id) : null;
  const tab = ui.profileView;
  const label = { goals: "goals", "clip-bank": "clips", "player-board": "exercises" }[tab];
  const filter = `<div class="idp-linked-filter">
    <span>Focus <strong>${valid ? escapeHtml(focus.title) : "No longer active"}</strong></span>
    <button type="button" data-idp-profile-view="${escapeHtml(tab)}">Show all ${label} <span aria-hidden="true">×</span></button>
  </div>`;
  if (links && tab === "clip-bank" && links.clip.length) {
    return filter + renderProfileClipBankPage({ ...detail, clipBank: links.clip }, canEdit, ui, canShare);
  }
  if (links && tab === "goals" && links.goal.length) {
    return filter + renderProfileGoalsPage({ ...detail, goals: links.goal }, canEdit, { ...options, linkedGoalsOnly: true });
  }
  if (links && tab === "player-board") {
    const selected = links.exercise.some((item) => item.id === ui.idpPlayerBoardSelectedInterventionId);
    if (selected) return filter + renderIdpPlayerBoardPage({ ...detail, interventions: links.exercise }, canEdit, ui, { canShare, renderTrainingBoard, findOriginalPractice });
    if (links.exercise.length) return filter + `<button class="idp-linked-reopen" type="button" data-idp-profile-linked="exercise" data-focus-id="${escapeHtml(focus.id)}">Open linked exercises (${links.exercise.length})</button>`;
  }
  return filter + `<div class="idp-empty-signal">No ${label} linked to this focus.</div>`;
}

function renderProfileDevelopment(detail, ui, options, focus, canEdit, canShare, inactive, view) {
  const main = !inactive && mainProfileFocus(detail);
  const reflections = canShare && options.playerFeedback && reflectionView(view, options.playerFeedback);
  // A failed refresh can leave a retry notice above the cached reflections.
  // Let that list flow independently until it has one item per row again.
  const paired = reflections && reflections.feedback.status !== "unavailable";
  const streamRows = Math.max(view.observations.evidence?.length || 0, reflections?.feedback?.entries?.length || 0);
  const strengths = Array.isArray(detail.profile.strengths) ? detail.profile.strengths.slice(0, 3) : [];
  const noteFocuses = canEdit && ui.selectedPlayerId === detail.profile.playerId ? view.focuses : [];
  const noteFocus = noteFocuses.find((item) => item.id === (view.selected || focus)?.id) || noteFocuses[0];
  return `
    <section class="idp-development-board is-focus-only">
      ${renderFocusOverview(detail, { canReviewSeason: options.canReviewSeason, selectedId: focus?.id, expandedId: ui.expandedFocusId, canEdit, canShare, inactive, summary: buildFocusAreaSummary, strengths, view })}
    </section>
    <section class="idp-workflow-board${paired ? " has-reflections" : ""}"
      style="--idp-preview-count: ${profileWorkflowPreviewLimit}; --idp-more-count: ${Math.max(1, streamRows - profileWorkflowPreviewLimit)}">
      ${renderProfileSignalStream(view.observations, canEdit, canShare, ui.observationType, noteFocus?.id)}
      ${reflections ? renderPlayerReflections(reflections.feedback, reflections.options) : ""}
      ${main || view.selected || view.goals.length ? "" : renderProfileGoalPanel(detail, canEdit, options)}
    </section>`;
}

function renderPlayerProfile(state, canEdit, options, view) {
  const detail = state.playerDetail;
  const ui = state.ui || {};
  const profileView = normalizeProfileView(ui.profileView);
  if (detail?.pending || !detail?.profile?.playerId) {
    return `<section class="idp-player-profile idp-profile-experience">
      ${renderProfileMenu(profileView)}
      ${detail?.pending ? `<div class="idp-profile-loading" aria-busy="true">
        <span role="status">Loading player profile…</span>
      </div>` : '<div class="idp-muted">Return to Squad to reload this player.</div>'}
    </section>`;
  }
  const profile = detail.profile;
  const focus = activeFocus(detail, state.ui?.selectedFocusId);
  const idpInactive = isInactiveIdpProfile(profile);
  const canShare = canEdit && !idpInactive && canSharePlayerDevelopment(options);
  return `
    <section class="idp-player-profile idp-profile-experience" data-idp-profile-player="${escapeHtml(profile.playerId)}">
      ${idpInactive ? `<div class="idp-notice is-warning">IDP is inactive from Squad Room. Historical observations, clips and ownership remain visible here.</div>` : ""}
      ${renderProfileMenu(profileView, view)}
      ${profileView === "player-profile"
        ? renderPlayerBio(profile, options.squadFacts, options.conversation, ui.actionMode === "profile-meeting")
        : ui.linkedFocusId && ["clip-bank", "goals", "player-board"].includes(profileView)
        ? renderLinkedPage(detail, ui, canEdit && !idpInactive, canShare, options)
        : profileView === "clip-bank"
        ? renderProfileClipBankPage(detail, canEdit && !idpInactive, state.ui || {}, canShare)
        : profileView === "player-board"
          ? renderIdpPlayerBoardPage(detail, canEdit && !idpInactive, state.ui || {}, { canShare, renderTrainingBoard, findOriginalPractice })
        : profileView === "goals"
          ? renderProfileGoalsPage(detail, canEdit && !idpInactive, options)
        : profileView === "history"
          ? renderProfileHistoryPage(detail, options)
          : renderProfileDevelopment(detail, ui, options, focus, canEdit && !idpInactive, canShare, idpInactive, view)}
      ${renderActionOverlay(state, focus, canEdit && !idpInactive, options)}
      ${renderIdpClipPreviewOverlay(detail, state.ui || {}, canShare, canEdit)}
    </section>
  `;
}

export function renderIdpWorkspace(state = {}, options = {}) {
  const canEdit = Boolean(options.canEdit);
  const ui = { ...defaultUiState, ...(state.ui || {}) };
  const hasSelectedPlayer = Boolean(ui.selectedPlayerId);
  const view = hasSelectedPlayer && normalizeProfileView(ui.profileView) === "development"
    && !state.playerDetail?.pending && state.playerDetail?.profile?.playerId
    ? developmentView(state.playerDetail, ui) : null;
  return `
    <section class="idp-shell${hasSelectedPlayer ? " is-profile-mode" : " is-overview-mode"}">
      ${renderWorkspaceHeader(state, canEdit, options, view)}
      ${ui.loading && !hasSelectedPlayer ? `<div class="idp-notice is-loading platform-inline-toast" role="status" aria-live="polite">Loading player development plans.</div>` : ""}
      ${ui.error ? `<div class="idp-notice is-warning">${escapeHtml(ui.error)}</div>` : ""}
      ${ui.message ? `<div class="idp-notice platform-inline-toast is-success" role="status" aria-live="polite">${escapeHtml(ui.message)}</div>` : ""}
      ${hasSelectedPlayer ? renderPlayerProfile(state, canEdit, options, view) : renderOverviewBoard(state, ui, options)}
    </section>
  `;
}
