import { bindReloadView } from "../../core/workspace-reload-position.mjs";
import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { captureMedicalExerciseForms, restoreMedicalExerciseForms } from "./medical-exercise-form-drafts.mjs";
import { mountMedicalProgramPicker, mountProgramFilters } from "./medical-rtp-program-resources-renderer.mjs";
import { mountPlanNavigation } from "./medical-plan-navigation.mjs";
import { mountPlayerHistory } from "./medical-player-history.mjs";
import { getSelectedMedicalProgramId, selectMedicalProgram } from "./medical-program-selection.mjs";

export function createMedicalWorkspaceRuntimeRenderer(deps = {}) {
  const getWorkspace = typeof deps.getWorkspace === "function" ? deps.getWorkspace : () => null;
  const ensureState = typeof deps.ensureState === "function" ? deps.ensureState : () => {};
  const escapeHtml = typeof deps.escapeHtml === "function" ? deps.escapeHtml : (value) => String(value ?? "");
  const getHeroTeamName = typeof deps.getHeroTeamName === "function" ? deps.getHeroTeamName : () => "";
  const getHeroTeamLogoUrl =
    typeof deps.getHeroTeamLogoUrl === "function" ? deps.getHeroTeamLogoUrl : () => "";
  const canViewPrivateDetails =
    typeof deps.canViewPrivateDetails === "function" ? deps.canViewPrivateDetails : () => false;
  const normalizeOperationsTab =
    typeof deps.normalizeOperationsTab === "function" ? deps.normalizeOperationsTab : (value) => value || "availability";
  const getOperationsTab = typeof deps.getOperationsTab === "function" ? deps.getOperationsTab : () => "availability";
  const setOperationsTab = typeof deps.setOperationsTab === "function" ? deps.setOperationsTab : () => {};
  const renderOperationsTopMenu =
    typeof deps.renderOperationsTopMenu === "function" ? deps.renderOperationsTopMenu : () => "";
  const renderOperationsSystem =
    typeof deps.renderOperationsSystem === "function" ? deps.renderOperationsSystem : () => "";
  const rosterRenderer = deps.rosterRenderer ?? { renderAvailabilityWorkspace: () => "" };
  const playerModalRenderer = deps.playerModalRenderer ?? { renderPlayerModal: () => "" };
  const withEnsuredState =
    typeof deps.withEnsuredState === "function"
      ? deps.withEnsuredState
      : (callback) => {
          ensureState();
          return callback();
        };

  let recommendationFeedback = null;
  let renderedScope;
  let renderedView;
  let availabilityReportDate = "";
  function renderMedicalTeamWorkspace(message, options = {}) {
    const workspace = getWorkspace();
    if (!workspace) {
      return;
    }
    return withEnsuredState(() => {
      // Background central refreshes must not erase an accepted save receipt.
      // Only opt-in recommendation feedback survives, with its original guard
      // rechecked after state refresh. Explicit messages/clears replace it.
      if (message !== undefined) {
        recommendationFeedback = typeof options.recommendationFeedbackIsCurrent === "function"
          ? { message, isCurrent: options.recommendationFeedbackIsCurrent }
          : null;
        if (recommendationFeedback) message = undefined;
      }
      if (recommendationFeedback && !recommendationFeedback.isCurrent()) recommendationFeedback = null;
      message = message ?? recommendationFeedback?.message ?? "";
      const teamName = getHeroTeamName();
      const teamLogoUrl = getHeroTeamLogoUrl();
      const previous = bindReloadView(workspace.ownerDocument?.defaultView, "medical-team", () => ({
        tab: canViewPrivateDetails() ? getOperationsTab() : "availability",
      }));
      const operationsTab = normalizeOperationsTab(previous?.tab && canViewPrivateDetails()
        ? previous.tab : getOperationsTab());
      setOperationsTab(operationsTab);
      const showAvailabilityWorkspace = !canViewPrivateDetails() || operationsTab === "availability";
      const showRecoveryWorkspace = canViewPrivateDetails() && operationsTab === "recovery";
      const win = workspace.ownerDocument?.defaultView;
      const bridge = win?.footballScienceCentralState;
      const readScope = bridge?.getReadScope?.() || "";
      const user = deps.getCurrentUser?.();
      const showRosterCheckins = showAvailabilityWorkspace && (deps.canMountWellnessReports?.() === true ||
        (canViewPrivateDetails() && user?.role === "admin"));
      const scope = JSON.stringify([readScope, user?.id, user?.role, user?.status, deps.getWorkspaceTeamId?.(),
        canViewPrivateDetails(), deps.canEditMedicalTeam?.()]);
      const sameScope = renderedScope === scope && (Boolean(readScope) || typeof bridge?.getReadScope !== "function");
      if (!sameScope || !canViewPrivateDetails()) selectMedicalProgram(workspace, null);
      // The squad summary date belongs to History, not the saved Availability date.
      if (!sameScope || showAvailabilityWorkspace || !["history", "recovery"].includes(operationsTab)) {
        availabilityReportDate = "";
      }
      if (operationsTab === "history" && options.availabilityReportDate !== undefined) {
        availabilityReportDate = options.availabilityReportDate;
      }
      const exerciseDrafts = sameScope ? captureMedicalExerciseForms(workspace) : [];
      const previousPlan = sameScope ? workspace.querySelector?.(".medical-modal-body-plan") : null;
      const previousHistory = sameScope ? workspace.querySelector?.("[data-history-player]") : null;
      const summaryOpen = sameScope && operationsTab === "history" && workspace.querySelector?.(".medical-history-summary[open]");
      const showCases = operationsTab === "cases" && !showAvailabilityWorkspace;
      const caseFilters = showCases && sameScope && workspace.querySelector?.(".medical-rtp-case-layout .rehab-filters");
      const showPrograms = operationsTab === "programs" && !showAvailabilityWorkspace;
      const programFilters = showPrograms && sameScope && workspace.querySelector?.(".medical-program-active-list .rehab-filters");
      const summary = !showAvailabilityWorkspace && !showRecoveryWorkspace ? deps.getOperationsSummary?.() : undefined;
      const modal = playerModalRenderer.renderPlayerModal({ ...options, showBodyReports: deps.canMountWellnessReports?.() === true });
      const reusable = !modal && !message && !showRecoveryWorkspace && operationsTab !== "signals";
      const passive = reusable && !arguments.length && sameScope && renderedView?.tab === operationsTab &&
        renderedView.root?.isConnected && renderedView.root === workspace.firstElementChild;
      // Board selection changes in place. Compare the inputs, not the initially
      // selected row. Daily responses are independent of the central snapshot.
      const programs = reusable && showPrograms && summary ? JSON.stringify([
        teamName, teamLogoUrl, summary.clinicalDate, summary.actionRequired, summary.activeCases,
        summary.signals?.map(({ player, activePlan }) => [player, activePlan?.id]),
      ]) : "";
      if (passive && programs && programs === renderedView.key) {
        const layout = workspace.querySelector("[data-medical-programs-layout]");
        const panel = layout?.querySelector("[data-medical-rehab-program-panel]:not([hidden])");
        const id = getSelectedMedicalProgramId(workspace, summary.activeCases);
        const list = layout?.dataset.medicalProgramView === "list" && !id;
        if (list || (id && panel?.dataset.medicalRehabProgramPanel === id)) {
          (list ? layout : panel).dispatchEvent(new win.Event("medical:refresh-schedule"));
          return;
        }
      }
      const inboxFocus = sameScope && ["signals", "season"].includes(operationsTab) ? workspace.ownerDocument?.activeElement : null;
      const markup = `
<div class="medical-shell">
<header class="medical-hero workspace-top-card">
${renderWorkspaceTopCardIdentity({
  title: "Medical Room",
  identity: { name: teamName, logoUrl: teamLogoUrl },
})}
${showAvailabilityWorkspace ? rosterRenderer.renderDateStrip?.() ?? "" : ""}
</header>
<div class="medical-navigation-row">
${renderOperationsTopMenu(summary)}
${showRecoveryWorkspace ? '<button type="button" class="medical-recovery-return" data-medical-subtab="history">Back to history</button>' : ""}
${canViewPrivateDetails() && !showRecoveryWorkspace ? `<section class="medical-draft-recovery is-summary" data-medical-draft-recovery data-medical-recovery-mode="summary" aria-label="Medical saving needs attention" hidden></section>` : ""}
</div>
${showRecoveryWorkspace ? `<section class="medical-draft-recovery" data-medical-draft-recovery data-medical-recovery-mode="full" aria-label="Medical recovery copies" hidden></section>` : ""}
${
  showRecoveryWorkspace ? "" : showAvailabilityWorkspace
    ? rosterRenderer.renderAvailabilityWorkspace(message)
    : `${message ? `<div class="medical-message platform-inline-toast" role="status" aria-live="polite">${escapeHtml(message)}</div>` : ""}${renderOperationsSystem(availabilityReportDate, summary)}`
}
${showRosterCheckins ? '<div data-medical-wellness-team="compact" hidden></div>' : ""}
${modal}
</div>
`;
      // Keep live inputs, expanded sections and keyboard focus when another tab
      // or a background read delivers the exact same view.
      if (passive && !showPrograms && markup === renderedView.key) {
        const compact = workspace.querySelector('[data-medical-wellness-team="compact"], [data-medical-wellness-team="checkins"]');
        if (compact) void deps.mountWellnessTeam?.(compact, { sameScope });
        workspace.querySelector(".rx-reports")?.dispatchEvent(new win.Event("medical:refresh-schedule"));
        return;
      }
      renderedScope = scope;
      deps.mountWellnessReports?.(null);
      workspace.innerHTML = markup;
      if (summaryOpen) workspace.querySelector?.(".medical-history-summary")?.setAttribute("open", "");
      renderedView = reusable ? { tab: operationsTab, root: workspace.firstElementChild, key: programs || markup } : null;
      restoreMedicalExerciseForms(workspace, exerciseDrafts);
      mountPlanNavigation(workspace.querySelector?.(".medical-modal-body-plan"), previousPlan, options.planSavedFor);
      mountPlayerHistory(workspace.querySelector?.("[data-history-player]"), previousHistory);
      if (showCases) mountProgramFilters(workspace.querySelector?.(".rehab-filters"), caseFilters);
      if (showPrograms) mountMedicalProgramPicker(workspace, programFilters);
      deps.mountDraftRecovery?.(workspace.querySelector("[data-medical-draft-recovery]"));
      const wellnessHost = workspace.querySelector?.("[data-medical-wellness-player]");
      if (wellnessHost) void deps.mountWellnessReports?.(wellnessHost);
      const teamWellnessHost = workspace.querySelector?.("[data-medical-wellness-team]");
      const inbox = deps.mountWellnessTeam?.(teamWellnessHost ?? null, { sameScope, inboxFocus });
      const overview = canViewPrivateDetails() && workspace.querySelector?.("[data-rx-player], [data-rehab-agenda]");
      deps.mountSchedule?.(workspace, summary ?? (overview ? deps.getOperationsSummary?.() : undefined),
        showAvailabilityWorkspace ? "availability" : operationsTab, sameScope, inbox);
      if (options.focusRosterSearch) {
        const searchInput = workspace.querySelector("[data-medical-roster-search]");
        if (searchInput) {
          searchInput.focus({ preventScroll: true });
          const valueLength = searchInput.value.length;
          const selectionStart = Math.min(Number(options.searchSelectionStart ?? valueLength), valueLength);
          const selectionEnd = Math.min(Number(options.searchSelectionEnd ?? selectionStart), valueLength);
          if (typeof searchInput.setSelectionRange === "function") {
            searchInput.setSelectionRange(selectionStart, selectionEnd);
          }
        }
      }
      if (options.focusMedicalRtpPlan) {
        const focusTarget = workspace.querySelector("[data-medical-rtp-focus-target]") ?? workspace.querySelector("[data-medical-rtp-focus-row]");
        if (focusTarget) {
          focusTarget.scrollIntoView?.({ block: "center", behavior: "smooth" });
          focusTarget.focus?.({ preventScroll: true });
        }
      }
    });
  }

  return {
    renderMedicalTeamWorkspace,
  };
}
