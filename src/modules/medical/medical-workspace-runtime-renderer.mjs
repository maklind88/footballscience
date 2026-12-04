import { captureMedicalExerciseForms, restoreMedicalExerciseForms } from "./medical-exercise-form-drafts.mjs";

function getTeamInitials(teamName = "") {
  return (
    String(teamName || "Medical")
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 3)
      .toUpperCase() || "MED"
  );
}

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
      const operationsTab = normalizeOperationsTab(getOperationsTab());
      setOperationsTab(operationsTab);
      const showAvailabilityWorkspace = !canViewPrivateDetails() || operationsTab === "availability";
      const showRecoveryWorkspace = canViewPrivateDetails() && operationsTab === "recovery";
      const bridge = workspace.ownerDocument?.defaultView?.footballScienceCentralState;
      const readScope = bridge?.getReadScope?.() || "";
      const exerciseDrafts = renderedScope === readScope && (Boolean(readScope) || typeof bridge?.getReadScope !== "function")
        ? captureMedicalExerciseForms(workspace) : [];
      renderedScope = readScope;
      deps.mountWellnessReports?.(null);
      deps.mountWellnessTeam?.(null);
      workspace.innerHTML = `
<div class="medical-shell">
<header class="medical-hero workspace-top-card">
<div class="medical-hero-lockup workspace-top-card__identity">
<span class="medical-team-mark workspace-top-card__mark${teamLogoUrl ? " has-logo" : " is-initials"}" role="img" aria-label="${escapeHtml(`${teamName} logo`)}">
${teamLogoUrl
  ? `<img src="${escapeHtml(teamLogoUrl)}" alt="">`
  : `<strong aria-hidden="true">${escapeHtml(getTeamInitials(teamName))}</strong>`}
</span>
<div class="medical-hero-copy workspace-top-card__copy">
<h1 class="workspace-top-card__title">Medical Room</h1>
<span class="medical-team-name workspace-top-card__club">${escapeHtml(teamName)}</span>
</div>
</div>
${showAvailabilityWorkspace ? rosterRenderer.renderDateStrip?.() ?? "" : ""}
</header>
<div class="medical-navigation-row">
${renderOperationsTopMenu()}
${canViewPrivateDetails() && !showRecoveryWorkspace ? `<section class="medical-draft-recovery is-summary" data-medical-draft-recovery data-medical-recovery-mode="summary" aria-label="Medical saving needs attention" hidden></section>` : ""}
</div>
${showRecoveryWorkspace ? `<section class="medical-draft-recovery" data-medical-draft-recovery data-medical-recovery-mode="full" aria-label="Medical recovery copies" hidden></section>` : ""}
${
  showRecoveryWorkspace ? "" : showAvailabilityWorkspace
    ? rosterRenderer.renderAvailabilityWorkspace(message)
    : `${message ? `<div class="medical-message platform-inline-toast" role="status" aria-live="polite">${escapeHtml(message)}</div>` : ""}${renderOperationsSystem()}`
}
${showAvailabilityWorkspace && deps.canMountWellnessReports?.() === true ? '<div data-medical-wellness-team hidden></div>' : ""}
${playerModalRenderer.renderPlayerModal({ ...options, showBodyReports: deps.canMountWellnessReports?.() === true })}
</div>
`;
      restoreMedicalExerciseForms(workspace, exerciseDrafts);
      deps.mountDraftRecovery?.(workspace.querySelector("[data-medical-draft-recovery]"));
      const wellnessHost = workspace.querySelector?.("[data-medical-wellness-player]");
      if (wellnessHost) void deps.mountWellnessReports?.(wellnessHost);
      const teamWellnessHost = workspace.querySelector?.("[data-medical-wellness-team]");
      if (teamWellnessHost) void deps.mountWellnessTeam?.(teamWellnessHost);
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
