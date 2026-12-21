export function createSimulatorControlsRuntime({
  runtime, applyKickoffSetup, clearBallAction, defaultKickoffTeamId, defaultScenarioInfo,
  getRequestedActionMode, hasBallAction, ui, win, document, state, render,
}) {
  function updateModeButtons() {
    const activeMode = getRequestedActionMode();
    ui.passModeButton.classList.toggle("is-active", activeMode === "pass");
    ui.dribbleModeButton.classList.toggle("is-active", activeMode === "dribble");
    ui.shotModeButton.classList.toggle("is-active", activeMode === "shot");
  }
  function syncDefensiveAutopilotButton() {
    if (!ui.defensiveAutopilotButton) {
      return;
    }
    ui.defensiveAutopilotButton.classList.toggle("is-active", state.defensiveAutopilot);
    ui.defensiveAutopilotButton.setAttribute("aria-pressed", String(state.defensiveAutopilot));
    ui.defensiveAutopilotButton.textContent = state.defensiveAutopilot
      ? "Defence Auto"
      : "Defence Manual";
    ui.defensiveAutopilotButton.disabled = state.isRunning || state.sequence.isPlaying;
  }
  function syncOffensiveAutopilotButton() {
    if (!ui.offensiveAutopilotButton) {
      return;
    }
    ui.offensiveAutopilotButton.classList.toggle("is-active", state.offensiveAutopilot);
    ui.offensiveAutopilotButton.setAttribute("aria-pressed", String(state.offensiveAutopilot));
    ui.offensiveAutopilotButton.textContent = state.offensiveAutopilot
      ? "Attack Auto"
      : "Attack Manual";
    ui.offensiveAutopilotButton.disabled = state.isRunning || state.sequence.isPlaying;
  }
  function syncAutoV2DebugButton() {
    if (!ui.autoV2DebugButton) {
      return;
    }
    ui.autoV2DebugButton.classList.toggle("is-active", Boolean(win.__autoV2DebugEnabled));
    ui.autoV2DebugButton.setAttribute("aria-pressed", String(Boolean(win.__autoV2DebugEnabled)));
    ui.autoV2DebugButton.textContent = win.__autoV2DebugEnabled ? "Auto v2 Debug On" : "Auto v2 Debug";
  }
  function toggleAutoV2DebugOverlay() {
    state.autoV2Debug = !state.autoV2Debug;
    win.__autoV2DebugEnabled = state.autoV2Debug;
    runtime.scenario.logEvent(state.autoV2Debug ? "Auto v2 debug overlay is on." : "Auto v2 debug overlay is off.");
    render();
  }
  win.toggleAutoV2DebugOverlay = toggleAutoV2DebugOverlay;

  function hasActiveMetricTooltip() { return Boolean(runtime.activeMetricTooltipTarget && !ui.metricTooltip?.hidden); }
  function bindGameSimulatorLateUiEvents() {
    ui.simulatorIntroEnterButton?.addEventListener("click", () => runtime.scenario.launchGameSimulatorFromIntro().catch(console.error));
    ui.pitchFullscreenButton?.addEventListener("click", () => runtime.scenario.togglePitchFullscreen().catch(console.error));
    document.addEventListener("mousemove", (event) => {
      const trigger = event.target.closest?.("[data-metric-help]");
      if (trigger) {
        runtime.playback.showMetricTooltip(trigger);
        return;
      }
      runtime.playback.hideMetricTooltip();
    });
    document.addEventListener("click", (event) => {
      const trigger = event.target.closest?.("[data-metric-help]");
      if (!trigger) {
        runtime.playback.hideMetricTooltip({ force: true });
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (runtime.pinnedMetricTooltipTarget === trigger && !ui.metricTooltip?.hidden) {
        runtime.playback.hideMetricTooltip({ force: true });
        return;
      }
      runtime.playback.showMetricTooltip(trigger, { pinned: true });
    });
    document.addEventListener("focusin", (event) => {
      const trigger = event.target.closest?.("[data-metric-help]");
      if (trigger) {
        runtime.playback.showMetricTooltip(trigger);
      }
    });
    document.addEventListener("focusout", (event) => {
      const trigger = event.target.closest?.("[data-metric-help]");
      if (trigger && runtime.pinnedMetricTooltipTarget !== trigger) {
        runtime.playback.hideMetricTooltip();
      }
    });

  }
  function bindGameSimulatorSequenceUiEvents() {
    ui.previousStepButton.addEventListener("click", () => {
      if (!runtime.scenario.canEditScenario()) {
        return;
      }
      runtime.sequence.goToSequenceFrame(state.sequence.currentFrameIndex - 1);
      runtime.setup.updateSequenceButtons();
      render();
    });
    ui.nextStepButton.addEventListener("click", () => {
      if (!runtime.scenario.canEditScenario()) {
        return;
      }
      runtime.sequence.goToSequenceFrame(state.sequence.currentFrameIndex + 1);
      runtime.setup.updateSequenceButtons();
      render();
    });
    ui.playSequenceButton.addEventListener("click", () => {
      if (state.sequence.isPlaying) {
        runtime.sequence.stopSequencePlayback();
        render();
        return;
      }
      if (state.isRunning) {
        return;
      }
      runtime.sequence.startSequencePlayback();
      runtime.setup.updateSequenceButtons();
      render();
    });
    ui.clearSequenceButton.addEventListener("click", () => {
      if (state.isRunning && !state.sequence.isPlaying) {
        return;
      }
      if (state.sequence.isPlaying) {
        runtime.sequence.stopSequencePlayback(false);
      }
      state.sequence.steps = [];
      state.sequence.initialSnapshot = null;
      state.sequence.dirty = false;
      state.sequence.playbackIndex = -1;
      state.sequence.currentFrameIndex = -1;
      state.example = null;
      state.scenario = { ...defaultScenarioInfo };
      state.simulatorDirty = false;
      runtime.sequence.cancelSequenceAdvance();
      clearBallAction();
      applyKickoffSetup(state, {
        teamId: defaultKickoffTeamId,
        resetFormations: true,
      });
      state.time = 0;
      runtime.scenario.logEvent("Sequence cleared. New sequence starts with a kick-off.");
      runtime.setup.updateSequenceButtons();
      render();
    });
    ui.saveSequenceButton.addEventListener("click", () => {
      if (!runtime.scenario.canEditScenario()) {
        return;
      }
      runtime.sequence.saveSequenceToLocal();
      render();
    });
    ui.loadSequenceButton.addEventListener("click", () => {
      if (!runtime.scenario.canEditScenario()) {
        return;
      }
      runtime.sequence.loadSequenceFromLocal();
      render();
    });
    ui.downloadSequenceButton.addEventListener("click", () => {
      runtime.sequence.downloadSequence();
    });
    ui.playerTable.addEventListener("click", (event) => {
      const button = event.target.closest("[data-player-id]");
      if (!button) {
        return;
      }
      if (!hasBallAction() && runtime.scenario.isSelectionModifierActive(event)) {
        runtime.scenario.toggleSelectedPlayer(button.dataset.playerId);
      } else {
        runtime.scenario.setSingleSelectedPlayer(button.dataset.playerId);
      }
      render();
    });
    function handleSelectedPlayerProfileChange(event) {
      const select = event.target.closest("[data-selected-player-profile]");
      if (!select) {
        return;
      }
      runtime.setup.updateSelectedPlayerProfile(select.dataset.selectedPlayerProfile, select.value);
    }
    function handleSelectedPlayerProfileClick(event) {
      const button = event.target.closest("[data-selected-player-profile-option]");
      if (!button) {
        return;
      }
      runtime.setup.updateSelectedPlayerProfile(
        button.dataset.selectedPlayerProfileOption,
        button.dataset.playerProfileKey
      );
    }
    ui.selectedPlayerCard?.addEventListener("change", handleSelectedPlayerProfileChange);
    ui.fullscreenSelectedPlayerCard?.addEventListener("change", handleSelectedPlayerProfileChange);
    ui.selectedPlayerCard?.addEventListener("click", handleSelectedPlayerProfileClick);
    ui.fullscreenSelectedPlayerCard?.addEventListener("click", handleSelectedPlayerProfileClick);
    ui.sequenceList.addEventListener("click", (event) => {
      const stepCard = event.target.closest("[data-sequence-frame-index]");
      if (!stepCard || !runtime.scenario.canEditScenario()) {
        return;
      }
      runtime.sequence.goToSequenceFrame(Number(stepCard.dataset.sequenceFrameIndex));
      runtime.setup.updateSequenceButtons();
      render();
    });
    ui.savedSequenceList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-saved-sequence-action]");
      if (!button || !runtime.scenario.canEditScenario()) {
        return;
      }
      const { savedSequenceAction, savedSequenceId } = button.dataset;
      if (!savedSequenceId) {
        return;
      }
      if (savedSequenceAction === "load") {
        runtime.sequence.loadSavedSequenceEntry(savedSequenceId);
        render();
        return;
      }
      if (savedSequenceAction === "download") {
        const entry = runtime.sequence.getSavedSequenceById(savedSequenceId);
        if (entry) {
          runtime.sequence.downloadSequence(entry.sequence, entry.name);
        }
        return;
      }
      if (savedSequenceAction === "delete") {
        runtime.sequence.removeSavedSequenceEntry(savedSequenceId);
        render();
      }
    });

  }

  function toggleActionMode(mode) {
    state.actionMode = state.actionMode === mode ? null : mode;
    updateModeButtons();
    render();
  }

  return {
    updateModeButtons, syncDefensiveAutopilotButton, syncOffensiveAutopilotButton,
    syncAutoV2DebugButton, toggleAutoV2DebugOverlay, hasActiveMetricTooltip,
    bindGameSimulatorLateUiEvents, bindGameSimulatorSequenceUiEvents, toggleActionMode,
  };
}
