import { setStateValue, getMedicalState, queryWorkspace } from "./medical-binding-helpers.mjs";

export function createMedicalInputBindings({
  actions, state, workspaceElement, session, renderWorkspace, closeMedicalRtpProfileModal,
  updateMedicalPlanGuidePreview, closeMedicalRtpGuideDraftModal, filterMedicalRtpLibrary,
  filterMedicalRtpExerciseCatalog, closeMedicalRtpExerciseOverlay, closeMedicalBoardEditorOverlay,
  allowBoardClose, selectMedicalBoardPlan,
}) {
  const onKeydown = (event) => {
    if (event.key === "Escape") session.editorRequest += 1;
    if (event.key === "Escape" && queryWorkspace(workspaceElement, "[data-medical-board-editor-overlay]:not([hidden])")) {
      if (session.fieldEditor && event.defaultPrevented) return;
      event.preventDefault();
      if (!session.fieldEditor) closeMedicalBoardEditorOverlay();
      else allowBoardClose().then(allowed => { if (allowed) closeMedicalBoardEditorOverlay(); });
      return;
    }
    if (event.key === "Escape" && queryWorkspace(workspaceElement, "[data-medical-rtp-exercise-overlay]:not([hidden])")) {
      event.preventDefault();
      closeMedicalRtpExerciseOverlay();
      return;
    }
    if (event.key === "Escape" && queryWorkspace(workspaceElement, "[data-medical-rtp-guide-draft-modal]:not([hidden])")) {
      event.preventDefault();
      closeMedicalRtpGuideDraftModal();
      return;
    }
    if (event.key === "Escape" && queryWorkspace(workspaceElement, "[data-medical-rtp-profile-modal]:not([hidden])")) {
      event.preventDefault();
      closeMedicalRtpProfileModal();
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.target.closest("button, input, select, textarea, label")) return;
    const boardSelectionRow = event.target.closest("[data-medical-select-board-plan]");
    if (boardSelectionRow) {
      event.preventDefault();
      selectMedicalBoardPlan(boardSelectionRow.dataset.medicalSelectBoardPlan);
      return;
    }
    const selectPlayerCard = event.target.closest("[data-medical-select-player]");
    if (!selectPlayerCard) return;
    event.preventDefault();
    actions.openMedicalPlayerModal?.(selectPlayerCard.dataset.medicalSelectPlayer);
  };

  const onInput = (event) => {
    session.viewGeneration += 1;
    if (event.target.closest("[data-medical-rtp-library-search]")) {
      filterMedicalRtpLibrary({ resetLimit: true });
      return;
    }
    if (event.target.closest("[data-medical-rtp-exercise-search]")) {
      filterMedicalRtpExerciseCatalog();
      return;
    }
    const injuryPlanForm = event.target.closest("#medicalInjuryPlanForm");
    if (injuryPlanForm) {
      if (event.target.name === "duration" || event.target.name === "durationUnit") {
        const { duration, durationUnit } = injuryPlanForm.elements;
        injuryPlanForm.querySelectorAll("[data-medical-duration-preset]").forEach(button => {
          button.classList.toggle("is-selected", button.dataset.medicalDuration === duration.value &&
            button.dataset.medicalDurationUnit === durationUnit.value);
        });
      }
      actions.persistMedicalInjuryPlanDraftFromForm?.(injuryPlanForm);
      return;
    }
    const searchInput = event.target.closest("[data-medical-roster-search]");
    if (!searchInput) return;
    const selectionStart = searchInput.selectionStart ?? searchInput.value.length;
    const selectionEnd = searchInput.selectionEnd ?? selectionStart;
    setStateValue(state, "MedicalRosterSearchQuery", searchInput.value);
    renderWorkspace("", { focusRosterSearch: true, searchSelectionStart: selectionStart, searchSelectionEnd: selectionEnd });
  };

  const onChange = (event) => {
    session.viewGeneration += 1;
    const target = event.target.closest("[data-medical-exercise-target]");
    if (target?.value) {
      target.closest("[data-medical-rtp-exercise-catalog]").querySelector("[data-medical-exercise-feedback]").textContent = "";
      return;
    }
    if (event.target.closest("[data-medical-rtp-library-filter]")) {
      filterMedicalRtpLibrary({ resetLimit: true });
      return;
    }
    if (event.target.closest("[data-medical-rtp-exercise-filter], .exercise-bank-views")) {
      filterMedicalRtpExerciseCatalog();
      return;
    }
    const planRtpGuide = event.target.closest("[data-medical-plan-rtp-guide]");
    if (planRtpGuide) {
      updateMedicalPlanGuidePreview(planRtpGuide);
    }
    const reportPicker = event.target.closest("[data-medical-report-date-picker]");
    if (reportPicker) {
      renderWorkspace(undefined, { availabilityReportDate: reportPicker.value });
      return;
    }
    const datePicker = event.target.closest("[data-medical-date-picker]");
    if (datePicker) {
      actions.setMedicalSelectedDate?.(datePicker.value);
      return;
    }
    const statusFilter = event.target.closest("[data-medical-status-filter]");
    if (statusFilter) {
      setStateValue(state, "MedicalStatusFilter", statusFilter.value);
      renderWorkspace();
      return;
    }
    const historyDateFilter = event.target.closest("[data-medical-history-date-filter]");
    if (historyDateFilter) {
      setStateValue(state, "MedicalHistoryDateFilter", historyDateFilter.value || "all");
      renderWorkspace();
      return;
    }
    const historyPlayerFilter = event.target.closest("[data-medical-history-player-filter]");
    if (historyPlayerFilter) {
      setStateValue(state, "MedicalHistoryPlayerFilter", historyPlayerFilter.value || "all");
      renderWorkspace();
      return;
    }
    const bulkDate = event.target.closest("[data-medical-bulk-date]");
    if (bulkDate) {
      actions.updateMedicalBulkActivityControls?.(bulkDate.closest("#medicalBulkRecommendationForm"));
      return;
    }
    const recommendationStatus = event.target.closest("#medicalRecommendationStatus");
    if (recommendationStatus) {
      const form = recommendationStatus.closest("[data-medical-recommendation-form]");
      const participationSelect = form?.querySelector("#medicalRecommendationParticipation") ?? queryWorkspace(workspaceElement, "#medicalRecommendationParticipation");
      const preview = form?.querySelector("[data-medical-recommendation-preview]") ?? queryWorkspace(workspaceElement, "[data-medical-recommendation-preview]");
      const dateInput = form?.querySelector("[name='date']");
      const status = actions.getMedicalStatusOption?.(recommendationStatus.value);
      if (participationSelect && status.defaultParticipation !== null) participationSelect.value = String(status.defaultParticipation);
      if (preview) {
        const participation = actions.normalizeMedicalParticipation?.(participationSelect?.value, status.defaultParticipation ?? 100);
        preview.textContent = `${participation}% / ${actions.getMedicalStatusOptionForDate?.(status.key, dateInput?.value || getMedicalState(state).selectedDate).label}`;
      }
    }
    const recommendationRtpPhase = event.target.closest("#medicalRecommendationRtpPhase");
    if (recommendationRtpPhase) {
      const form = recommendationRtpPhase.closest("[data-medical-recommendation-form]");
      const participationInput = form?.querySelector("#medicalRecommendationParticipation");
      const statusInput = form?.querySelector("#medicalRecommendationStatus");
      const dateInput = form?.querySelector("[name='date']");
      const preview = form?.querySelector("[data-medical-recommendation-preview]") ?? queryWorkspace(workspaceElement, "[data-medical-recommendation-preview]");
      const phase = actions.getMedicalRtpPhaseOption?.(recommendationRtpPhase.value);
      if (participationInput && statusInput) {
        participationInput.value = String(phase.participation);
        statusInput.value = phase.status;
        form.querySelectorAll("[data-medical-recommendation-preset]").forEach((button) => {
          button.classList.toggle("is-selected", actions.normalizeMedicalParticipation?.(button.dataset.medicalParticipation) === phase.participation);
        });
        if (preview) preview.textContent = `${phase.participation}% / ${actions.getMedicalStatusOptionForDate?.(phase.status, dateInput?.value || getMedicalState(state).selectedDate, phase.key).label}`;
      }
      return;
    }
    const bulkParticipation = event.target.closest("[data-medical-bulk-participation]");
    if (bulkParticipation) {
      const form = bulkParticipation.closest("#medicalBulkRecommendationForm");
      const phaseSelect = form?.querySelector("[data-medical-bulk-rtp-phase]");
      const phasePreview = form?.querySelector("[data-medical-bulk-rtp-preview]");
      const dateValue = form?.querySelector("[data-medical-bulk-date]")?.value || getMedicalState(state).selectedDate;
      const activityContext = actions.getMedicalRecommendationActivityContext?.(dateValue);
      const participation = actions.normalizeMedicalParticipation?.(bulkParticipation.value, 75);
      const phaseKey = actions.getMedicalRtpPhaseForRecommendation?.(actions.getMedicalStatusForParticipation?.(participation), participation, activityContext.type);
      if (phaseSelect) phaseSelect.value = phaseKey;
      if (phasePreview) {
        if ("value" in phasePreview) phasePreview.value = actions.getMedicalRtpPhaseOption?.(phaseKey).label;
        else phasePreview.textContent = actions.getMedicalRtpPhaseOption?.(phaseKey).label;
      }
      return;
    }
    const bulkRtpPhase = event.target.closest("[data-medical-bulk-rtp-phase]");
    if (bulkRtpPhase) {
      const form = bulkRtpPhase.closest("#medicalBulkRecommendationForm");
      const participationSelect = form?.querySelector("[data-medical-bulk-participation]");
      const phase = actions.getMedicalRtpPhaseOption?.(bulkRtpPhase.value);
      if (participationSelect) participationSelect.value = String(phase.participation);
      return;
    }
    const planRtpPhase = event.target.closest("[data-medical-plan-rtp-phase]");
    if (planRtpPhase) {
      const form = planRtpPhase.closest("#medicalInjuryPlanForm");
      const statusSelect = form?.querySelector("[name='status']");
      const participationSelect = form?.querySelector("[data-medical-plan-participation]");
      const phase = actions.getMedicalRtpPhaseOption?.(planRtpPhase.value);
      if (statusSelect) statusSelect.value = phase.status;
      if (participationSelect) participationSelect.value = String(phase.participation);
    }
    const injuryPlanForm = event.target.closest("#medicalInjuryPlanForm");
    if (injuryPlanForm) {
      actions.persistMedicalInjuryPlanDraftFromForm?.(injuryPlanForm);
    }
  };

  return { onKeydown, onInput, onChange };
}
