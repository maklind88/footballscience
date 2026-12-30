import { bindReloadView } from "../../core/workspace-reload-position.mjs";
import { plannerTitle } from "./session-planner-training.mjs";
import { mountCoachSheet } from "./session-planner-print-fit.mjs";
import { createSessionPlannerLeaderboardAwardAction } from "./session-planner-leaderboard-award.mjs";
import { retainGoalkeeperChoices } from "./session-goalkeeper-exercise-fields.mjs";
import { bindPlayerSharingControl } from "./session-player-sharing-control.mjs";
import { prepareTacticalViewport } from "./session-planner-tactical-viewport.mjs";
import { prepareLibraryEdit } from "./session-library-edit-view.mjs";
export function createSessionPlannerWorkspaceView({
  confirmSessionPlannerAction, getSessionPlannerPlayerBoardProfileState, renderSessionPlannerExerciseVisual,
  canEditWarmUp, deps, getGoalkeeperPlanningData,
  getSessionPlannerDateLabel, getSessionPlannerHistoryPanelContext, getSessionPlannerSelectedBlock,
  getSessionPlannerSelectedSession, goalkeeperPlan, loadSessionPlannerHistory, local,
  readonlyPlaybackController, resizeSessionPlannerTextareas, syncSessionPlannerDateStripState,
  tacticalPlaybackController, tacticalRosterController,
}) {
  const {
    canEditLeaderboard = () => false, canEditSessionPlanner, ensurePeriodizationState,
    getDashboardSessionTotalMinutes, getNow = () => new Date(), getPeriodizationDay,
    getPeriodizationMatchDayLabel, getScheduledSessionTitleForDate, isCurrentPlatformUserAdmin,
    readSessionPlannerState, mountSessionPlayerAppFocus, renderSessionPlannerToast,
    sessionPlannerWorkspaceRenderer, ui, win,
  } = deps;

  let pendingBlock;
  function restoreSelection() {
    const previous = bindReloadView(win, "session-planner", () => {
      const session = getSessionPlannerSelectedSession();
      return { date: session.date, blockId: session.selectedBlockId,
        mode: goalkeeperPlan.getMode(), gkId: goalkeeperPlan.selectedBlockId(session) };
    });
    const state = local.sessionPlannerState;
    if (previous && /^\d{4}-\d{2}-\d{2}$/.test(previous.date)) {
      const date = new Date(previous.date + "T12:00:00Z");
      if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === previous.date) {
        state.selectedDate = previous.date;
        goalkeeperPlan.restoreView?.(state.sessions?.[previous.date], previous);
        pendingBlock = { ...previous, scope: win.footballScienceCentralState.getReadScope() };
      }
    }
    if (!pendingBlock) return;
    const bridge = win.footballScienceCentralState;
    const session = state.sessions?.[pendingBlock.date];
    if (pendingBlock.scope === bridge?.getReadScope?.() && state.selectedDate === pendingBlock.date &&
        goalkeeperPlan.getMode() === pendingBlock.mode) {
      if (session?.blocks?.some(block => block.id === pendingBlock.blockId)) {
        session.selectedBlockId = pendingBlock.blockId;
      }
      if (!session && !bridge.isHydrated?.()) return;
      if (session && !previous) goalkeeperPlan.restoreView?.(session, pendingBlock);
    }
    pendingBlock = null;
  }

  function renderSessionPlannerWorkspace(options = {}) {
    if (!ui.sessionPlannerWorkspace) {
      return;
    }
    if (!local.sessionPlannerState) {
      local.sessionPlannerState = readSessionPlannerState();
    }
    restoreSelection();
    const retainedTacticalOverlay = local.sessionPlannerTacticalboardOpen ? tacticalPlaybackController.retainOverlay() : null;
    if (!retainedTacticalOverlay) tacticalPlaybackController.stop();
    const retainedTacticalFocus = retainedTacticalOverlay?.contains(document.activeElement) ? document.activeElement : null;
    const restorePitch = local.sessionPlannerTacticalboardOpen && !retainedTacticalOverlay
      ? prepareTacticalViewport(ui.sessionPlannerWorkspace) : null;
    const previousDateControls = ui.sessionPlannerWorkspace.querySelector(".session-date-controls");
    const previousRenderedSelectedDate =
  previousDateControls?.dataset.sessionSelectedDate ??
  previousDateControls?.querySelector(".session-date-pill.is-active")?.dataset.sessionDate ?? "";
    const canReuseDateControls =
  !options.resetDateStrip && Boolean(previousDateControls) && previousRenderedSelectedDate === local.sessionPlannerState?.selectedDate;
    ensurePeriodizationState();
    const session = getSessionPlannerSelectedSession();
    const block = getSessionPlannerSelectedBlock();
    const isAdmin = canEditSessionPlanner();
    const playerPlanEvent = isAdmin && goalkeeperPlan.getMode() === "team"
      ? deps.getPlayerPlanEvent?.(session.date) : null;
    const focusSharing = previousRenderedSelectedDate === session.date &&
      ui.sessionPlannerWorkspace.querySelector("[data-session-player-sharing]:focus");
    const edit = local.sessionPlannerLibraryOpen && local.sessionPlannerLibraryEditExerciseId && isAdmin
      ? prepareLibraryEdit({
          workspace: ui.sessionPlannerWorkspace, getExercise: deps.getSessionPlannerLibraryEditExercise,
          canEditSessionPlanner, confirmSessionPlannerAction, getPlayerProfilesState: getSessionPlannerPlayerBoardProfileState,
          playback: readonlyPlaybackController, renderVisual: renderSessionPlannerExerciseVisual,
        }) : null;
    const libraryPreview = edit?.preview || (local.sessionPlannerLibraryOpen && local.sessionPlannerLibraryViewExerciseId
      ? deps.getSessionPlannerLibraryViewExercise?.() : null);
    const retainedPreview = readonlyPlaybackController.retain(
      local.sessionPlannerVisualPreviewOpen ? block : libraryPreview,
      edit?.key || (libraryPreview ? `library-${libraryPreview.id}` : `${local.sessionPlannerState.selectedDate}:${block?.id}`),
    );
    const retainedPreviewFocus = retainedPreview?.contains(document.activeElement) ? document.activeElement : null;
    const selectedDateLabel = getSessionPlannerDateLabel(local.sessionPlannerState.selectedDate, {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    const sessionMatchDayLabel = getPeriodizationMatchDayLabel(getPeriodizationDay(local.sessionPlannerState.selectedDate).matchDay);
    const sessionTitle = plannerTitle(session.title)
      || getScheduledSessionTitleForDate(local.sessionPlannerState.selectedDate) || "Session";
    const sessionTotalMinutes = getDashboardSessionTotalMinutes(session);
    let canAwardLeaderboardPoints = false;
    try {
      canAwardLeaderboardPoints = Boolean(canEditLeaderboard());
    } catch {
      // Missing or stale runtime context must leave the cross-module shortcut fail-closed.
    }
    const leaderboardAwardAction = createSessionPlannerLeaderboardAwardAction({
      canEdit: canAwardLeaderboardPoints,
      getNow,
      selectedDate: local.sessionPlannerState.selectedDate,
      session,
      sessionTitle: block?.title || block?.label || "Exercise",
    });
    if (
      isCurrentPlatformUserAdmin() &&
  local.sessionPlannerHistoryOpen &&
  local.sessionPlannerHistoryLoadedDate !== local.sessionPlannerState.selectedDate &&
  !local.sessionPlannerHistoryLoading
    ) {
      loadSessionPlannerHistory(local.sessionPlannerState.selectedDate).catch(() => {});
    }
    const restoreGKChoices = retainGoalkeeperChoices(ui.sessionPlannerWorkspace);
    const openGKNotes = ui.sessionPlannerWorkspace.querySelector(".session-gk-notes[open]");
    // The save acknowledgement can redraw the stepper again after the initial click.
    const focusedGKRequest = previousRenderedSelectedDate === session.date
      ? ui.sessionPlannerWorkspace.querySelector("[data-session-team-gk-count]:focus")?.dataset : null;
    const focusSlot = ui.sessionPlannerWorkspace.querySelector("[data-session-player-app-focus]");
    const focusedControl = focusSlot?.contains(document.activeElement) ? document.activeElement : null;
    const previousPlayerBoardDialog = ui.sessionPlannerWorkspace.querySelector(".session-player-board-modal");
    const focusPlayerBoard = local.sessionPlannerPlayerBoardOpen &&
    (!previousPlayerBoardDialog || previousPlayerBoardDialog.contains(document.activeElement));
    ui.sessionPlannerWorkspace.innerHTML = sessionPlannerWorkspaceRenderer.renderWorkspace({
      addMenuOpen: local.sessionPlannerAddMenuOpen,
      block,
      historyContext: getSessionPlannerHistoryPanelContext(),
      isAdmin,
      playerPlanEvent,
      canManageWarmUp: canEditWarmUp(),
      ...getGoalkeeperPlanningData(session, goalkeeperPlan.getMode() === "gk"),
      leaderboardAwardAction,
      selectedDate: local.sessionPlannerState.selectedDate,
      selectedDateLabel,
      session,
      trainingMode: goalkeeperPlan.getMode(),
      selectedGoalkeeperBlockId: goalkeeperPlan.selectedBlockId(session),
      sessionMatchDayLabel,
      sessionTitle,
      sessionTotalMinutes,
    });
    if (local.sessionPlannerPrintOverlayOpen) mountCoachSheet(ui.sessionPlannerWorkspace);
    edit?.mount();
    restoreGKChoices?.();
    bindPlayerSharingControl({
      deps, session, event: playerPlanEvent, getSession: getSessionPlannerSelectedSession,
      getMode: goalkeeperPlan.getMode, render: renderSessionPlannerWorkspace,
    });
    if (focusSharing) ui.sessionPlannerWorkspace.querySelector("[data-session-player-sharing]")?.focus({ preventScroll: true });
    if (openGKNotes?.dataset.gkPanelDate === local.sessionPlannerState.selectedDate) {
      const panel = ui.sessionPlannerWorkspace.querySelector(".session-gk-notes");
      if (panel) panel.open = true;
    }
    if (focusedGKRequest && !ui.sessionPlannerWorkspace.querySelector('[role="dialog"]')) {
      const nextControl = [...ui.sessionPlannerWorkspace.querySelectorAll("[data-session-team-gk-count]")].find(
        ({ dataset }) => dataset.sessionTeamGkCount === focusedGKRequest.sessionTeamGkCount &&
        dataset.sessionTeamGkDelta === focusedGKRequest.sessionTeamGkDelta
      );
      nextControl?.focus({ preventScroll: true });
    }
    mountSessionPlayerAppFocus?.(
      ui.sessionPlannerWorkspace.querySelector("[data-session-player-app-focus]"),
      local.sessionPlannerState.selectedDate,
      goalkeeperPlan.getMode(),
    );
    if (focusedControl?.isConnected) focusedControl.focus({ preventScroll: true });
    if (focusPlayerBoard) {
      ui.sessionPlannerWorkspace.querySelector(".session-player-board-modal")?.focus({ preventScroll: true });
    } else if (!local.sessionPlannerPlayerBoardOpen && previousPlayerBoardDialog) {
      ui.sessionPlannerWorkspace.querySelector("[data-session-open-player-board]")?.focus({ preventScroll: true });
    }
    if (retainedTacticalOverlay) {
      ui.sessionPlannerWorkspace.querySelector("[data-session-tacticalboard-overlay]")?.replaceWith(retainedTacticalOverlay);
      retainedTacticalFocus?.focus({ preventScroll: true });
    }
    tacticalPlaybackController.mount();
    tacticalRosterController.mount();
    restorePitch?.();
    if (retainedPreview && !edit) {
      ui.sessionPlannerWorkspace.querySelector("[data-session-readonly-playback]")?.replaceWith(retainedPreview);
      retainedPreviewFocus?.focus({ preventScroll: true });
    }
    readonlyPlaybackController.mount();
    if (canReuseDateControls) {
      const nextDateControls = ui.sessionPlannerWorkspace.querySelector(".session-date-controls");
      nextDateControls?.replaceWith(previousDateControls);
      syncSessionPlannerDateStripState(previousDateControls);
    }
    win.requestAnimationFrame(resizeSessionPlannerTextareas);
    renderSessionPlannerToast();
  }

  return { renderSessionPlannerWorkspace };
}
