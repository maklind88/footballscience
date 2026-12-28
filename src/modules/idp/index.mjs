import { handleTrainingClick } from "./idp-training-controller.mjs";
import {
  runtime,
  canEdit,
  getRoot,
  scrollWorkspaceTop,
  runAction,
  confirmIdpAction,
  resolvePlayerBoardInterventionRowVersion,
  normalizePositiveRowVersion,
  focusClipBankTab,
} from "./idp-workspace-runtime.mjs";
import {
  canSharePlayerDevelopment,
  handleIdpPlayerSharingClick,
  handleIdpClipSharingClick,
} from "./idp-player-sharing.mjs";
import { handleGameModelClick } from "./game-model/action-controller.mjs";
import { handleProfileShortcut, handleIdpFocusLinkClick } from "./idp-focus-navigation.mjs";
import { handleFocusMode } from "./idp-focus-mode.mjs";
import {
  handleIdpPlayerBoardClick,
  resetIdpPlayerBoardRuntimeDraft,
  persistIdpPlayerBoardDraft,
} from "./idp-player-board-runtime.mjs";
import { activeProfileFocuses, activeFocusStatuses } from "./domain/idp-focus-selection.mjs";
import { syncConversation } from "./idp-profile-conversation.mjs";
import { handleIdpStaffPlayerFeedbackClick } from "./idp-staff-player-feedback.mjs";
import { syncIdpPlayerFeedback } from "./idp-history-feedback.mjs";
import { idpClipBankPageSize } from "./constants/idp-options.mjs";
import {
  revokePreviewUrl,
  closeClipPreview,
  moveClipPreview,
  reconnectClipPreviewLocalFile,
  jumpClipPreview,
  toggleClipPreviewPlayback,
  openClipPreview,
  selectedClipIds,
} from "./idp-clip-preview-controller.mjs";
import { openIdpClipFocus } from "./idp-clip-focus-dialog.mjs";
import { openIdpClipEditor } from "./idp-clip-edit-dialog.mjs";
import { openIdpClipPrinciples } from "./idp-clip-principles-dialog.mjs";
import { archiveIdpFocusFromEditor } from "./idp-focus-controls.mjs";

export { render } from "./idp-workspace-runtime.mjs";
export { handleInput, handleChange, handleSubmit } from "./idp-field-events.mjs";

export function handleClick(event) {
  const review = event?.target?.closest?.("[data-idp-review-season]");
  if (review && runtime) {
    const { playerDetail, ui } = runtime.store.getState();
    const focusId = review.dataset.idpReviewSeason;
    if (ui.selectedPlayerId === playerDetail?.profile?.playerId && ui.expandedFocusId === focusId &&
        activeProfileFocuses(playerDetail).some(item => item.id === focusId)) {
      runtime.context.seasonReview?.add({ playerId: ui.selectedPlayerId, focusId });
    }
    return;
  }
  if (runtime && event?.target?.closest?.("[data-idp-retry-conversation]")) {
    void syncConversation(runtime, canEdit, { retry: true });
    return;
  }
  if (runtime && canEdit(runtime.context) && canSharePlayerDevelopment(runtime.context)) {
    if (event?.target?.closest?.("[data-idp-retry-reflections]")) {
      void syncIdpPlayerFeedback(runtime, canEdit, { refresh: true });
      return;
    }
    if (handleIdpStaffPlayerFeedbackClick(event, runtime) || handleIdpPlayerSharingClick(event, runtime)
      || handleIdpClipSharingClick(event, runtime)) return;
  }
  if (event?.target?.closest?.("[data-idp-clip-show-more]")) {
    event.preventDefault();
    const root = getRoot(runtime?.context);
    const previousCount = root?.querySelectorAll("[data-idp-clip-play]").length || 0;
    const visibleCount = runtime?.store.getState().ui.clipBankVisibleCount || idpClipBankPageSize;
    runtime?.store.setState({ ui: { clipBankVisibleCount: visibleCount + idpClipBankPageSize } });
    root?.querySelectorAll("[data-idp-clip-play]")[previousCount]?.focus();
    return;
  }
  if (event?.target?.closest?.("[data-idp-action-layer]")?.querySelector?.('[data-idp-create-focus][data-saving="true"]')) {
    event.preventDefault();
    return;
  }
  if (handleGameModelClick(event, runtime?.context.getGameModelCatalog?.())) return;
  if (handleFocusMode(event, runtime)) return;
  if (handleProfileShortcut(event, runtime)) {
    scrollWorkspaceTop(runtime);
    return;
  }
  if (handleIdpFocusLinkClick(event, runtime)) return;
  if (handleTrainingClick(event, runtime) || handleIdpPlayerBoardClick(event, runtime)) return;
  const deletePlayerBoardTrigger = event?.target?.closest?.("[data-idp-board-delete]");
  if (deletePlayerBoardTrigger) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Delete individual exercise?",
        message: "Delete this exercise from the player's IDP exercise bank? The action is recorded in the development history.",
        confirmLabel: "Delete exercise",
      });
      if (!confirmed) return;
      const interventionId = deletePlayerBoardTrigger.dataset.idpBoardDelete || "";
      const fallbackRowVersion = resolvePlayerBoardInterventionRowVersion(runtime, interventionId);
      const rowVersion = Math.max(
        0,
        normalizePositiveRowVersion(deletePlayerBoardTrigger.dataset.idpBoardRowVersion)
          || fallbackRowVersion,
      );
      if (!rowVersion) {
        throw new Error("Individual exercise could not be deleted because row version is missing.");
      }
      await runtime?.actions.deletePlayerBoard({
        id: interventionId,
        rowVersion,
      });
      resetIdpPlayerBoardRuntimeDraft(runtime);
    });
    return;
  }
  const filterToggle = event?.target?.closest?.("[data-idp-filter-toggle]");
  if (filterToggle) {
    event?.preventDefault?.();
    const filter = filterToggle.dataset.idpFilterToggle || "";
    const currentOpen = runtime?.store.getState?.()?.ui?.openFilterMenu || "";
    runtime?.store.setState({ ui: { openFilterMenu: currentOpen === filter ? "" : filter } });
    return;
  }
  const filterOption = event?.target?.closest?.("[data-idp-filter-option]");
  if (filterOption) {
    event?.preventDefault?.();
    const filter = filterOption.dataset.idpFilterOption || "";
    const value = filterOption.dataset.idpFilterValue || "All";
    const uiPatch = { openFilterMenu: "" };
    if (filter === "owner") uiPatch.ownerFilter = value;
    runtime?.store.setState({ ui: uiPatch });
    return;
  }
  const activeHeaderDisclosure = event?.target?.closest?.(".idp-stage-actions, .idp-coach-assist, .idp-observation-options");
  getRoot(runtime?.context)?.querySelectorAll?.(".idp-stage-actions[open], .idp-coach-assist[open], .idp-observation-options[open]")?.forEach((node) => {
    if (node !== activeHeaderDisclosure) node.removeAttribute("open");
  });
  const backTrigger = event?.target?.closest?.("[data-idp-back-overview]");
  if (backTrigger) {
    event?.preventDefault?.();
    revokePreviewUrl(runtime);
    runtime?.store.setState({ ui: { openFilterMenu: "", selectedPlayerId: "", profileView: "development", actionMode: "", editEvidenceId: "", editGoalId: "", error: "", message: "" } });
    scrollWorkspaceTop(runtime);
    return;
  }
  const profileViewTrigger = event?.target?.closest?.("[data-idp-profile-view]");
  if (profileViewTrigger) {
    event?.preventDefault?.();
    activeHeaderDisclosure?.removeAttribute("open");
    revokePreviewUrl(runtime);
    const requestedProfileView = profileViewTrigger.dataset.idpProfileView || "";
    const profileView = ["player-profile", "clip-bank", "player-board", "goals", "history"].includes(requestedProfileView) ? requestedProfileView : "development";
    const fromClipStatus = profileViewTrigger.hasAttribute("data-idp-clip-status");
    const currentUi = runtime?.store.getState().ui;
    const fromLinked = currentUi?.linkedFocusId && currentUi.profileView;
    runtime?.store.setState({
      ui: {
        profileView,
        linkedFocusId: "",
        ...(fromLinked === "clip-bank" ? { selectedClipBankIds: [], clipBankSearchQuery: "" } : {}),
        ...(fromLinked === "player-board" ? { idpPlayerBoardExerciseSearchQuery: "" } : {}),
        ...(fromClipStatus ? { clipBankSearchQuery: "", clipBankVisibleCount: idpClipBankPageSize } : {}),
        actionMode: "",
        editEvidenceId: "",
        editGoalId: "",
        clipPreviewOpen: false,
        clipPreviewQueueIds: [],
        clipPreviewActiveIndex: 0,
        clipPreviewStatus: "",
        clipPreviewMessage: "",
        clipPreviewObjectUrl: "",
        idpPlayerBoardOpen: false,
        idpPlayerBoardPreviewOpen: false,
        error: "",
        message: "",
      },
    });
    if (fromClipStatus) focusClipBankTab();
    else if (fromLinked || profileViewTrigger.closest(".idp-profile-menu")) {
      getRoot(runtime?.context)?.querySelector('.idp-profile-menu [aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    scrollWorkspaceTop(runtime);
    return;
  }
  const playerTrigger = event?.target?.closest?.("[data-idp-player]");
  if (playerTrigger) {
    revokePreviewUrl(runtime);
    const fromClipStatus = Boolean(event.target.closest("[data-idp-clip-status]"));
    const playerId = playerTrigger.dataset.idpPlayer || "";
    runAction(async () => {
      const board = Boolean(event.target.closest("[data-idp-training-link]"));
      await runtime?.actions.selectPlayer(playerId, { profileView: board ? "player-board" : fromClipStatus ? "clip-bank" : "development" });
      if (runtime?.store.getState().ui.selectedPlayerId !== playerId) return;
      if (fromClipStatus) focusClipBankTab();
      scrollWorkspaceTop(runtime);
    });
    return;
  }
  const openFilterMenu = runtime?.store.getState?.()?.ui?.openFilterMenu || "";
  if (openFilterMenu && !event?.target?.closest?.("[data-idp-filter-shell]")) {
    runtime?.store.setState({ ui: { openFilterMenu: "" } });
    return;
  }
  const clipFocus = event?.target?.closest?.("[data-idp-clip-focus-open]");
  if (clipFocus) {
    event.preventDefault();
    openIdpClipFocus(clipFocus, runtime);
    return;
  }
  const clipEdit = event?.target?.closest?.("[data-idp-clip-edit-open]");
  if (clipEdit) {
    event.preventDefault();
    openIdpClipEditor(clipEdit, runtime);
    return;
  }
  const clipPrinciples = event?.target?.closest?.("[data-idp-clip-principles-open]");
  if (clipPrinciples) {
    event.preventDefault();
    openIdpClipPrinciples(clipPrinciples, runtime);
    return;
  }
  const clipPreviewClose = event?.target?.closest?.("[data-idp-clip-preview-close]");
  if (clipPreviewClose || event?.target?.matches?.("[data-idp-clip-preview-layer]")) {
    event?.preventDefault?.();
    closeClipPreview(runtime);
    return;
  }
  const clipPreviewPrev = event?.target?.closest?.("[data-idp-clip-preview-prev]");
  if (clipPreviewPrev) {
    event?.preventDefault?.();
    moveClipPreview(runtime, -1);
    return;
  }
  const clipPreviewNext = event?.target?.closest?.("[data-idp-clip-preview-next]");
  if (clipPreviewNext) {
    event?.preventDefault?.();
    moveClipPreview(runtime, 1);
    return;
  }
  const clipPreviewReconnect = event?.target?.closest?.("[data-idp-clip-preview-reconnect]");
  if (clipPreviewReconnect) {
    event?.preventDefault?.();
    reconnectClipPreviewLocalFile(runtime);
    return;
  }
  const clipPreviewJump = event?.target?.closest?.("[data-idp-clip-preview-jump]");
  if (clipPreviewJump) {
    event?.preventDefault?.();
    jumpClipPreview(runtime, Number(clipPreviewJump.dataset.idpClipPreviewJump || 0));
    return;
  }
  const clipPreviewToggle = event?.target?.closest?.("[data-idp-clip-preview-toggle]");
  if (clipPreviewToggle) {
    event?.preventDefault?.();
    toggleClipPreviewPlayback(runtime);
    return;
  }
  const clipPlaySelected = event?.target?.closest?.("[data-idp-clip-play-selected]");
  if (clipPlaySelected) {
    event?.preventDefault?.();
    runtime.clipPreviewTrigger = clipPlaySelected;
    openClipPreview(runtime, selectedClipIds(runtime));
    return;
  }
  const clipPlay = event?.target?.closest?.("[data-idp-clip-play]");
  if (clipPlay) {
    event?.preventDefault?.();
    runtime.clipPreviewTrigger = clipPlay;
    const id = clipPlay.dataset.idpClipPlay || "";
    const selectedIds = selectedClipIds(runtime);
    openClipPreview(runtime, selectedIds.length ? selectedIds : [id]);
    return;
  }
  const removeSelected = event?.target?.closest?.("[data-idp-clip-remove-selected]");
  if (removeSelected && runtime && canEdit(runtime.context)) {
    event.preventDefault();
    const active = runtime;
    const { selectedPlayerId, removingClipBankFor } = active.store.getState().ui;
    const ids = selectedClipIds(active);
    if (!ids.length || removingClipBankFor) return;
    const label = `${ids.length} ${ids.length === 1 ? "clip" : "clips"}`;
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: `Remove ${label}?`,
        message: "Only the selected entries in this player's Clip Bank will be removed. Original clips and videos stay in FS Player.",
        confirmLabel: `Remove ${label}`,
      });
      if (!confirmed || runtime !== active || !canEdit(active.context)) return;
      const current = selectedClipIds(active);
      if (current.length !== ids.length || current.some((id, i) => id !== ids[i])) return;
      await active.actions.removeSelectedClips(selectedPlayerId, ids);
    });
    return;
  }
  const clipRemove = event?.target?.closest?.("[data-idp-clip-remove]");
  if (clipRemove) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Remove clip?",
        message: "Remove this clip from the player's IDP Clip Bank? The original video remains in Video Analysis.",
        confirmLabel: "Remove",
      });
      if (!confirmed) return;
      return runtime?.actions.removeClipBankItem(clipRemove.dataset.idpClipRemove || "");
    });
    return;
  }
  const closeActionTrigger = event?.target?.closest?.("[data-idp-close-action]");
  if (closeActionTrigger || event?.target?.matches?.("[data-idp-action-layer]")) {
    runtime?.store.setState({ ui: { actionMode: "", editEvidenceId: "", editGoalId: "" } });
    return;
  }
  const archiveFocusTrigger = event?.target?.closest?.("[data-idp-archive-focus]");
  if (archiveFocusTrigger) {
    event?.preventDefault?.();
    if (canEdit(runtime?.context)) runAction(() => archiveIdpFocusFromEditor(archiveFocusTrigger, runtime, confirmIdpAction));
    return;
  }
  const deleteFocusTrigger = event?.target?.closest?.("[data-idp-delete-focus]");
  if (deleteFocusTrigger) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Delete focus?",
        message: "Delete this focus from the active IDP view? This cannot be undone from the player profile.",
        confirmLabel: "Delete",
      });
      if (!confirmed) return;
      return runtime?.actions.deleteFocus(deleteFocusTrigger.dataset.idpDeleteFocus || "");
    });
    return;
  }
  const editEvidenceTrigger = event?.target?.closest?.("[data-idp-edit-evidence]");
  if (editEvidenceTrigger) {
    event?.preventDefault?.();
    if (runtime) runtime.formDialogTrigger = editEvidenceTrigger;
    runtime?.store.setState({
      ui: {
        actionMode: "edit-evidence",
        editEvidenceId: editEvidenceTrigger.dataset.idpEditEvidence || "",
        error: "",
        message: "",
      },
    });
    return;
  }
  const deleteEvidenceTrigger = event?.target?.closest?.("[data-idp-delete-evidence]");
  if (deleteEvidenceTrigger) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Delete observation?",
        message: "Delete this observation?",
        confirmLabel: "Delete",
      });
      if (!confirmed) return;
      return runtime?.actions.deleteEvidence(deleteEvidenceTrigger.dataset.idpDeleteEvidence || "");
    });
    return;
  }
  const editGoalTrigger = event?.target?.closest?.("[data-idp-edit-goal]");
  if (editGoalTrigger) {
    event?.preventDefault?.();
    if (runtime) runtime.formDialogTrigger = editGoalTrigger;
    runtime?.store.setState({ ui: { actionMode: "edit-goal", editGoalId: editGoalTrigger.dataset.idpEditGoal || "", error: "", message: "" } });
    return;
  }
  const goalCheckinTrigger = event?.target?.closest?.("[data-idp-goal-checkin]");
  if (goalCheckinTrigger) {
    event?.preventDefault?.();
    if (runtime) runtime.formDialogTrigger = goalCheckinTrigger;
    runtime?.store.setState({ ui: { actionMode: "goal-checkin", editGoalId: goalCheckinTrigger.dataset.idpGoalCheckin || "", error: "", message: "" } });
    return;
  }
  const archiveGoalTrigger = event?.target?.closest?.("[data-idp-archive-goal]");
  if (archiveGoalTrigger) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Archive goal?",
        message: "Archive this development goal?",
        confirmLabel: "Archive",
      });
      if (!confirmed) return;
      return runtime?.actions.archiveGoal(archiveGoalTrigger.dataset.idpArchiveGoal || "");
    });
    return;
  }
  const editFocusTrigger = event?.target?.closest?.("[data-idp-edit-focus]");
  if (editFocusTrigger) {
    if (runtime) runtime.focusDialogTrigger = editFocusTrigger;
    runtime?.store.setState({ ui: { selectedFocusId: editFocusTrigger.dataset.idpEditFocus || "", actionMode: "focus", error: "", message: "" } });
    return;
  }
  const focusTrigger = event?.target?.closest?.("[data-idp-select-focus]");
  if (focusTrigger) {
    const focusId = focusTrigger.dataset.idpSelectFocus || "";
    const { ui, playerDetail } = runtime.store.getState();
    const active = activeProfileFocuses(playerDetail).some(item => item.id === focusId);
    runtime.store.setState({ ui: {
      selectedFocusId: focusId, expandedFocusId: focusTrigger.getAttribute("aria-expanded") === "true" ? "" : focusId,
      ...(ui.focusModeId && ui.focusModeId !== focusId ? { focusModeId: active ? focusId : "", observationType: "" } : {}),
    } });
    const controls = getRoot(runtime?.context)?.querySelectorAll?.("[data-idp-select-focus]") || [];
    Array.from(controls).find((control) => control.dataset.idpSelectFocus === focusId)?.focus?.({ preventScroll: true });
    return;
  }
  const actionTrigger = event?.target?.closest?.("[data-idp-action]");
  if (actionTrigger) {
    const state = runtime?.store.getState();
    const headerFocus = state?.ui.profileView === "development" && state.ui.focusModeId && actionTrigger.closest(".idp-header")
      ? activeProfileFocuses(state.playerDetail).find(item => item.id === state.ui.focusModeId) : null;
    const focusId = actionTrigger.dataset.focusId || headerFocus?.id;
    if (focusId && !runtime?.store.getState().playerDetail?.focuses?.some((item) =>
      item.id === focusId && activeFocusStatuses.includes(item.status))) return;
    if (runtime && ["focus", "new-focus"].includes(actionTrigger.dataset.idpAction)) {
      runtime.focusDialogTrigger = actionTrigger;
    }
    if (runtime && ["evidence", "ownership", "review", "conversation", "profile-meeting", "position-rating"].includes(actionTrigger.dataset.idpAction)) {
      runtime.formDialogTrigger = actionTrigger;
    }
    runtime?.store.setState({
      ui: {
        actionMode: actionTrigger.dataset.idpAction || "",
        ...(focusId ? { selectedFocusId: focusId } : {}),
        actionDefault: actionTrigger.dataset.idpActionDefault || "",
        editEvidenceId: "",
        editGoalId: "",
        error: "",
        message: "",
      },
    });
    return;
  }
  const statusFilterTrigger = event?.target?.closest?.("[data-idp-status-filter]");
  if (statusFilterTrigger) {
    runtime?.store.setState({ ui: { statusFilter: statusFilterTrigger.dataset.idpStatusFilter || "All" } });
    return;
  }
  const refreshTrigger = event?.target?.closest?.("[data-idp-refresh]");
  if (refreshTrigger) {
    runAction(() => runtime?.actions.refreshSelectedPlayer());
  }
}

export function saveCurrentPlayerBoardDraft() {
  return persistIdpPlayerBoardDraft(runtime);
}
