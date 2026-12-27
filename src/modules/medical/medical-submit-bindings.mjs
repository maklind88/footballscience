import { updateMedicalProgramExercise } from "./medical-program-exercise-update.mjs";
import { setStateValue, getMedicalState } from "./medical-binding-helpers.mjs";

export function createMedicalSubmitBindings({
  captureCurrentView,
  actions, state, session, renderWorkspace, canEdit, recordSync, isCanonicalMedicalWriteConfirmed,
  recordCanonicalSync, getRecommendationSyncFailureMessage, getMedicalPlanById,
  filterMedicalRtpLibrary, filterMedicalRtpExerciseCatalog, openMedicalBoardEditorOverlay,
  saveMedicalBoardForPlan,
}) {
  const onSubmit = async (event) => {
    session.viewGeneration += 1;
    if (event.target.closest("[data-medical-rtp-exercise-controls]")) {
      event.preventDefault();
      filterMedicalRtpExerciseCatalog();
      return;
    }
    const boardExerciseForm = event.target.closest("[data-medical-board-exercise-form]");
    if (boardExerciseForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const planId = boardExerciseForm.dataset.medicalBoardExerciseForm;
      const values = actions.getPlatformFormValues?.(boardExerciseForm) || {};
      const title = String(values.title || "").trim();
      if (!planId || !title) {
        renderWorkspace("Add an exercise name first.");
        return openMedicalBoardEditorOverlay(planId);
      }
      const phase = String(values.phase || "").trim();
      const dose = String(values.dose || "").trim();
      const focusArea = String(values.focusArea || "").trim();
      const detail = String(values.detail || "").trim();
      const exercise = {
        id: `medical-board-exercise-${Date.now()}`,
        title,
        phase,
        dose,
        focusArea,
        detail,
        createdAt: new Date().toISOString(),
      };
      const editingId = boardExerciseForm.dataset.medicalExerciseEditId || "";
      const plan = getMedicalPlanById(planId);
      if (!plan || (editingId && !plan.medicalBoard?.exercises?.some(item => item.id === editingId))) {
        renderWorkspace("This exercise or plan has changed. Review the current program before saving again.");
        return;
      }
      saveMedicalBoardForPlan(planId, (board, currentPlan) => updateMedicalProgramExercise(board, currentPlan, exercise, editingId),
        `${title} ${editingId ? "updated in" : "added to"} the rehab program.`,
        { openEditor: Boolean(boardExerciseForm.closest?.("[data-medical-board-editor-overlay]")), sourceForm: boardExerciseForm });
      return;
    }
    const rtpCaseLinkerForm = event.target.closest("[data-medical-rtp-case-linker-form]");
    if (rtpCaseLinkerForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const profileSelect = rtpCaseLinkerForm.querySelector?.("[data-medical-rtp-case-profile]");
      const draft = actions.getMedicalRtpLibraryStarterDraftForPlan?.(
        profileSelect?.value,
        rtpCaseLinkerForm.dataset.medicalPlanId
      );
      if (!draft?.playerId) {
        renderWorkspace("RTP Library starter could not be linked to this active case.");
        return;
      }
      actions.setMedicalInjuryPlanDraft?.(draft.playerId, draft);
      setStateValue(state, "MedicalSelectedPlayerId", draft.playerId);
      setStateValue(state, "MedicalPlayerModalOpen", true);
      setStateValue(state, "MedicalPlayerModalTab", "plan");
      renderWorkspace(`${draft.rtpLibraryProfileName || draft.injuryType} starter opened in Medical Plan draft. Review and save before it becomes active.`);
      return;
    }
    const rtpLibraryControls = event.target.closest("[data-medical-rtp-library-controls]");
    if (rtpLibraryControls) {
      event.preventDefault();
      filterMedicalRtpLibrary();
      return;
    }
    const historyFilterForm = event.target.closest("[data-medical-history-filter-form]");
    if (historyFilterForm) {
      event.preventDefault();
      const searchInput = historyFilterForm.querySelector?.("[data-medical-history-search]");
      const dateFilter = historyFilterForm.querySelector?.("[data-medical-history-date-filter]");
      const playerFilter = historyFilterForm.querySelector?.("[data-medical-history-player-filter]");
      setStateValue(state, "MedicalHistorySearchQuery", searchInput?.value || "");
      setStateValue(state, "MedicalHistoryDateFilter", dateFilter?.value || "all");
      setStateValue(state, "MedicalHistoryPlayerFilter", playerFilter?.value || "all");
      renderWorkspace();
      return;
    }
    const governanceForm = event.target.closest("#medicalGovernanceForm");
    if (governanceForm) {
      event.preventDefault();
      const saved = actions.updateMedicalGovernancePolicy?.(actions.getPlatformFormValues?.(governanceForm));
      if (saved) {
        const medicalState = getMedicalState(state);
        recordSync("governance-saved", { policy: medicalState.policy, idempotencyKey: `governance-saved:${medicalState.policy?.updatedAt || Date.now()}` });
      }
      renderWorkspace(saved ? "Medical governance policy saved." : "Medical governance policy could not be saved.");
      return;
    }
    const rosterImportForm = event.target.closest("#medicalRosterImportForm");
    if (rosterImportForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const values = actions.getPlatformFormValues?.(rosterImportForm);
      const importResult = actions.parseMedicalRosterText?.(values.rosterText);
      const players = importResult.players;
      const skippedCount = importResult.skippedLines.length;
      if (!players.length) {
        const skippedMessage = skippedCount ? ` ${skippedCount} line(s) could not be parsed.` : "";
        renderWorkspace(`No players found in the roster paste.${skippedMessage}`);
        return;
      }
      actions.upsertMedicalPlayers?.(players);
      recordSync("players-imported", { players, importedCount: players.length, idempotencyKey: `players-imported:${Date.now()}` });
      rosterImportForm.reset();
      const skippedMessage = skippedCount ? ` ${skippedCount} line${skippedCount === 1 ? "" : "s"} could not be parsed and were skipped.` : "";
      renderWorkspace(`${players.length} player${players.length === 1 ? "" : "s"} imported.${skippedMessage}`);
      return;
    }
    const bulkRecommendationForm = event.target.closest("#medicalBulkRecommendationForm");
    if (bulkRecommendationForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const selectedCount = actions.getMedicalBulkSelectedPlayers?.().length;
      if (!selectedCount) {
        renderWorkspace("Select players before applying a bulk recommendation.");
        return;
      }
      const result = actions.applyMedicalBulkRecommendation?.(actions.getPlatformFormValues?.(bulkRecommendationForm));
      if (result.savedCount) {
        renderWorkspace(`Saving ${result.savedCount} bulk recommendation${result.savedCount === 1 ? "" : "s"}...`);
        const syncResult = await recordCanonicalSync("bulk-recommendation-saved", {
          records: result.records,
          recordIds: result.records.map((record) => record.id),
          date: result.records[0]?.date || getMedicalState(state).selectedDate,
          idempotencyKey: `bulk-recommendation-saved:${result.records.map((record) => record.id).join("|")}`,
        });
        if (!isCanonicalMedicalWriteConfirmed(syncResult)) {
          renderWorkspace(getRecommendationSyncFailureMessage(syncResult, "Bulk recommendations"));
          return;
        }
      }
      const skippedText = result.blockReason ? ` ${result.blockReason}` : result.blockedCount ? ` ${result.blockedCount} skipped for clearance: ${result.blockedNames.slice(0, 3).join(", ")}${result.blockedNames.length > 3 ? "..." : ""}.` : "";
      const bulkMessage = result.savedCount ? `${result.savedCount} bulk recommendation${result.savedCount === 1 ? "" : "s"} saved.${skippedText}` : result.blockReason || "No bulk recommendations saved.";
      renderWorkspace(bulkMessage);
      return;
    }
    const newPlayerForm = event.target.closest("#medicalNewPlayerForm");
    if (newPlayerForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const player = actions.normalizeMedicalPlayer?.(actions.getPlatformFormValues?.(newPlayerForm));
      if (!player) {
        renderWorkspace("Player name is required.");
        return;
      }
      actions.upsertMedicalPlayers?.([player]);
      recordSync("player-added", { playerId: player.id, player, idempotencyKey: `player-added:${player.id}` });
      newPlayerForm.reset();
      renderWorkspace("Player added.");
      return;
    }
    const injuryPlanForm = event.target.closest("#medicalInjuryPlanForm");
    if (injuryPlanForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const draft = actions.getMedicalInjuryPlanFormDraft?.(injuryPlanForm);
      const plan = draft?.planId ? actions.updateMedicalInjuryPlan?.(draft) : actions.addMedicalInjuryPlan?.(draft);
      if (plan) {
        const eventType = draft?.planId ? "availability-plan-updated" : "availability-plan-created";
        renderWorkspace("Saving medical plan centrally...");
        const isCurrent = captureCurrentView();
        const syncResult = await recordCanonicalSync(eventType, {
          playerId: plan.playerId,
          planId: plan.id,
          plan,
          idempotencyKey: `${eventType}:${plan.id}:${plan.updatedAt || Date.now()}`,
        });
        if (!isCurrent()) return;
        if (!isCanonicalMedicalWriteConfirmed(syncResult)) {
          renderWorkspace(getRecommendationSyncFailureMessage(syncResult, "Medical plan"));
          return;
        }
        actions.clearMedicalInjuryPlanDraft?.(plan.playerId);
      }
      renderWorkspace(plan ? `Availability plan ${draft?.planId ? "updated" : "created"}.` : "Availability plan could not be saved.",
        { planSavedFor: plan?.playerId });
      return;
    }
    const recommendationForm = event.target.closest("[data-medical-recommendation-form]");
    if (recommendationForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const values = actions.getPlatformFormValues?.(recommendationForm);
      const participation = actions.normalizeMedicalParticipation?.(values.participation);
      const blockReason = actions.getMedicalRecommendationBlockReason?.(values.playerId, participation, values.date);
      if (blockReason) {
        renderWorkspace(blockReason);
        return;
      }
      const record = actions.addMedicalRecord?.(values);
      if (record) {
        renderWorkspace("Saving status centrally...");
        const isCurrent = captureCurrentView();
        const syncResult = await recordCanonicalSync("recommendation-saved", {
          playerId: record.playerId,
          record,
          idempotencyKey: `recommendation-saved:${record.id}`,
        });
        if (!isCurrent()) return;
        if (!isCanonicalMedicalWriteConfirmed(syncResult)) {
          renderWorkspace(getRecommendationSyncFailureMessage(syncResult, "Status"));
          return;
        }
      }
      setStateValue(state, "MedicalPlayerModalOpen", false);
      renderWorkspace(record ? "Status saved." : "Status could not be saved.");
      return;
    }
    const clearanceForm = event.target.closest("#medicalClearanceForm");
    if (clearanceForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const saved = actions.updateMedicalPlanClearance?.(actions.getPlatformFormValues?.(clearanceForm));
      if (saved) {
        const isCurrent = captureCurrentView();
        const syncResult = await recordCanonicalSync("clearance-saved", {
          playerId: saved.playerId,
          plan: saved,
          idempotencyKey: `clearance-saved:${saved.id}:${saved.updatedAt || Date.now()}`,
        });
        if (!isCurrent()) return;
        if (!isCanonicalMedicalWriteConfirmed(syncResult)) {
          renderWorkspace(getRecommendationSyncFailureMessage(syncResult, "Clearance checklist"));
          return;
        }
      }
      renderWorkspace(saved ? "Clearance checklist saved." : "Clearance checklist could not be saved.");
      return;
    }
    const playerProfileForm = event.target.closest("#medicalPlayerProfileForm");
    if (playerProfileForm) {
      event.preventDefault();
      if (!canEdit()) return;
      const profileValues = actions.getPlatformFormValues?.(playerProfileForm);
      const saved = actions.updateMedicalPlayerProfile?.(profileValues);
      if (saved) {
        const player = actions.getMedicalDatabasePlayer?.(profileValues.playerId);
        recordSync("player-profile-saved", { playerId: profileValues.playerId, player, idempotencyKey: `player-profile-saved:${profileValues.playerId}:${player?.updatedAt || Date.now()}` });
      }
      renderWorkspace(saved ? "Player profile saved." : "Player profile could not be saved.");
    }
  };

  return { onSubmit };
}
