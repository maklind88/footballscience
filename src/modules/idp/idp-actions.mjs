import { createIdpSquadVisibility } from "./idp-squad-visibility.mjs";
import { createIdpGoalActions } from "./idp-goal-actions.mjs";
import { createClipBankEditActions } from "./idp-clip-bank-edit-actions.mjs";
import { buildIdpDashboardFromSquadState, findSquadPlayer, buildLegacyPlayerDetail } from "./idp-adapter.mjs";
import {
  normalizeDashboardPayload,
  normalizeSyncPayload,
  normalizePlayerPayload,
  isInactiveIdpProfile,
  selectedPlayerIdFromState,
  persistedFocusId,
  numberOrFallback,
} from "./idp-player-payloads.mjs";
import { normalizeText, normalizeIdpDevelopmentIntervention } from "./domain/idp.models.mjs";
import { idpClipBankPageSize } from "./constants/idp-options.mjs";

export { getIdpDashboardStatuses } from "./idp-player-payloads.mjs";

function hasActiveEditingSurface(ui = {}) {
  return Boolean(
    ui.actionMode ||
    ui.removingClipBankFor ||
    ui.clipPreviewOpen ||
    ui.idpPlayerBoardOpen ||
    ui.idpPlayerBoardPreviewOpen
  );
}

export function createIdpActions({ store, api, context = {} }) {
  const getSquadState = () => context.getPlayerProfilesState?.() || {};
  const roster = createIdpSquadVisibility(store, getSquadState);
  let loadGeneration = 0;

  async function loadDashboard() {
    const fallback = buildIdpDashboardFromSquadState(getSquadState());
    store.setState({ ui: { loading: true, error: "" }, dashboardPlayers: roster.visible(fallback) });
    try {
      const payload = await api.loadDashboard();
      const dashboardPlayers = normalizeDashboardPayload(payload, fallback);
      store.setState({
        dashboardPlayers: roster.visible(dashboardPlayers.length ? dashboardPlayers : fallback),
        sync: normalizeSyncPayload(payload),
        ui: { loading: false, error: "", selectedPlayerId: store.getState().ui.selectedPlayerId || "" },
      });
    } catch (error) {
      store.setState({
        dashboardPlayers: roster.visible(fallback),
        ui: { loading: false, error: error.message || "IDP database is not available yet." },
      });
    }
  }

  async function selectPlayer(playerId, options = {}) {
    const generation = ++loadGeneration;
    const requestedId = normalizeText(playerId, 160);
    const safePlayerId = roster.isArchived(requestedId) ? "" : requestedId;
    const { ui: currentUi, dashboardPlayers } = store.getState();
    const fallbackPlayer = options.requiredFocusId ? null : findSquadPlayer(getSquadState(), safePlayerId);
    const fallbackDetail = fallbackPlayer ? buildLegacyPlayerDetail(fallbackPlayer) : null;
    // Squad knows the identity, but its empty collections say nothing about the saved plan.
    const profile = fallbackDetail?.profile || dashboardPlayers.find((entry) => entry.profile?.playerId === safePlayerId)?.profile;
    store.setState({
      playerDetail: safePlayerId ? { profile, pending: true } : null,
      ui: {
        openFilterMenu: "",
        selectedPlayerId: safePlayerId,
        ...(safePlayerId !== currentUi.selectedPlayerId ? {
          focusModeId: "",
          linkedFocusId: "",
          observationType: "",
          expandedFocusId: "",
          clipBankVisibleCount: idpClipBankPageSize,
          idpPlayerBoardExerciseSearchOpen: false,
          idpPlayerBoardExerciseSearchQuery: "",
          idpPlayerBoardExerciseVisibleCount: 3,
        } : {}),
        selectedFocusId: "",
        profileView: options.profileView || (options.preserveProfileView ? currentUi.profileView || "development" : "development"),
        ...(options.profileView === "clip-bank" ? { clipBankSearchQuery: "" } : {}),
        actionMode: "",
        editEvidenceId: "",
        editGoalId: "",
        error: "",
        selectedClipBankIds: [],
        clipPreviewOpen: false,
        clipPreviewQueueIds: [],
        clipPreviewActiveIndex: 0,
        clipPreviewStatus: "",
        clipPreviewMessage: "",
        clipPreviewObjectUrl: "",
      },
    });
    if (!safePlayerId) return;
    try {
      const payload = await api.loadPlayer(safePlayerId);
      if (generation !== loadGeneration || store.getState().ui.selectedPlayerId !== safePlayerId || roster.clearArchivedSelection()) return;
      const normalized = normalizePlayerPayload(payload, fallbackDetail);
      // A source link must resolve its exact saved focus, never a Squad fallback or a different focus.
      if (options.requiredFocusId) {
        const focus = normalized.focuses.find(item => item.id === options.requiredFocusId);
        if (!options.isCurrent() || normalized.profile.playerId !== safePlayerId || isInactiveIdpProfile(normalized.profile)
            || !focus || focus.playerId !== safePlayerId || focus.status === "Archived") {
          throw new Error("This linked focus is unavailable.");
        }
        store.setState({ playerDetail: normalized, ui: {
          selectedFocusId: focus.id, expandedFocusId: focus.id, linkedFocusId: "", focusModeId: "", error: "", message: "",
        } });
        return normalized;
      }
      if (!normalized.profile.playerId && fallbackPlayer) {
        store.setState({ playerDetail: fallbackDetail, ui: { error: "" } });
        return;
      }
      // A player-only read cannot advance the revision of the squad status snapshot.
      store.setState({ playerDetail: normalized, ui: { error: "" } });
      return normalized;
    } catch (error) {
      if (generation !== loadGeneration || store.getState().ui.selectedPlayerId !== safePlayerId || roster.clearArchivedSelection()) return;
      if (options.requiredFocusId) {
        store.setState({ playerDetail: null, ui: {
          selectedPlayerId: "", expandedFocusId: "", message: "", error: "This linked focus is unavailable.",
        } });
        return;
      }
      store.setState({
        playerDetail: fallbackDetail,
        ui: { error: fallbackDetail ? "" : error.message || "Could not load player IDP." },
      });
    }
  }

  async function refreshSelectedPlayer({ background = false } = {}) {
    roster.clearArchivedSelection();
    const initial = store.getState();
    const playerId = selectedPlayerIdFromState(initial);
    if (background && playerId && initial.playerDetail?.pending) return false;
    const generation = ++loadGeneration;
    const initialUi = JSON.stringify(initial.ui);
    const fallback = buildIdpDashboardFromSquadState(getSquadState());
    // Keep the last complete snapshot visible until both reads have succeeded.
    const [dashboardPayload, playerPayload] = await Promise.all([
      api.loadDashboard(),
      playerId ? api.loadPlayer(playerId) : Promise.resolve(null),
    ]);
    const latest = store.getState();
    if (generation !== loadGeneration || latest.ui.selectedPlayerId !== playerId || roster.clearArchivedSelection()) return false;
    if (background && (
      hasActiveEditingSurface(latest.ui) || JSON.stringify(latest.ui) !== initialUi ||
      latest.playerDetail !== initial.playerDetail || latest.dashboardPlayers !== initial.dashboardPlayers
    )) return false;
    const dashboardPlayers = normalizeDashboardPayload(dashboardPayload, fallback);
    const fallbackPlayer = findSquadPlayer(getSquadState(), playerId);
    const fallbackDetail = fallbackPlayer ? buildLegacyPlayerDetail(fallbackPlayer) : null;
    store.setState({
      dashboardPlayers: roster.visible(dashboardPlayers.length ? dashboardPlayers : fallback),
      ...(playerPayload ? { playerDetail: normalizePlayerPayload(playerPayload, fallbackDetail) } : {}),
      sync: normalizeSyncPayload(dashboardPayload),
      ...(background ? {} : { ui: { error: "" } }),
    });
    return true;
  }

  async function checkForExternalUpdates() {
    const currentState = store.getState();
    if (currentState.ui.loading || hasActiveEditingSurface(currentState.ui)) return false;
    const payload = await api.loadSync();
    const latestState = store.getState();
    if (latestState.ui.loading || hasActiveEditingSurface(latestState.ui)) return false;
    const nextSync = normalizeSyncPayload(payload);
    const currentRevision = normalizeText(latestState.sync?.revision, 120);
    if (!nextSync.revision || !currentRevision) {
      store.setState({ sync: nextSync });
      return false;
    }
    if (nextSync.revision === currentRevision) {
      store.setState({ sync: nextSync });
      return false;
    }
    return refreshSelectedPlayer({ background: true });
  }

  async function createFocus(formData) {
    const playerId = selectedPlayerIdFromState(store.getState());
    const payload = Object.fromEntries(formData.entries());
    const focusId = payload.focusId || payload.id || "";
    const result = focusId && !String(focusId).startsWith("legacy-focus-")
      ? await api.updateFocus({ ...payload, id: focusId, playerId })
      : await api.createFocus({ ...payload, playerId });
    const savedFocusId = result?.focus?.id || focusId;
    store.setState({ ui: {
      actionMode: "",
      selectedFocusId: savedFocusId,
      ...(payload.gameModelActionId ? { expandedFocusId: savedFocusId } : {}),
      message: "Focus saved.",
    } });
    await refreshSelectedPlayer();
  }

  async function archiveFocus(focusId = "", rowVersion = 0) {
    const initial = store.getState();
    const playerId = selectedPlayerIdFromState(initial);
    const safeFocusId = persistedFocusId({ id: focusId });
    if (!playerId || !safeFocusId) throw new Error("Current focus could not be archived.");
    const focus = initial.playerDetail?.focuses?.find((item) => item.id === safeFocusId);
    await api.archiveFocus({ id: safeFocusId, playerId, rowVersion: rowVersion || focus?.rowVersion || 1 });
    const { ui } = store.getState();
    if (ui.selectedPlayerId !== playerId) return false;
    const sameEditor = ui.actionMode === initial.ui.actionMode && ui.selectedFocusId === initial.ui.selectedFocusId;
    store.setState({ ui: {
      ...(sameEditor ? { actionMode: "", actionDefault: "" } : {}),
      ...(ui.selectedFocusId === safeFocusId ? { selectedFocusId: "" } : {}),
      ...(ui.focusModeId === safeFocusId ? { focusModeId: "", observationType: "" } : {}),
      ...(ui.expandedFocusId === safeFocusId ? { expandedFocusId: "" } : {}),
      message: "Focus archived.",
      error: "",
    } });
    try {
      return await refreshSelectedPlayer();
    } catch {
      if (selectedPlayerIdFromState(store.getState()) === playerId) {
        store.setState({ ui: { error: "Focus was archived. Reload the player profile to update the focus list." } });
      }
      return false;
    }
  }

  async function deleteFocus(focusId = "") {
    const playerId = selectedPlayerIdFromState(store.getState());
    const safeFocusId = persistedFocusId({ id: focusId });
    if (!playerId || !safeFocusId) throw new Error("Current focus could not be deleted.");
    const focus = store.getState().playerDetail?.focuses?.find((item) => item.id === safeFocusId);
    await api.deleteFocus({ id: safeFocusId, playerId, rowVersion: focus?.rowVersion || 1 });
    store.setState({ ui: { actionMode: "", message: "Focus deleted from the active IDP view." } });
    await refreshSelectedPlayer();
  }

  function ensureObservationFocus(formData) {
    const formFocusId = persistedFocusId({ id: formData.get("focusId") || "" });
    if (formFocusId) return formFocusId;
    throw new Error("Choose a focus before adding observations.");
  }

  async function addEvidence(formData) {
    const playerId = selectedPlayerIdFromState(store.getState());
    const focusId = ensureObservationFocus(formData);
    await api.addEvidence({
      playerId,
      focusId,
      evidenceType: formData.get("evidenceType"),
      note: formData.get("note"),
      sourceModule: "idp",
    });
    store.setState({ ui: { actionMode: "", message: "Observation added." } });
    await refreshSelectedPlayer();
  }

  async function updateEvidence(formData) {
    const playerId = selectedPlayerIdFromState(store.getState());
    const evidenceId = normalizeText(formData.get("evidenceId"), 160);
    if (!playerId || !evidenceId) throw new Error("Observation could not be updated.");
    await api.updateEvidence({
      id: evidenceId,
      playerId,
      evidenceType: formData.get("evidenceType"),
      note: formData.get("note"),
    });
    store.setState({ ui: { actionMode: "", editEvidenceId: "", message: "Observation updated." } });
    await refreshSelectedPlayer();
  }

  async function deleteEvidence(evidenceId = "") {
    const playerId = selectedPlayerIdFromState(store.getState());
    const safeEvidenceId = normalizeText(evidenceId, 160);
    if (!playerId || !safeEvidenceId) throw new Error("Observation could not be deleted.");
    await api.deleteEvidence({ id: safeEvidenceId, playerId });
    store.setState({ ui: { actionMode: "", editEvidenceId: "", message: "Observation deleted." } });
    await refreshSelectedPlayer();
  }

  async function removeClipBankItem(clipBankItemId = "") {
    const playerId = selectedPlayerIdFromState(store.getState());
    const safeClipBankItemId = normalizeText(clipBankItemId, 160);
    if (!playerId || !safeClipBankItemId) throw new Error("Clip could not be removed from the player Clip Bank.");
    await api.removeClipBankItem({ id: safeClipBankItemId, playerId });
    store.setState({ ui: { clipPreviewOpen: false, clipPreviewQueueIds: [], selectedClipBankIds: [], message: "Clip removed from this player's Clip Bank." } });
    await refreshSelectedPlayer();
  }

  async function removeSelectedClips(playerId, ids) {
    const { ui, playerDetail } = store.getState();
    if (ui.removingClipBankFor || !playerId || ui.selectedPlayerId !== playerId ||
        playerDetail?.profile?.playerId !== playerId || isInactiveIdpProfile(playerDetail.profile)) return;
    const available = new Set(playerDetail.clipBank.map(clip => clip.id));
    const pending = [...new Set(ids)];
    if (!pending.length || pending.some(id => !id || !available.has(id) || !ui.selectedClipBankIds.includes(id))) {
      throw new Error("The Clip Bank has changed. Check the selection and try again.");
    }
    const removed = new Set();
    const onPlayer = () => store.getState().ui.selectedPlayerId === playerId;
    store.setState({ ui: { removingClipBankFor: playerId, message: "", error: "" } });
    try {
      // Keep the existing per-link permission and audit checks, then refresh the bank once.
      for (const id of pending) {
        if (!onPlayer()) return;
        try {
          await api.removeClipBankItem({ id, playerId });
          removed.add(id);
        } catch {
          break;
        }
      }
      if (!onPlayer()) return;
      const selectedClipBankIds = store.getState().ui.selectedClipBankIds.filter(id => !removed.has(id));
      store.setState({ ui: { selectedClipBankIds } });
      await refreshSelectedPlayer();
      if (!onPlayer()) return;
      if (removed.size < pending.length) {
        throw new Error(`Removed ${removed.size} of ${pending.length} clips. Check the remaining selection and try again.`);
      }
      store.setState({ ui: { message: `${removed.size} ${removed.size === 1 ? "clip" : "clips"} removed from this player's Clip Bank.` } });
    } finally {
      store.setState({ ui: { removingClipBankFor: "" } });
    }
  }

  async function savePlayerBoard(payload = {}) {
    const playerId = selectedPlayerIdFromState(store.getState());
    const safePayload = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
    const focusId = persistedFocusId({ id: safePayload.focusId || "" });
    if (!playerId) {
      throw new Error("Select a player before saving Player Board.");
    }
    const interventionId = normalizeText(safePayload.id || safePayload.interventionId, 160);
    const rowVersion = numberOrFallback(safePayload.rowVersion, 0);
    let result;
    if (interventionId && rowVersion > 0) {
      result = await api.updateIntervention({
        ...safePayload,
        id: interventionId,
        playerId,
        ...(Object.hasOwn(safePayload, "focusId") ? { focusId } : {}),
        rowVersion,
      });
    } else {
      result = await api.createIntervention({
        ...safePayload,
        playerId,
        focusId,
      });
    }
    if (selectedPlayerIdFromState(store.getState()) !== playerId) return;
    const saved = result?.intervention ? normalizeIdpDevelopmentIntervention(result.intervention) : null;
    const detail = store.getState().playerDetail;
    store.setState({
      ...(saved ? { playerDetail: { ...detail, interventions: [saved, ...(detail.interventions || []).filter((item) => item.id !== saved.id && !String(item.id).startsWith("draft-"))] } } : {}),
      ui: {
        idpPlayerBoardOpen: false,
        idpPlayerBoardPreviewOpen: false,
        idpPlayerBoardSelectedElementId: "",
        idpPlayerBoardSelectedElementIds: [],
        idpPlayerBoardSelectedInterventionId: result?.intervention?.id || interventionId,
        idpPlayerBoardExerciseSearchQuery: "",
        message: "Player Board saved.",
      },
    });
    try {
      await refreshSelectedPlayer();
    } catch {
      store.setState({ ui: { error: "Exercise saved. The latest player data could not be refreshed." } });
    }
  }

  async function deletePlayerBoard(payload = {}) {
    const playerId = selectedPlayerIdFromState(store.getState());
    const interventionId = normalizeText(payload.id || payload.interventionId, 160);
    const rowVersion = numberOrFallback(payload.rowVersion, 0);
    if (!playerId || !interventionId || rowVersion <= 0) {
      throw new Error("Individual exercise could not be deleted.");
    }
    await api.archiveIntervention({
      id: interventionId,
      playerId,
      rowVersion,
    });
    store.setState({
      ui: {
        idpPlayerBoardOpen: false,
        idpPlayerBoardPreviewOpen: false,
        idpPlayerBoardSelectedElementId: "",
        idpPlayerBoardSelectedElementIds: [],
        idpPlayerBoardSelectedInterventionId: "",
        message: "Individual exercise deleted.",
      },
    });
    await refreshSelectedPlayer();
  }

  async function assignOwner(formData) {
    const playerId = selectedPlayerIdFromState(store.getState());
    const focusId = formData.get("focusId") || "";
    const ownerId = formData.get("ownerId") || "";
    await api.assignOwner({ playerId, focusId, ownerId });
    store.setState({ ui: { actionMode: "", message: ownerId ? "IDP Coach assigned." : "IDP Coach cleared." } });
    await refreshSelectedPlayer();
  }

  async function completeReview(formData) {
    const initial = store.getState();
    const playerId = selectedPlayerIdFromState(initial);
    const focusId = formData.get("focusId");
    const focus = initial.playerDetail?.focuses?.find((item) => item.id === focusId);
    if (!focus?.rowVersion || initial.playerDetail.profile.playerId !== playerId) {
      throw new Error("Choose an active focus before completing a review.");
    }
    const decision = formData.get("decision");
    const result = await api.completeReview({
      playerId,
      focusId,
      rowVersion: focus.rowVersion,
      reviewId: formData.get("submissionId"),
      decision,
      followUpOn: decision === "complete" ? "" : formData.get("followUpOn"),
      progressSummary: formData.get("progressSummary"),
      evidenceSummary: formData.get("evidenceSummary"),
      coachNote: formData.get("coachNote"),
      nextAction: formData.get("nextAction"),
    });
    if (selectedPlayerIdFromState(store.getState()) !== playerId) return;
    if (!result?.review?.id) throw new Error("Could not confirm this review. Check History before trying again.");
    let error = result.warning || "";
    try {
      await refreshSelectedPlayer();
    } catch {
      error = `${error || "Review saved."} Reload the player to see the latest changes.`;
    }
    if (selectedPlayerIdFromState(store.getState()) !== playerId) return;
    store.setState({ ui: {
      actionMode: "", error, message: error ? "" : decision === "complete" ? "Focus completed." : "Review completed.",
      ...(decision === "complete" && !error && initial.ui.selectedFocusId === focusId ? { selectedFocusId: "", expandedFocusId: "" } : {}),
      ...(decision === "complete" && !error && initial.ui.focusModeId === focusId ? { focusModeId: "", observationType: "" } : {}),
    } });
  }

  const { addGoalCheckin, archiveGoal, saveGoal } = createIdpGoalActions({ store, api, refreshSelectedPlayer });

  return {
    addEvidence,
    addGoalCheckin,
    archiveGoal,
    assignOwner,
    checkForExternalUpdates,
    completeReview,
    createFocus,
    archiveFocus,
    deleteFocus,
    deleteEvidence,
    loadDashboard,
    syncRoster: roster.syncRoster,
    refreshSelectedPlayer,
    removeClipBankItem,
    removeSelectedClips,
    savePlayerBoard,
    deletePlayerBoard,
    saveGoal,
    selectPlayer,
    updateEvidence,
    ...createClipBankEditActions({ store, api, context }),
  };
}
