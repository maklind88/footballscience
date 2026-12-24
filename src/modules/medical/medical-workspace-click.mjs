import { shareMedicalParticipation } from "./medical-player-participation.mjs";
import {
  callOptional, getStateValue, setStateValue, getMedicalState, queryWorkspace,
} from "./medical-binding-helpers.mjs";

export function createMedicalWorkspaceClick({
  actions, state, win, workspaceElement, session, renderWorkspace, canEdit,
  captureRecommendationFeedback, isCanonicalMedicalWriteConfirmed, recordCanonicalSync,
  getRecommendationSyncFailureMessage, syncArchivedRecommendationRecords, showMoreMedicalHistoryRows,
  handleRehabClick,
}) {
  const onClick = async (event) => {
    // A slow first import must not replace a newer interaction or steal focus.
    session.editorRequest += 1;
    const participationAction = event.target.closest("[data-medical-participation-action]");
    if (participationAction) {
      if (canEdit()) await shareMedicalParticipation(participationAction, win);
      return;
    }
    const remaining = event.target.closest("[data-medical-remaining]");
    if (remaining) {
      setStateValue(state, "MedicalOperationsTab", "availability");
      setStateValue(state, "MedicalStatusFilter", remaining.getAttribute("aria-pressed") === "true" ? "all" : "not-set");
      setStateValue(state, "MedicalRosterSearchQuery", "");
      const reportDate = remaining.dataset.medicalRemaining;
      if (reportDate && reportDate !== getMedicalState(state).selectedDate) actions.setMedicalSelectedDate(reportDate);
      else renderWorkspace();
      workspaceElement.querySelector?.("[data-medical-remaining]")?.focus({ preventScroll: true });
      return;
    }
    const reportButton = event.target.closest("[data-medical-report-player]");
    if (reportButton) {
      const { medicalReportPlayer: playerId, medicalReportDate: reportDate } = reportButton.dataset;
      if (!getMedicalState(state).players?.some(player => player.id === playerId)) {
        renderWorkspace("This player is not in the current Medical roster.");
        return;
      }
      getMedicalState(state).selectedPlayerId = playerId;
      setStateValue(state, "MedicalPlayerModalOpen", true);
      setStateValue(state, "MedicalPlayerModalTab", "profile");
      renderWorkspace(undefined, { reportDate, reportPlayerId: playerId });
      return;
    }
    const closeModalButton = event.target.closest("[data-medical-close-modal]");
    if (closeModalButton) {
      callOptional(actions.closeMedicalPlayerModal);
      return;
    }
    const modalTabButton = event.target.closest("[data-medical-modal-tab]") || event.target.closest("[data-medical-profile-go]");
    if (modalTabButton) {
      const tab = modalTabButton.dataset.medicalModalTab || modalTabButton.dataset.medicalProfileGo;
      setStateValue(state, "MedicalPlayerModalTab", actions.normalizeMedicalPlayerModalTab?.(tab));
      renderWorkspace();
      if (modalTabButton.dataset.medicalProfileGo) {
        workspaceElement.querySelector?.('.medical-modal-tab[aria-selected="true"]')?.focus({ preventScroll: true });
      }
      return;
    }
    const recommendationPreset = event.target.closest("[data-medical-recommendation-preset]");
    if (recommendationPreset) {
      const form = recommendationPreset.closest("[data-medical-recommendation-form]");
      const participationInput = form?.querySelector("#medicalRecommendationParticipation");
      const statusInput = form?.querySelector("#medicalRecommendationStatus");
      const rtpSelect = form?.querySelector("#medicalRecommendationRtpPhase");
      const dateInput = form?.querySelector("[name='date']");
      const preview = form?.querySelector("[data-medical-recommendation-preview]") ?? queryWorkspace(workspaceElement, "[data-medical-recommendation-preview]");
      const selectedDate = getMedicalState(state).selectedDate;
      const participation = actions.normalizeMedicalParticipation?.(recommendationPreset.dataset.medicalParticipation);
      const status = actions.getMedicalStatusOption?.(recommendationPreset.dataset.medicalStatus);
      const activityContext = actions.getMedicalRecommendationActivityContext?.(dateInput?.value || selectedDate);
      const phase = actions.getMedicalRtpPhaseOption?.(actions.getMedicalRtpPhaseForRecommendation?.(status.key, participation, activityContext.type));
      const displayStatus = actions.getMedicalStatusOptionForDate?.(status.key, dateInput?.value || selectedDate, phase.key);
      if (participationInput && statusInput) {
        participationInput.value = String(participation);
        statusInput.value = status.key;
        if (rtpSelect) rtpSelect.value = phase.key;
        form.querySelectorAll("[data-medical-recommendation-preset]").forEach((button) => {
          button.classList.toggle("is-selected", button === recommendationPreset);
        });
        if (preview) preview.textContent = `${participation}% / ${displayStatus.label}`;
      }
      return;
    }
    const actualPreset = event.target.closest("[data-medical-actual-value]");
    if (actualPreset) {
      const form = actualPreset.closest("[data-medical-recommendation-form]");
      const actualInput = form?.querySelector("#medicalActualParticipation");
      if (actualInput) {
        actualInput.value = actualPreset.dataset.medicalActualValue;
        form.querySelectorAll("[data-medical-actual-value]").forEach((button) => {
          button.classList.toggle("is-selected", button === actualPreset);
        });
      }
      return;
    }
    const durationPreset = event.target.closest("[data-medical-duration-preset]");
    if (durationPreset) {
      const form = durationPreset.closest("#medicalInjuryPlanForm");
      const durationInput = form?.querySelector("[name='duration']");
      const durationUnitInput = form?.querySelector("[name='durationUnit']");
      if (durationInput && durationUnitInput) {
        durationInput.value = durationPreset.dataset.medicalDuration;
        durationUnitInput.value = durationPreset.dataset.medicalDurationUnit;
        form.querySelectorAll("[data-medical-duration-preset]").forEach((button) => {
          button.classList.toggle("is-selected", button === durationPreset);
        });
        actions.persistMedicalInjuryPlanDraftFromForm?.(form);
      }
      return;
    }
    const copyHandoverButton = event.target.closest("[data-medical-copy-handover]");
    if (copyHandoverButton) {
      callOptional(actions.copyMedicalCoachHandoverToClipboard);
      return;
    }
    const quickClearButton = event.target.closest("[data-medical-quick-clear]");
    if (quickClearButton) {
      event.preventDefault();
      event.stopPropagation();
      if (!canEdit()) return;
      const result = actions.clearMedicalQuickRecommendation?.(
        quickClearButton.dataset.medicalQuickClear
      ) ?? {};
      const archivedRecords = Array.isArray(result.archivedRecords)
        ? result.archivedRecords
        : result.archivedRecord
          ? [result.archivedRecord]
          : [];
      const playerName = result.player?.name || "Player";
      if (result.cleared && archivedRecords.length) {
        renderWorkspace(`${playerName}: clearing recommendation...`);
        const syncResult = await syncArchivedRecommendationRecords(archivedRecords);
        if (!isCanonicalMedicalWriteConfirmed(syncResult)) {
          renderWorkspace(getRecommendationSyncFailureMessage(syncResult, `${playerName}'s cleared recommendation`));
          return;
        }
      }
      renderWorkspace(
        result.cleared
          ? `${playerName}: recommendation cleared.`
          : result.blockReason || "Recommendation could not be cleared."
      );
      return;
    }
    const quickRecommendationButton = event.target.closest("[data-medical-quick-recommend]");
    if (quickRecommendationButton) {
      event.preventDefault();
      event.stopPropagation();
      if (!canEdit()) return;
      const result = actions.applyMedicalQuickRecommendation?.(
        quickRecommendationButton.dataset.medicalQuickRecommend,
        quickRecommendationButton.dataset.medicalQuickParticipation
      ) ?? {};
      const renderRecommendationFeedback = captureRecommendationFeedback();
      const playerName = result.player?.name || "Player";
      const recordToConfirm = result.record || result.existingRecord || null;
      let confirmedCentrally = false;
      if (recordToConfirm) {
        renderRecommendationFeedback(`${playerName}: confirming ${recordToConfirm.participation}% recommendation...`);
        const syncResult = await recordCanonicalSync("recommendation-saved", {
          playerId: recordToConfirm.playerId,
          record: recordToConfirm,
          idempotencyKey: `recommendation-saved:${recordToConfirm.id}`,
        });
        confirmedCentrally = syncResult.canonicalStored === true;
        if (!isCanonicalMedicalWriteConfirmed(syncResult)) {
          renderRecommendationFeedback(getRecommendationSyncFailureMessage(syncResult, `${playerName}'s recommendation`));
          return;
        }
      }
      const archivedRecords = Array.isArray(result.archivedRecords)
        ? result.archivedRecords
        : result.archivedRecord
          ? [result.archivedRecord]
          : [];
      if (archivedRecords.length) {
        const archiveResult = await syncArchivedRecommendationRecords(archivedRecords);
        if (!isCanonicalMedicalWriteConfirmed(archiveResult)) {
          renderRecommendationFeedback(getRecommendationSyncFailureMessage(archiveResult, `${playerName}'s recommendation update`));
          return;
        }
      }
      renderRecommendationFeedback(
        result.record
          ? `${playerName}: ${result.record.participation}% recommendation saved.${confirmedCentrally ? " Confirmed centrally." : ""}`
          : result.unchanged
            ? `${playerName}: recommendation already set.`
            : result.blockReason || "Recommendation could not be saved."
      );
      return;
    }
    const bulkToggleButton = event.target.closest("[data-medical-bulk-toggle]");
    if (bulkToggleButton && canEdit()) {
      event.preventDefault();
      event.stopPropagation();
      actions.toggleMedicalBulkPlayer?.(bulkToggleButton.dataset.medicalBulkToggle);
      return;
    }
    const bulkMenuToggleButton = event.target.closest("[data-medical-bulk-menu-toggle]");
    if (bulkMenuToggleButton && canEdit()) {
      setStateValue(state, "MedicalBulkRecommendationOpen", !getStateValue(state, "MedicalBulkRecommendationOpen", false));
      renderWorkspace();
      return;
    }
    const bulkSelectVisibleButton = event.target.closest("[data-medical-bulk-select-visible]");
    if (bulkSelectVisibleButton && canEdit()) {
      actions.setMedicalBulkSelection?.(actions.getFilteredMedicalPlayers?.().map((player) => player.id));
      return;
    }
    const bulkSelectNotSetButton = event.target.closest("[data-medical-bulk-select-not-set]");
    if (bulkSelectNotSetButton && canEdit()) {
      const form = bulkSelectNotSetButton.closest("#medicalBulkRecommendationForm");
      const dateValue = form?.querySelector("[data-medical-bulk-date]")?.value;
      actions.setMedicalBulkNotSetSelection?.(dateValue, actions.getFilteredMedicalPlayers?.());
      return;
    }
    const bulkClearButton = event.target.closest("[data-medical-bulk-clear]");
    if (bulkClearButton && canEdit()) {
      actions.setMedicalBulkSelection?.([]);
      return;
    }
    const operationsTabButton = event.target.closest("[data-medical-ops-tab]") || event.target.closest("[data-medical-subtab]");
    if (operationsTabButton) {
      const nextTab = actions.normalizeMedicalOperationsTab?.(operationsTabButton.dataset.medicalOpsTab || operationsTabButton.dataset.medicalSubtab);
      setStateValue(state, "MedicalOperationsTab", nextTab);
      renderWorkspace();
      if (nextTab === "rtp-library" && typeof actions.loadMedicalRtpLibraryProfiles === "function") {
        const result = await actions.loadMedicalRtpLibraryProfiles();
        if (result?.changed && getStateValue(state, "MedicalOperationsTab") === "rtp-library") {
          renderWorkspace();
        }
      }
      return;
    }
    if (event.target.closest("[data-medical-history-reset]")) {
      setStateValue(state, "MedicalHistoryDateFilter", "all");
      setStateValue(state, "MedicalHistoryPlayerFilter", "all");
      setStateValue(state, "MedicalHistorySearchQuery", "");
      renderWorkspace();
      workspaceElement.querySelector?.("[data-medical-history-search]")?.focus();
      return;
    }
    const historyShowMoreButton = event.target.closest("[data-medical-history-show-more]");
    if (historyShowMoreButton) {
      event.preventDefault();
      showMoreMedicalHistoryRows(historyShowMoreButton);
      return;
    }
    return handleRehabClick(event);
  };

  return { onClick };
}
