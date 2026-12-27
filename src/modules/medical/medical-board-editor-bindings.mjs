import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { medicalBoardFits, dailyBoards } from "./medical-field-state.mjs";
import { getSelectedMedicalProgramId, selectMedicalProgram } from "./medical-program-selection.mjs";
import { createMedicalExerciseWorkflow } from "./medical-rtp-exercise-workflow.mjs";
import {
  queryWorkspace, queryWorkspaceAll, escapeHtml,
} from "./medical-binding-helpers.mjs";

export function createMedicalBoardEditorBindings({
  actions, win, workspaceElement, session, renderWorkspace, canEdit,
  isCanonicalMedicalWriteConfirmed, recordCanonicalSync, getRecommendationSyncFailureMessage,
  getMedicalPlanById, closeMedicalRtpProfileModal, closeMedicalRtpGuideDraftModal,
  closeMedicalRtpExerciseOverlay, openMedicalRtpExerciseOverlay,
}) {
  const closeMedicalBoardEditorOverlay = () => {
    session.editorRequest += 1;
    session.fieldEditor?.destroy();
    session.fieldEditor = null;
    queryWorkspaceAll(workspaceElement, "[data-medical-board-editor-overlay]").forEach((overlay) => {
      overlay.hidden = true;
      overlay.setAttribute?.("aria-hidden", "true");
    });
    win.document?.body?.classList?.remove?.("medical-board-editor-open");
  };

  const allowBoardClose = async () => {
    const editor = session.fieldEditor;
    if (!editor?.dirty()) return true;
    return await confirmPlatformAction({
      win, title: "Discard board changes?", message: "Your saved board will stay unchanged.",
      confirmLabel: "Discard changes", cancelLabel: "Keep editing",
    }) && session.fieldEditor === editor;
  };

  const openMedicalBoardEditorOverlay = async (planId) => {
    const normalizedPlanId = String(planId || "").trim();
    const overlay =
      queryWorkspaceAll(workspaceElement, "[data-medical-board-editor-overlay]").find(
        (candidate) => candidate.dataset?.medicalBoardEditorOverlay === normalizedPlanId
      ) ?? null;
    if (!overlay) return false;
    const request = ++session.editorRequest;
    const generation = session.viewGeneration;
    const platformSession = win.platformSession;
    const scope = win.footballScienceCentralState?.getReadScope?.();
    const getSelectedPlanId = () => getSelectedMedicalProgramId(workspaceElement);
    if (getSelectedPlanId() !== normalizedPlanId) return false;
    const isCurrent = () => request === session.editorRequest && generation === session.viewGeneration &&
      platformSession === win.platformSession && scope === win.footballScienceCentralState?.getReadScope?.() &&
      getSelectedPlanId() === normalizedPlanId &&
      overlay.isConnected !== false && !workspaceElement.closest?.("[hidden], .workspace-view:not(.is-active)");
    let editor;
    try {
      editor = await import("./medical-field-editor.mjs");
    } catch {
      if (isCurrent()) renderWorkspace("Could not load the board editor. Reload the page and try again.");
      return false;
    }
    if (!isCurrent()) return false;
    closeMedicalRtpExerciseOverlay();
    closeMedicalRtpGuideDraftModal();
    closeMedicalRtpProfileModal();
    closeMedicalBoardEditorOverlay();
    overlay.hidden = false;
    overlay.removeAttribute?.("aria-hidden");
    const day = dailyBoards.get(overlay);
    const toggle = overlay.querySelector("[data-medical-toggle-board-exercises]");
    toggle.hidden = Boolean(day);
    session.fieldEditor = editor.mountMedicalFieldEditor({
      overlay, plan: day?.plan ?? getMedicalPlanById(normalizedPlanId),
      getPlan: day ? () => day.plan : getMedicalPlanById,
      getSelectedPlanId,
      win, escapeHtml, canEdit, close: closeMedicalBoardEditorOverlay,
    });
    if (day && session.fieldEditor) {
      session.fieldEditor.saveDay = day.save;
      session.fieldEditor.warn(day.label);
    }
    win.document?.body?.classList?.add?.("medical-board-editor-open");
    overlay.querySelector?.("[role='dialog']")?.focus?.();
    return true;
  };

  const showMedicalProgramsList = () => {
    selectMedicalProgram(workspaceElement, null);
    const layout = queryWorkspace(workspaceElement, "[data-medical-programs-layout]");
    layout?.setAttribute?.("data-medical-program-view", "list");
    layout?.classList?.remove?.("medical-programs-layout-detail");
    layout?.classList?.add?.("medical-programs-layout-list");
    const listPanel = queryWorkspace(workspaceElement, "[data-medical-program-list-panel]");
    if (listPanel) {
      listPanel.hidden = false;
    }
    const boardCard = queryWorkspace(workspaceElement, "[data-medical-board-card]");
    if (boardCard) {
      boardCard.hidden = true;
    }
    queryWorkspaceAll(workspaceElement, "[data-medical-select-board-plan]").forEach((row) => {
      row.classList?.remove?.("is-board-selected");
      row.setAttribute?.("aria-selected", "false");
    });
  };

  const openMedicalProgramDetail = () => {
    const layout = queryWorkspace(workspaceElement, "[data-medical-programs-layout]");
    layout?.setAttribute?.("data-medical-program-view", "detail");
    layout?.classList?.remove?.("medical-programs-layout-list");
    layout?.classList?.add?.("medical-programs-layout-detail");
    const listPanel = queryWorkspace(workspaceElement, "[data-medical-program-list-panel]");
    if (listPanel) {
      listPanel.hidden = true;
    }
    const boardCard = queryWorkspace(workspaceElement, "[data-medical-board-card]");
    if (boardCard) {
      boardCard.hidden = false;
    }
  };

  const selectMedicalBoardPlan = (planId, options = {}) => {
    const normalizedPlanId = String(planId || "").trim();
    if (!normalizedPlanId) return false;
    const views = queryWorkspaceAll(workspaceElement, "[data-medical-board-plan-view]");
    const hasView = views.some((view) => view.dataset?.medicalBoardPlanView === normalizedPlanId);
    if (!hasView || !selectMedicalProgram(workspaceElement, getMedicalPlanById(normalizedPlanId))) return false;
    views.forEach((view) => {
      view.hidden = view.dataset?.medicalBoardPlanView !== normalizedPlanId;
    });
    queryWorkspaceAll(workspaceElement, "[data-medical-board-name-option]").forEach((node) => {
      node.hidden = node.dataset?.medicalBoardNameOption !== normalizedPlanId;
    });
    queryWorkspaceAll(workspaceElement, "[data-medical-board-meta-option]").forEach((node) => {
      node.hidden = node.dataset?.medicalBoardMetaOption !== normalizedPlanId;
    });
    queryWorkspaceAll(workspaceElement, "[data-medical-board-edit-button]").forEach((button) => {
      button.hidden = button.dataset?.medicalBoardEditButton !== normalizedPlanId;
    });
    queryWorkspaceAll(workspaceElement, "[data-medical-rehab-program-panel]").forEach((panel) => {
      panel.hidden = panel.dataset?.medicalRehabProgramPanel !== normalizedPlanId;
    });
    queryWorkspaceAll(workspaceElement, "[data-medical-board-footer-option]").forEach((node) => {
      node.hidden = node.dataset?.medicalBoardFooterOption !== normalizedPlanId;
    });
    queryWorkspaceAll(workspaceElement, "[data-medical-select-board-plan]").forEach((row) => {
      const isSelected = row.dataset?.medicalSelectBoardPlan === normalizedPlanId;
      row.classList?.toggle?.("is-board-selected", isSelected);
      row.setAttribute?.("aria-selected", isSelected ? "true" : "false");
    });
    if (options.openDetail !== false) {
      openMedicalProgramDetail();
    }
    return true;
  };

  const getMedicalBoardFromPlan = (plan = {}) => {
    const source = plan.medicalBoard && typeof plan.medicalBoard === "object" ? plan.medicalBoard : {};
    return {
      ...(source.fieldDrawing?.version === 1 ? { fieldDrawing: structuredClone(source.fieldDrawing) } : {}),
      pitchMode: source.pitchMode || "full-wide",
      elements: Array.isArray(source.elements) ? source.elements.map((item) => ({ ...item })) : [],
      exercises: Array.isArray(source.exercises) ? source.exercises.map((item) => ({ ...item })) : [],
      updatedAt: source.updatedAt || "",
    };
  };

  const saveMedicalBoardForPlan = (planId, updater, message = "RTP Player Board updated.", { openEditor = true, sourceForm = null } = {}) => {
    const plan = getMedicalPlanById(planId);
    if (!plan || typeof updater !== "function") {
      return false;
    }
    const board = getMedicalBoardFromPlan(plan);
    if (session.fieldEditor?.planId === plan.id) {
      const drawing = session.fieldEditor.read();
      if (!drawing) return false;
      if (session.fieldEditor.dirty()) board.fieldDrawing = drawing;
    }
    const result = updater(board, plan) || {};
    const nextBoard = {
      ...board,
      ...(result.medicalBoard || result.board || {}),
      updatedAt: new Date().toISOString(),
    };
    if (nextBoard.fieldDrawing && !medicalBoardFits({ ...plan, ...result.values }, nextBoard)) {
      const warning = "Board too large to save. Reduce the image or remove a frame.";
      if (session.fieldEditor) session.fieldEditor.warn(warning);
      else renderWorkspace(warning);
      return false;
    }
    const saved = actions.updateMedicalInjuryPlan?.({
      planId: plan.id,
      medicalBoard: nextBoard,
      ...(result.values || {}),
    });
    if (saved) {
      if (session.fieldEditor?.planId === plan.id) closeMedicalBoardEditorOverlay();
      sourceForm?.reset?.();
      if (sourceForm?.dataset) delete sourceForm.dataset.medicalExerciseEditId;
      recordCanonicalSync("medical-board-updated", {
        playerId: saved.playerId,
        planId: saved.id,
        plan: saved,
        idempotencyKey: `medical-board-updated:${saved.id}:${saved.updatedAt || Date.now()}`,
      }).then((syncResult) => {
        if (!isCanonicalMedicalWriteConfirmed(syncResult)) {
          renderWorkspace(getRecommendationSyncFailureMessage(syncResult, "RTP Player Board"));
        }
      });
      renderWorkspace(message);
      if (openEditor) openMedicalBoardEditorOverlay(saved.id);
      return true;
    }
    session.fieldEditor?.warn("Could not save. Keep the board open and try again.");
    return false;
  };

  const exerciseWorkflow = createMedicalExerciseWorkflow({
    workspace: workspaceElement, canEdit, getPlan: getMedicalPlanById,
    selectPlan: selectMedicalBoardPlan, closeBank: closeMedicalRtpExerciseOverlay, openBank: openMedicalRtpExerciseOverlay,
    confirmReplace: () => confirmPlatformAction({
      title: "Replace exercise draft?", message: "The exercise form contains unsaved changes. Replace that draft?",
      confirmLabel: "Replace draft", cancelLabel: "Keep draft",
    }),
  });

  const getMedicalBoardTool = (overlay) =>
    String(overlay?.querySelector?.("[data-medical-board-tool].is-active")?.dataset?.medicalBoardTool || "arrow").trim() || "arrow";

  const getMedicalBoardPointFromEvent = (event, canvas) => {
    const rect = canvas?.getBoundingClientRect?.();
    if (!rect?.width || !rect?.height) {
      return null;
    }
    const clamp = (value) => Math.max(4, Math.min(96, Number(value) || 50));
    return {
      x: Math.round(clamp(((event.clientX - rect.left) / rect.width) * 100) * 10) / 10,
      y: Math.round(clamp(((event.clientY - rect.top) / rect.height) * 100) * 10) / 10,
    };
  };

  const createMedicalBoardElement = (tool, point) => {
    const id = `medical-board-${tool}-${Date.now()}`;
    const base = { id, type: tool, x: point.x, y: point.y, createdAt: new Date().toISOString() };
    if (tool === "zone") {
      return { ...base, x2: Math.min(96, point.x + 18), y2: Math.min(96, point.y + 14), color: "#f59e0b", label: "Work zone" };
    }
    if (tool === "run") {
      return { ...base, x2: Math.min(96, point.x + 18), y2: Math.max(4, point.y - 8), color: "#2563eb", label: "Run" };
    }
    if (tool === "cone") {
      return { ...base, color: "#f97316", label: "Cone" };
    }
    if (tool === "text") {
      return { ...base, color: "#0f172a", label: "Note" };
    }
    return { ...base, type: "arrow", x2: Math.min(96, point.x + 18), y2: point.y, color: "#0f766e", label: "Arrow" };
  };

  return {
    closeMedicalBoardEditorOverlay, allowBoardClose, openMedicalBoardEditorOverlay,
    showMedicalProgramsList, selectMedicalBoardPlan, saveMedicalBoardForPlan, exerciseWorkflow,
    getMedicalBoardTool, getMedicalBoardPointFromEvent, createMedicalBoardElement,
  };
}
