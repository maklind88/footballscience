import { createMedicalProfileDialogs } from "./medical-profile-dialogs.mjs";
import { createMedicalLibraryFilters } from "./medical-library-filters.mjs";
import { createMedicalBoardEditorBindings } from "./medical-board-editor-bindings.mjs";
import { createMedicalRehabClick } from "./medical-rehab-click.mjs";
import { createMedicalWorkspaceClick } from "./medical-workspace-click.mjs";
import { createMedicalInputBindings } from "./medical-input-bindings.mjs";
import { createMedicalSubmitBindings } from "./medical-submit-bindings.mjs";
import { bindMedicalDialogFocus } from "./medical-dialog-focus.mjs";
import { getMedicalState, queryWorkspace } from "./medical-binding-helpers.mjs";

export function bindMedicalRuntimeBindings(deps = {}) {
  const { actions = {}, state = {}, win = globalThis, workspaceElement = null } = deps;
  if (!workspaceElement?.addEventListener) return {};
  bindMedicalDialogFocus(workspaceElement, win);

  const render = actions.renderMedicalTeamWorkspace ?? (() => {});
  const session = { viewGeneration: 0, lastRtpProfileTrigger: null, fieldEditor: null, editorRequest: 0 };
  const renderWorkspace = (...args) => { session.viewGeneration += 1; return render(...args); };
  const canEdit = actions.canEditMedicalTeam ?? (() => false);

  // A receipt may still belong to valid older work, but must not replace feedback
  // for a newer interaction, another date, or another account/team.
  const captureCurrentView = () => {
    const generation = ++session.viewGeneration;
    const scope = win.footballScienceCentralState?.getReadScope?.();
    const date = state.getMedicalState?.()?.selectedDate;
    const panel = workspaceElement.querySelector?.("#medicalModalPanel");
    const section = panel?.dataset?.planSection;
    return () => generation === session.viewGeneration && canEdit() &&
      panel === workspaceElement.querySelector?.("#medicalModalPanel") &&
      section === panel?.dataset?.planSection &&
      scope === win.footballScienceCentralState?.getReadScope?.() &&
      date === state.getMedicalState?.()?.selectedDate;
  };
  const captureRecommendationFeedback = () => {
    const isCurrent = captureCurrentView();
    return (message) => {
      if (!isCurrent()) return;
      render(message, { recommendationFeedbackIsCurrent: isCurrent });
    };
  };

  const recordSync = (eventType, payload) => Promise.resolve(
    actions.recordMedicalDatabaseSyncEvent?.(eventType, payload) ?? { ok: false, stored: false }
  ).catch((error) => ({ ok: false, stored: false, reason: error?.message || "" }));

  const isCanonicalMedicalWriteConfirmed = (result = {}) => Boolean(
    result.ok && (result.canonicalStored === true || result.enabled === false || result.localDev === true)
  );

  const recordCanonicalSync = async (eventType, payload) => {
    const firstResult = await recordSync(eventType, payload);
    if (isCanonicalMedicalWriteConfirmed(firstResult) || firstResult?.code === "medical_recommendation_changed") return firstResult;
    return recordSync(eventType, payload);
  };

  const getRecommendationSyncFailureMessage = (result = {}, action = "Recommendation") => (
    result.code === "medical_recommendation_changed"
      ? `${action} has changed centrally. Refresh Medical before making another recommendation. The original submission remains in the recovery journal.`
      : result.stored
      ? `${action} is in the recovery journal, but central confirmation failed after retry. Do not re-enter it; notify an administrator.`
      : `${action} could not be saved centrally after retry. Check the connection and try again.`
  );

  const syncArchivedRecommendationRecords = async (archivedRecords = []) => {
    for (const archivedRecord of archivedRecords) {
      const syncResult = await recordCanonicalSync("record-archived", {
        playerId: archivedRecord.playerId,
        recordId: archivedRecord.id,
        archivedAt: archivedRecord.archivedAt,
        idempotencyKey: `record-archived:${archivedRecord.id}:${archivedRecord.archivedAt || "archive"}`,
      });
      if (!isCanonicalMedicalWriteConfirmed(syncResult)) return syncResult;
    }
    return { ok: true, canonicalStored: true };
  };

  const getMedicalPlanById = (planId) => {
    const normalizedPlanId = String(planId || "").trim();
    return getMedicalState(state).injuryPlans.find((entry) => entry.id === normalizedPlanId && !actions.isMedicalItemArchived?.(entry)) || null;
  };

  const {
    closeMedicalRtpProfileModal, switchMedicalRtpGuideGroup, jumpToMedicalRtpProfileSection,
    updateMedicalPlanGuidePreview, closeMedicalRtpGuideDraftModal, openMedicalRtpProfileModal,
    openMedicalRtpGuideDraftModal, copyMedicalRtpGuideTemplate,
  } = createMedicalProfileDialogs({ actions, win, workspaceElement, session, renderWorkspace });

  const {
    filterMedicalRtpLibrary, filterMedicalRtpExerciseCatalog, closeMedicalRtpExerciseOverlay,
    openMedicalRtpExerciseOverlay,
  } = createMedicalLibraryFilters({
    state, win, workspaceElement, canEdit, getMedicalPlanById, closeMedicalRtpProfileModal,
    closeMedicalRtpGuideDraftModal,
  });

  const {
    closeMedicalBoardEditorOverlay, allowBoardClose, openMedicalBoardEditorOverlay,
    showMedicalProgramsList, selectMedicalBoardPlan, saveMedicalBoardForPlan, exerciseWorkflow,
    getMedicalBoardTool, getMedicalBoardPointFromEvent, createMedicalBoardElement,
  } = createMedicalBoardEditorBindings({
    actions, win, workspaceElement, session, renderWorkspace, canEdit,
    isCanonicalMedicalWriteConfirmed, recordCanonicalSync, getRecommendationSyncFailureMessage,
    getMedicalPlanById, closeMedicalRtpProfileModal, closeMedicalRtpGuideDraftModal,
    closeMedicalRtpExerciseOverlay, openMedicalRtpExerciseOverlay,
  });

  const showMoreMedicalHistoryRows = (showMoreButton) => {
    const table = showMoreButton.closest?.("[data-medical-history-table]") ?? queryWorkspace(workspaceElement, "[data-medical-history-table]");
    if (!table) return;
    const rows = Array.from(table.querySelectorAll?.("[data-medical-history-row]") ?? []);
    const pageSize = Number(showMoreButton.dataset?.medicalHistoryPageSize || table.dataset?.medicalHistoryPageSize || 25) || 25;
    const visibleCount = rows.filter((row) => !row.hidden).length;
    const nextVisibleCount = Math.min(rows.length, visibleCount + pageSize);
    rows.forEach((row, index) => {
      const isVisible = index < nextVisibleCount;
      row.hidden = !isVisible;
      row.dataset.medicalHistoryRowVisible = isVisible ? "true" : "false";
    });
    const status = table.querySelector?.("[data-medical-history-page-status]");
    if (status) status.textContent = `Showing ${nextVisibleCount} of ${rows.length}`;
    if (nextVisibleCount >= rows.length) showMoreButton.hidden = true;
  };

  const { handleRehabClick } = createMedicalRehabClick({
    actions, state, win, workspaceElement, session, renderWorkspace, canEdit, recordSync,
    getMedicalPlanById, captureCurrentView,
    isCanonicalMedicalWriteConfirmed, recordCanonicalSync, getRecommendationSyncFailureMessage,
    closeMedicalRtpProfileModal, switchMedicalRtpGuideGroup, jumpToMedicalRtpProfileSection,
    closeMedicalRtpGuideDraftModal, openMedicalRtpProfileModal, openMedicalRtpGuideDraftModal,
    copyMedicalRtpGuideTemplate, filterMedicalRtpLibrary, filterMedicalRtpExerciseCatalog,
    closeMedicalRtpExerciseOverlay, openMedicalRtpExerciseOverlay, closeMedicalBoardEditorOverlay,
    allowBoardClose, openMedicalBoardEditorOverlay, showMedicalProgramsList, selectMedicalBoardPlan,
    saveMedicalBoardForPlan, exerciseWorkflow, getMedicalBoardTool, getMedicalBoardPointFromEvent,
    createMedicalBoardElement,
  });

  const { onClick } = createMedicalWorkspaceClick({
    actions, state, win, workspaceElement, session, renderWorkspace, canEdit,
    captureRecommendationFeedback, isCanonicalMedicalWriteConfirmed, recordCanonicalSync,
    getRecommendationSyncFailureMessage, syncArchivedRecommendationRecords, showMoreMedicalHistoryRows,
    handleRehabClick,
  });

  const { onKeydown, onInput, onChange } = createMedicalInputBindings({
    actions, state, workspaceElement, session, renderWorkspace, closeMedicalRtpProfileModal,
    updateMedicalPlanGuidePreview, closeMedicalRtpGuideDraftModal, filterMedicalRtpLibrary,
    filterMedicalRtpExerciseCatalog, closeMedicalRtpExerciseOverlay, closeMedicalBoardEditorOverlay,
    allowBoardClose, selectMedicalBoardPlan,
  });

  const { onSubmit } = createMedicalSubmitBindings({
    captureCurrentView,
    actions, state, session, renderWorkspace, canEdit, recordSync, isCanonicalMedicalWriteConfirmed,
    recordCanonicalSync, getRecommendationSyncFailureMessage, getMedicalPlanById,
    filterMedicalRtpLibrary, filterMedicalRtpExerciseCatalog, openMedicalBoardEditorOverlay,
    saveMedicalBoardForPlan,
  });

  workspaceElement.addEventListener("click", onClick);
  workspaceElement.addEventListener("keydown", onKeydown);
  workspaceElement.addEventListener("input", onInput);
  workspaceElement.addEventListener("change", onChange);
  workspaceElement.addEventListener("submit", onSubmit);

  return { click: onClick, keydown: onKeydown, input: onInput, change: onChange, submit: onSubmit };
}
