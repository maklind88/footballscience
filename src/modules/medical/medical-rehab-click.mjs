import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { MEDICAL_RTP_LIBRARY_PAGE_SIZE } from "./medical-rtp-library-renderer.mjs";
import { dateLabel } from "./medical-rtp-program-resources-renderer.mjs";
import { setStateValue, getMedicalState, queryWorkspace } from "./medical-binding-helpers.mjs";

export function createMedicalRehabClick({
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
}) {
  async function archivePlan(button) {
    const { medicalCloseCase, medicalDeleteInjuryPlan, casePlayer, caseVersion } = button.dataset;
    const planId = medicalCloseCase || medicalDeleteInjuryPlan;
    const plan = getMedicalPlanById(planId);
    const report = (message, ok = false) => renderWorkspace("", {
      planSavedFor: getMedicalState(state).selectedPlayerId, caseResult: { message, ok },
    });
    const stale = () => report("The saved plan changed. Check Saved plans before trying again.");
    if (!plan || plan.archivedAt || (medicalCloseCase &&
      (plan.playerId !== casePlayer || (plan.updatedAt || "") !== caseVersion))) return stale();
    const { playerId, updatedAt } = plan;
    const player = getMedicalState(state).players.find(entry => entry.id === playerId);
    if (!player || playerId !== getMedicalState(state).selectedPlayerId) return;
    const dates = [dateLabel(plan.startDate), dateLabel(plan.endDate)].filter(Boolean).join(" \u2013 ");
    const summary = [player.name, plan.injuryType || "Medical plan", plan.bodyArea].filter(Boolean).join(" \u00b7 ");
    const isCurrent = captureCurrentView();
    const confirmed = await confirmPlatformAction({
      eyebrow: "Medical Room",
      title: medicalCloseCase ? "Close case?" : "Archive availability plan?",
      message: [
        summary, dates,
        "The plan leaves active Cases and Rehab. It stays in Medical history but no longer counts toward plan totals.",
        "This does not grant return-to-play clearance. Unsaved edits to this plan will be lost.",
      ].join("\n"),
      confirmLabel: medicalCloseCase ? "Close case" : "Archive",
      cancelLabel: "Keep open",
      tone: "warning",
      win,
    });
    if (!confirmed || !isCurrent() || getMedicalState(state).selectedPlayerId !== playerId) return;
    const current = getMedicalPlanById(planId);
    if (!current || current.archivedAt || current.playerId !== playerId || current.updatedAt !== updatedAt) return stale();
    const archivedPlan = actions.removeMedicalInjuryPlan?.(planId);
    if (!archivedPlan?.archivedAt) return report("Case could not be closed. Check the saved plan and try again.");
    button.disabled = true;
    const result = await recordCanonicalSync("availability-plan-archived", {
      playerId, planId, plan: archivedPlan,
      idempotencyKey: `availability-plan-archived:${planId}:${archivedPlan.archivedAt}`,
    });
    button.disabled = false;
    if (!isCurrent() || getMedicalState(state).selectedPlayerId !== playerId) return;
    if (!isCanonicalMedicalWriteConfirmed(result)) return report(getRecommendationSyncFailureMessage(result, "Medical plan archive"));
    const form = queryWorkspace(workspaceElement, "#medicalInjuryPlanForm");
    if (form?.elements?.planId?.value === planId && form.elements.playerId.value === playerId) {
      actions.clearMedicalInjuryPlanDraft?.(playerId);
    }
    report("Case closed. The plan is archived in Medical history.", true);
  }

  const handleRehabClick = async (event) => {
    const choice = event.target.closest(".rehab-exercise-choices button");
    if (choice) {
      choice.closest(".rehab-exercise-choices").hidePopover();
      if (choice.hasAttribute("data-medical-exercise-create")) {
        await exerciseWorkflow.handleClick(event);
        return;
      }
    }
    const openExerciseOverlayButton = event.target.closest("[data-medical-rtp-exercise-open]");
    if (openExerciseOverlayButton) {
      event.preventDefault();
      openMedicalRtpExerciseOverlay(openExerciseOverlayButton.dataset?.medicalRtpExerciseOpen || "");
      return;
    }
    const clearExerciseFilters = event.target.closest("[data-medical-rtp-exercise-reset]");
    if (clearExerciseFilters) {
      event.preventDefault();
      const catalog = clearExerciseFilters.closest("[data-medical-rtp-exercise-catalog]");
      const search = catalog.querySelector("[data-medical-rtp-exercise-search]");
      search.value = "";
      catalog.querySelectorAll("[data-medical-rtp-exercise-filter]").forEach(control => {
        if (control.type === "radio") control.checked = control.value === "all";
        else control.value = "all";
      });
      filterMedicalRtpExerciseCatalog();
      search.focus();
      return;
    }
    if (event.target.closest("[data-medical-exercise-detail], [data-medical-exercise-watch], [data-medical-exercise-play], [data-medical-exercise-back], [data-medical-exercise-use], [data-medical-exercise-edit], [data-medical-exercise-cancel]")) {
      await exerciseWorkflow.handleClick(event);
      return;
    }
    const closeExerciseOverlayButton = event.target.closest("[data-medical-rtp-exercise-close]");
    if (closeExerciseOverlayButton) {
      event.preventDefault();
      closeMedicalRtpExerciseOverlay();
      return;
    }
    const exerciseOverlay = event.target.closest("[data-medical-rtp-exercise-overlay]");
    if (exerciseOverlay && event.target === exerciseOverlay) {
      event.preventDefault();
      closeMedicalRtpExerciseOverlay();
      return;
    }
    const programBackButton = event.target.closest("[data-medical-programs-back]");
    if (programBackButton) {
      event.preventDefault();
      event.stopPropagation();
      showMedicalProgramsList();
      return;
    }
    const openProgramDetailButton = event.target.closest("[data-medical-open-program-detail]");
    if (openProgramDetailButton) {
      event.preventDefault();
      event.stopPropagation();
      if (openProgramDetailButton.closest?.(".medical-modal-card, .medical-case-actions, [data-medical-operations-system] > .rx-reports, .medical-inbox-results")) {
        setStateValue(state, "MedicalPlayerModalOpen", false);
        setStateValue(state, "MedicalOperationsTab", "programs");
        renderWorkspace();
      }
      if (selectMedicalBoardPlan(openProgramDetailButton.dataset.medicalOpenProgramDetail)) {
        workspaceElement.querySelector?.("[data-medical-programs-back]")?.focus();
      }
      return;
    }
    const boardSelectionRow = event.target.closest("[data-medical-select-board-plan]");
    const boardSelectionInteractive = event.target.closest("button,a,input,textarea,select,[data-medical-edit-injury-plan],[data-medical-open-program-detail],[data-medical-create-program]");
    if (boardSelectionRow && !boardSelectionInteractive) {
      event.preventDefault();
      event.stopPropagation();
      selectMedicalBoardPlan(boardSelectionRow.dataset.medicalSelectBoardPlan);
      return;
    }
    const previewField = event.target.closest("[data-medical-preview-field]");
    if (previewField) {
      const board = previewField.closest(".medical-field-preview");
      const viewer = board.querySelector(".medical-field-viewer");
      const picture = board.querySelector(".medical-field-picture");
      // Move the read-only pitch so SVG markers keep their unique IDs.
      const pitch = picture.firstElementChild;
      if (!pitch || viewer.open) return;
      viewer.append(pitch);
      viewer.addEventListener("close", () => picture.append(pitch), { once: true });
      viewer.showModal();
      return;
    }
    const closePreview = event.target.closest("[data-medical-close-field-preview]");
    if (closePreview) {
      closePreview.closest("dialog").close();
      return;
    }
    const openBoardButton = event.target.closest("[data-medical-open-board-plan]");
    if (openBoardButton) {
      event.preventDefault();
      event.stopPropagation();
      const planId = openBoardButton.dataset.medicalOpenBoardPlan;
      selectMedicalBoardPlan(planId);
      return openMedicalBoardEditorOverlay(planId);
    }
    if (event.target.closest("[data-medical-save-board]") && session.fieldEditor) {
      event.preventDefault();
      if (!session.fieldEditor.dirty()) {
        closeMedicalBoardEditorOverlay();
        return;
      }
      const editor = session.fieldEditor;
      if (editor.saveDay) {
        const drawing = editor.read();
        if (!drawing) return;
        const saved = await editor.saveDay(drawing);
        if (editor === session.fieldEditor) {
          if (saved) closeMedicalBoardEditorOverlay();
          else editor.warn("Drawing not saved. Check your connection, size and selected day.");
        }
        return;
      }
      saveMedicalBoardForPlan(session.fieldEditor.planId, () => ({}),
        "RTP Player Board drawing saved.", { openEditor: false });
      return;
    }
    const closeBoardButton = event.target.closest("[data-medical-close-board-editor]");
    if (closeBoardButton) {
      event.preventDefault();
      if (await allowBoardClose()) closeMedicalBoardEditorOverlay();
      return;
    }
    const boardOverlay = event.target.closest("[data-medical-board-editor-overlay]");
    if (boardOverlay && event.target === boardOverlay) {
      event.preventDefault();
      if (await allowBoardClose()) closeMedicalBoardEditorOverlay();
      return;
    }
    const boardToolButton = event.target.closest("[data-medical-board-tool]");
    if (boardToolButton) {
      event.preventDefault();
      const overlay = boardToolButton.closest("[data-medical-board-editor-overlay]");
      overlay?.querySelectorAll?.("[data-medical-board-tool]").forEach((button) => {
        button.classList.toggle("is-active", button === boardToolButton);
      });
      return;
    }
    const boardCanvas = event.target.closest("[data-medical-board-canvas]");
    if (boardCanvas && canEdit() && !event.target.closest("[data-medical-board-player-home]")) {
      event.preventDefault();
      const point = getMedicalBoardPointFromEvent(event, boardCanvas);
      const planId = boardCanvas.dataset.medicalBoardCanvas;
      const overlay = boardCanvas.closest("[data-medical-board-editor-overlay]");
      const tool = getMedicalBoardTool(overlay);
      if (!point || !planId) return;
      saveMedicalBoardForPlan(planId, (board) => ({
        board: {
          ...board,
          // The fallback canvas is portrait, but old boards still store landscape coordinates.
          elements: [...board.elements, createMedicalBoardElement(tool, board.pitchMode === "full"
            ? point : { x: 100 - point.y, y: point.x })],
        },
    }), "RTP Player Board drawing saved.");
      return;
    }
    const removeBoardExerciseButton = event.target.closest("[data-medical-remove-board-exercise]");
    if (removeBoardExerciseButton && canEdit()) {
      event.preventDefault();
      const [planId, exerciseId] = String(removeBoardExerciseButton.dataset.medicalRemoveBoardExercise || "").split(":");
      if (!planId || !exerciseId) return;
      saveMedicalBoardForPlan(planId, (board, plan) => {
        const removedExercise = board.exercises.find((exercise) => exercise.id === exerciseId);
        const removedTitle = String(removedExercise?.title || "").trim();
        const nextExercises = board.exercises.filter((exercise) => exercise.id !== exerciseId);
        const nextProgramExercises = Array.isArray(plan.rtpProgramExercises)
          ? plan.rtpProgramExercises.filter((item) => !removedTitle || !String(item || "").startsWith(removedTitle))
          : [];
        return {
          board: { ...board, exercises: nextExercises },
          values: { rtpProgramExercises: nextProgramExercises },
        };
      }, "RTP Player Board exercise removed.");
      return;
    }
    const closeRtpGuideDraftButton = event.target.closest("[data-medical-close-rtp-guide-draft]");
    if (closeRtpGuideDraftButton) {
      event.preventDefault();
      closeMedicalRtpGuideDraftModal();
      return;
    }
    const openRtpGuideDraftButton = event.target.closest("[data-medical-open-rtp-guide-draft]");
    if (openRtpGuideDraftButton) {
      event.preventDefault();
      openMedicalRtpGuideDraftModal();
      return;
    }
    const copyRtpGuideTemplateButton = event.target.closest("[data-medical-copy-rtp-guide-template]");
    if (copyRtpGuideTemplateButton) {
      event.preventDefault();
      copyMedicalRtpGuideTemplate();
      return;
    }
    const loadMoreRtpGuidesButton = event.target.closest("[data-medical-rtp-library-more]");
    if (loadMoreRtpGuidesButton) {
      event.preventDefault();
      const library = loadMoreRtpGuidesButton.closest("[data-medical-rtp-library]");
      const currentLimit = Number(library?.dataset?.medicalRtpLibraryLimit) || MEDICAL_RTP_LIBRARY_PAGE_SIZE;
      if (library) {
        library.dataset.medicalRtpLibraryLimit = String(currentLimit + MEDICAL_RTP_LIBRARY_PAGE_SIZE);
      }
      filterMedicalRtpLibrary();
      return;
    }
    const closeRtpProfileButton = event.target.closest("[data-medical-close-rtp-profile]");
    if (closeRtpProfileButton) {
      event.preventDefault();
      closeMedicalRtpProfileModal();
      return;
    }
    const openRtpProfileButton = event.target.closest("[data-medical-open-rtp-profile]");
    if (openRtpProfileButton) {
      event.preventDefault();
      session.lastRtpProfileTrigger = openRtpProfileButton;
      const profileId = openRtpProfileButton.dataset.medicalOpenRtpProfile;
      if (typeof actions.loadMedicalRtpLibraryProfile === "function") {
        await actions.loadMedicalRtpLibraryProfile(profileId);
      }
      openMedicalRtpProfileModal(profileId);
      return;
    }
    const rtpGuideGroupButton = event.target.closest("[data-medical-rtp-guide-group]");
    if (rtpGuideGroupButton) {
      event.preventDefault();
      switchMedicalRtpGuideGroup(rtpGuideGroupButton);
      return;
    }
    if (event.target.closest("[data-medical-rtp-library-reset]")) {
      event.preventDefault();
      const library = queryWorkspace(workspaceElement, "[data-medical-rtp-library]");
      const search = library?.querySelector("[data-medical-rtp-library-search]");
      if (search) search.value = "";
      library?.querySelectorAll("[data-medical-rtp-library-filter]").forEach(control => { control.value = "all"; });
      filterMedicalRtpLibrary({ resetLimit: true });
      search?.focus();
      return;
    }
    const startFromRtpGuideButton = event.target.closest("[data-medical-start-from-rtp-guide]");
    if (startFromRtpGuideButton) {
      event.preventDefault();
      const guideName = String(startFromRtpGuideButton.dataset.medicalStartFromRtpGuideName || "RTP guide");
      closeMedicalRtpProfileModal({ restoreFocus: false });
      setStateValue(state, "MedicalOperationsTab", actions.normalizeMedicalOperationsTab?.("cases") || "cases");
      renderWorkspace(`Choose an active case and apply ${guideName} in the Medical Plan.`);
      return;
    }
    const rtpProfileJumpButton = event.target.closest("[data-medical-rtp-profile-jump]");
    if (rtpProfileJumpButton) {
      event.preventDefault();
      jumpToMedicalRtpProfileSection(rtpProfileJumpButton);
      return;
    }
    const loadRtpGuideButton = event.target.closest("[data-medical-plan-load-rtp-guide]");
    if (loadRtpGuideButton && canEdit()) {
      event.preventDefault();
      const form = loadRtpGuideButton.closest("#medicalInjuryPlanForm");
      const profileSelect = form?.querySelector?.("[data-medical-plan-rtp-guide]");
      const currentDraft = actions.getMedicalInjuryPlanFormDraft?.(form) || {};
      const playerId = currentDraft.playerId || getMedicalState(state).selectedPlayerId;
      const guideDraft = currentDraft.planId
        ? actions.getMedicalRtpLibraryStarterDraftForPlan?.(profileSelect?.value, currentDraft.planId)
        : actions.getMedicalRtpLibraryStarterDraft?.(profileSelect?.value, playerId);
      if (!guideDraft?.playerId) {
        renderWorkspace("RTP guide could not be loaded. Select a player and guide first.");
        return;
      }
      const mergedDraft = {
        ...guideDraft,
        planId: currentDraft.planId || guideDraft.planId,
        startDate: currentDraft.startDate || guideDraft.startDate,
        reviewDate: currentDraft.reviewDate || guideDraft.reviewDate,
        comment: currentDraft.comment || guideDraft.comment,
        coachNote: currentDraft.coachNote || guideDraft.coachNote,
        shareWithCoach: Boolean(currentDraft.shareWithCoach),
      };
      actions.setMedicalInjuryPlanDraft?.(guideDraft.playerId, mergedDraft);
      setStateValue(state, "MedicalSelectedPlayerId", guideDraft.playerId);
      setStateValue(state, "MedicalPlayerModalOpen", true);
      setStateValue(state, "MedicalPlayerModalTab", "plan");
      renderWorkspace(`${guideDraft.rtpLibraryProfileName || guideDraft.injuryType} guide loaded into Medical Plan draft. Review before saving.`);
      return;
    }
    const applyRtpStarterButton = event.target.closest("[data-medical-apply-rtp-starter]");
    if (applyRtpStarterButton && canEdit()) {
      event.preventDefault();
      event.stopPropagation();
      const playerId = applyRtpStarterButton.dataset.medicalPlayerId || getMedicalState(state).selectedPlayerId;
      const draft = actions.getMedicalRtpLibraryStarterDraft?.(applyRtpStarterButton.dataset.medicalRtpProfileId, playerId);
      if (!draft?.playerId) {
        renderWorkspace("RTP Library starter could not be applied. Select a player first.");
        return;
      }
      actions.setMedicalInjuryPlanDraft?.(draft.playerId, draft);
      setStateValue(state, "MedicalSelectedPlayerId", draft.playerId);
      setStateValue(state, "MedicalPlayerModalOpen", true);
      setStateValue(state, "MedicalPlayerModalTab", "plan");
      renderWorkspace(`${draft.injuryType} starter ready in Medical Plan.`);
      return;
    }
    const selectPlayerCard = event.target.closest("[data-medical-select-player]");
    if (selectPlayerCard) {
      actions.openMedicalPlayerModal?.(selectPlayerCard.dataset.medicalSelectPlayer);
      return;
    }
    const createProgramButton = event.target.closest("[data-medical-create-program]");
    if (createProgramButton && canEdit()) {
      const playerId = createProgramButton.dataset.medicalCreateProgram;
      setStateValue(state, "MedicalSelectedPlayerId", playerId);
      setStateValue(state, "MedicalPlayerModalOpen", true);
      setStateValue(state, "MedicalPlayerModalTab", "plan");
      renderWorkspace("Medical Plan ready.");
      return;
    }
    const shiftDateButton = event.target.closest("[data-medical-shift-date]");
    if (shiftDateButton) {
      actions.shiftMedicalSelectedDate?.(Number(shiftDateButton.dataset.medicalShiftDate) || 0);
      return;
    }
    const todayButton = event.target.closest("[data-medical-today]");
    if (todayButton) {
      actions.setMedicalSelectedDate?.(actions.formatScheduleDateValue?.(new Date()));
      return;
    }
    const setDateButton = event.target.closest("[data-medical-set-date]");
    if (setDateButton) {
      actions.setMedicalSelectedDate?.(setDateButton.dataset.medicalSetDate);
      return;
    }
    const deleteRecordButton = event.target.closest("[data-medical-delete-record]");
    if (deleteRecordButton && canEdit()) {
      const confirmed = await confirmPlatformAction({
        eyebrow: "Medical Room",
        title: "Archive log entry?",
        message: "Archive this medical log entry? It will remain in protected clinical history.",
        confirmLabel: "Archive",
        tone: "warning",
        win,
      });
      if (confirmed) {
        const recordId = deleteRecordButton.dataset.medicalDeleteRecord;
        const medicalState = getMedicalState(state);
        const record = medicalState.records.find((entry) => entry.id === recordId) ?? null;
        const archivedRecord = actions.removeMedicalRecord?.(recordId);
        recordSync("record-archived", {
          playerId: record?.playerId || "",
          recordId,
          record: archivedRecord || record,
          idempotencyKey: `record-archived:${recordId}:${archivedRecord?.archivedAt || Date.now()}`,
        });
        renderWorkspace("Log entry archived in protected clinical history.");
      }
      return;
    }
    const archive = event.target.closest("[data-medical-close-case], [data-medical-delete-injury-plan]");
    if (archive && canEdit()) return archivePlan(archive);
    const editInjuryPlanButton = event.target.closest("[data-medical-edit-injury-plan]");
    if (editInjuryPlanButton && canEdit()) {
      if (session.fieldEditor && !await allowBoardClose()) return;
      const shortcut = event.target.closest("[data-injury-player]");
      const planId = shortcut?.querySelector("select")?.value ?? editInjuryPlanButton.dataset.medicalEditInjuryPlan;
      const medicalState = getMedicalState(state);
      const plan = medicalState.injuryPlans.find((entry) => entry.id === planId && !actions.isMedicalItemArchived?.(entry));
      if (shortcut && shortcut.dataset.injuryPlayer !== plan?.playerId) return;
      if (plan) {
        event.preventDefault();
        event.stopPropagation();
        closeMedicalBoardEditorOverlay();
        actions.setMedicalInjuryPlanDraftFromPlan?.(plan);
        setStateValue(state, "MedicalSelectedPlayerId", plan.playerId);
        setStateValue(state, "MedicalPlayerModalOpen", true);
        setStateValue(state, "MedicalPlayerModalTab", "plan");
        const rtpFocusKey = editInjuryPlanButton.dataset.medicalRtpFocus || "";
        renderWorkspace("", rtpFocusKey ? {
          focusMedicalRtpPlan: true,
          rtpFocusPlanId: plan.id,
          rtpFocusKey,
          rtpFocusGroupKey: editInjuryPlanButton.dataset.medicalRtpFocusGroup || "",
          rtpFocusIndex: editInjuryPlanButton.dataset.medicalRtpFocusIndex || "",
        } : {});
      }
      return;
    }
    const cancelInjuryPlanEditButton = event.target.closest("[data-medical-cancel-injury-plan-edit]");
    if (cancelInjuryPlanEditButton && canEdit()) {
      const form = cancelInjuryPlanEditButton.closest("#medicalInjuryPlanForm");
      const playerId = form?.querySelector("[name='playerId']")?.value || getMedicalState(state).selectedPlayerId;
      actions.clearMedicalInjuryPlanDraft?.(playerId);
      renderWorkspace("Plan edit cancelled.");
      return;
    }
    const removePlayerButton = event.target.closest("[data-medical-remove-player]");
    if (removePlayerButton && canEdit()) {
      const medicalState = getMedicalState(state);
      const player = medicalState.players.find((candidate) => candidate.id === removePlayerButton.dataset.medicalRemovePlayer);
      const confirmed = player
        ? await confirmPlatformAction({
            eyebrow: "Medical Room",
            title: "Archive player?",
            message: `Archive ${player.name} from Medical Room? Medical history will remain protected.`,
            confirmLabel: "Archive",
            tone: "warning",
            win,
          })
        : false;
      if (player && confirmed) {
        const archivedPlayer = actions.removeMedicalPlayer?.(player.id);
        recordSync("player-archived", {
          playerId: player.id,
          player: archivedPlayer || player,
          idempotencyKey: `player-archived:${player.id}:${archivedPlayer?.archivedAt || Date.now()}`,
        });
        setStateValue(state, "MedicalPlayerModalOpen", false);
        renderWorkspace("Player archived with protected medical history.");
      }
    }
  };

  return { handleRehabClick };
}
