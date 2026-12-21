import { createPeriodizationSessionBridge } from "./periodization-session-bridge.mjs";
import { createPeriodizationWorkspaceController } from "./periodization-controller.mjs";
import { createPeriodizationWorkspaceShell } from "./periodization-workspace-shell.mjs";
import { createScopedTextDraftStore } from "../../core/scoped-text-draft-store.mjs";
import { formatSessionPlannerMatchDayLabel } from "../session-planner/session-planner-matchday-label.mjs";

export const periodizationTextDraftStorageKey = "football-periodization-text-drafts-v1";

function noop() {}

export function createPeriodizationRuntimeBindings(options = {}) {
  const ui = options.ui || {};
  const renderer = options.renderer || {};
  const canEdit = typeof options.canEdit === "function" ? options.canEdit : () => false;
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : (value) => String(value ?? "");
  const getSessionPlannerState =
    typeof options.getSessionPlannerState === "function" ? options.getSessionPlannerState : () => null;
  const textDraftStore = createScopedTextDraftStore({
    storage: options.win?.sessionStorage,
    storageKey: periodizationTextDraftStorageKey,
    getScope: options.getDraftScope,
    setTimeout: options.win?.setTimeout?.bind(options.win),
    clearTimeout: options.win?.clearTimeout?.bind(options.win),
  });

  function refreshSessionPlannerMatchDayChip() {
    const sessionPlannerState = getSessionPlannerState();
    if (!ui.sessionPlannerWorkspace || !sessionPlannerState) {
      return;
    }
    const summary = ui.sessionPlannerWorkspace.querySelector(".session-blocks-card .session-card-head .session-planner-summary-chips");
    if (!summary) {
      return;
    }
    const existingChip = summary.querySelector(".session-matchday-chip");
    const matchDay = options.getPeriodizationDay?.(sessionPlannerState.selectedDate)?.matchDay;
    const matchDayLabel = formatSessionPlannerMatchDayLabel(options.getPeriodizationMatchDayLabel?.(matchDay));
    if (!matchDayLabel) {
      existingChip?.remove();
      return;
    }
    if (existingChip) {
      existingChip.textContent = matchDayLabel;
      return;
    }
    summary.insertAdjacentHTML(
      "afterbegin",
      `<strong class="session-matchday-chip">${escapeHtml(matchDayLabel)}</strong>`
    );
  }

  const sessionPlannerPeriodizationBridge = createPeriodizationSessionBridge({
    ui,
    renderer,
    parseDateValue: options.parseDateValue,
    ensurePeriodizationState: options.ensurePeriodizationState,
    isDateValueInYear: options.isDateValueInYear,
    canEdit,
    writeDay: options.writeDay,
    writePeriodizationState: options.writePeriodizationState,
    renderSessionPlanner: options.renderSessionPlanner,
    getCustomFieldValue: options.getCustomFieldValue,
    getMultiFieldValue: options.getMultiFieldValue,
    isMultiField: options.isMultiField,
    getMultiSelectOpenField: options.getMultiSelectOpenField,
    setMultiSelectOpenField: options.setMultiSelectOpenField,
    setPeriodizationSelection: options.setPeriodizationSelection,
    refreshMatchDayChip: refreshSessionPlannerMatchDayChip,
    textDraftStore,
  });

  const periodizationWorkspaceShell = createPeriodizationWorkspaceShell({
    ui,
    renderer,
    getState: options.getPeriodizationState,
    canEdit,
    beforeRender: options.beforeRender,
    getScope: () => JSON.stringify([options.getDraftScope?.(), options.history?.getScope?.()]),
    getDay: options.getPeriodizationDay,
    afterRender: () => periodizationWorkspaceController.refreshFeedback(),
    resumeDelivery: (section, root) => periodizationWorkspaceController.resumeDelivery(section, root),
    getOverlayState: options.getOverlayState,
    setOverlayMode: options.setOverlayMode,
  });
  const {
    renderWorkspace: renderPeriodizationWorkspace,
    refreshBoardMultiFields: refreshPeriodizationBoardMultiFields,
    refreshDependentFields: refreshPeriodizationBoardDependentFields,
  } = periodizationWorkspaceShell;

  const periodizationWorkspaceController = createPeriodizationWorkspaceController({
    history: options.history,
    review: { ...options.review, getPrincipleOptions: renderer.getPrincipleOptions },
    ui,
    getState: options.getPeriodizationState,
    canEdit,
    render: renderPeriodizationWorkspace,
    jumpToToday: options.jumpToToday || noop,
    shiftMonth: options.shiftMonth || noop,
    setMonth: options.setMonth || noop,
    selectDate: options.selectDate || noop,
    writeDay: options.writeDay || noop,
    getCustomFieldValue: options.getCustomFieldValue,
    getMultiFieldValue: options.getMultiFieldValue,
    isMultiField: options.isMultiField,
    getMultiSelectOpenField: options.getMultiSelectOpenField,
    setMultiSelectOpenField: options.setMultiSelectOpenField,
    setOverlayState: options.setOverlayState,
    refreshMultiFields: refreshPeriodizationBoardMultiFields,
    refreshDependentFields: refreshPeriodizationBoardDependentFields,
    refreshEditPreview: renderer.refreshEditPreview,
    refreshEditSummary: renderer.refreshEditSummary,
    textDraftStore,
    win: options.win,
    getDraftScope: options.getDraftScope,
    getDay: options.getPeriodizationDay,
    getOverlayState: options.getOverlayState,
  });

  return Object.freeze({
    periodizationWorkspaceController,
    refreshPeriodizationBoardDependentFields,
    refreshPeriodizationBoardMultiFields,
    refreshSessionPlannerMatchDayChip,
    renderPeriodizationWorkspace,
    renderSessionPlannerPeriodizationOverlay: () => sessionPlannerPeriodizationBridge.renderOverlay(),
    renderSessionPlannerPeriodizationSummary: (dateValue) => sessionPlannerPeriodizationBridge.renderSummary(dateValue),
    sessionPlannerPeriodizationBridge,
  });
}
