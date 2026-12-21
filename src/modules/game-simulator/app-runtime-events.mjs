export function bindSimulatorEventsRuntime({
  runtime, applyDefensiveAutopilotForCurrentAction, applyOffensiveAutopilotForCurrentAction,
  cancelAutoPilotContinuation, clearBallAction, createInitialState, defaultScenarioInfo,
  hasBallAction, pauseAutoPilotPlay, refreshPlannedBallActionProfile, setBallOwner, ui, setAppState,
  state, render,
}) {
  ui.playPauseButton.addEventListener("click", () => {
    if (state.isRunning) {
      state.isRunning = false;
      ui.playPauseButton.textContent = "Start";
      runtime.scenario.logEvent("Simulation paused.");
      return;
    }
    runtime.playback.executePlannedAction();
  });
  ui.resetButton.addEventListener("click", () => {
    cancelAutoPilotContinuation();
    runtime.sequence.cancelSequenceAdvance();
    setAppState(createInitialState());
    runtime.animation.resetSimulatorAnimationClock();
    ui.playPauseButton.textContent = "Start";
    ui.playbackSpeed.value = "1";
    ui.playbackSpeedLabel.textContent = "1.00x";
    runtime.controls.updateModeButtons();
    runtime.scenario.logEvent("Reset complete: new sequence starts with a kick-off.");
    render();
  });
  ui.playbackSpeed.addEventListener("input", (event) => {
    const value = Number(event.target.value);
    state.playbackSpeed = value;
    ui.playbackSpeedLabel.textContent = `${value.toFixed(2)}x`;
  });
  ui.ballSpeedAutoButton.addEventListener("click", () => {
    state.ballSpeedMode = "auto";
    refreshPlannedBallActionProfile();
    runtime.setup.syncBallSpeedControls();
    render();
  });
  ui.ballSpeedManualButton.addEventListener("click", () => {
    state.ballSpeedMode = "manual";
    state.ball.speed = state.ball.manualSpeed;
    refreshPlannedBallActionProfile();
    runtime.setup.syncBallSpeedControls();
    render();
  });
  ui.ballSpeed.addEventListener("input", (event) => {
    const value = Number(event.target.value);
    state.ball.manualSpeed = value;
    if (state.ballSpeedMode === "manual") {
      state.ball.speed = value;
    }
    refreshPlannedBallActionProfile();
    runtime.setup.syncBallSpeedControls();
    render();
  });
  ui.dribbleSpeedAutoButton?.addEventListener("click", () => {
    state.dribbleSpeedMode = "auto";
    refreshPlannedBallActionProfile();
    runtime.setup.syncDribbleSpeedControls();
    render();
  });
  ui.dribbleSpeedManualButton?.addEventListener("click", () => {
    state.dribbleSpeedMode = "manual";
    refreshPlannedBallActionProfile();
    runtime.setup.syncDribbleSpeedControls();
    render();
  });
  ui.dribbleSpeed.addEventListener("input", (event) => {
    const value = Number(event.target.value);
    state.dribbleSpeed = value;
    refreshPlannedBallActionProfile();
    runtime.setup.syncDribbleSpeedControls();
    render();
  });
  ui.pitchSurfaceSelect?.addEventListener("input", (event) => {
    state.surfacePreset = event.target.value;
    refreshPlannedBallActionProfile();
    render();
  });
  ui.weatherSelect?.addEventListener("input", (event) => {
    state.weatherPreset = event.target.value;
    refreshPlannedBallActionProfile();
    render();
  });
  ui.firstTouchSelect?.addEventListener("input", (event) => {
    state.firstTouchMode = event.target.value;
    if (state.draftStep?.actionType === "pass") {
      state.draftStep.firstTouchMode = state.firstTouchMode;
      state.ball.firstTouchMode = state.firstTouchMode;
    }
    render();
  });
  ui.defensiveAggressionSelect?.addEventListener("input", (event) => {
    state.defensiveAggressionPreset = event.target.value;
    runtime.setup.syncDefensiveAggressionControls();
    render();
  });

  ui.homeFormationSelect.addEventListener("change", (event) => {
    if (!runtime.scenario.canEditScenario()) {
      runtime.setup.syncFormationControls();
      return;
    }
    if (hasBallAction() || state.draftStep) {
      clearBallAction();
    }
    runtime.scenario.applyTeamFormation("home", event.target.value);
    runtime.setup.refreshKickoffSetupIfWaitingToStart();
    state.example = null;
    state.scenario = { ...defaultScenarioInfo };
    runtime.scenario.logEvent(`Blue Team switched to a ${event.target.value} shape.`);
    render();
  });
  ui.awayFormationSelect.addEventListener("change", (event) => {
    if (!runtime.scenario.canEditScenario()) {
      runtime.setup.syncFormationControls();
      return;
    }
    if (hasBallAction() || state.draftStep) {
      clearBallAction();
    }
    runtime.scenario.applyTeamFormation("away", event.target.value);
    runtime.setup.refreshKickoffSetupIfWaitingToStart();
    state.example = null;
    state.scenario = { ...defaultScenarioInfo };
    runtime.scenario.logEvent(`Red Team switched to a ${event.target.value} shape.`);
    render();
  });

  ui.homeAttackStyleSelect?.addEventListener("change", (event) => {
    runtime.setup.updateTeamIdentity("home", "attack", event.target.value);
  });
  ui.homeDefenseStyleSelect?.addEventListener("change", (event) => {
    runtime.setup.updateTeamIdentity("home", "defense", event.target.value);
  });
  ui.awayAttackStyleSelect?.addEventListener("change", (event) => {
    runtime.setup.updateTeamIdentity("away", "attack", event.target.value);
  });
  ui.awayDefenseStyleSelect?.addEventListener("change", (event) => {
    runtime.setup.updateTeamIdentity("away", "defense", event.target.value);
  });
  ui.physicalProfileSelect?.addEventListener("change", (event) => {
    runtime.setup.updatePhysicalProfile(event.target.value);
  });
  ui.assignBallButton.addEventListener("click", () => {
    if (!runtime.scenario.canEditScenario()) {
      return;
    }
    if (!state.selectedPlayerId) {
      runtime.scenario.logEvent("Select a player before setting the ball carrier.");
      render();
      return;
    }
    setBallOwner(state.selectedPlayerId);
    render();
  });
  ui.defensiveAutopilotButton?.addEventListener("click", () => {
    if (!runtime.scenario.canEditScenario()) {
      return;
    }
    state.defensiveAutopilot = !state.defensiveAutopilot;
    if (state.defensiveAutopilot) {
      const applied = applyDefensiveAutopilotForCurrentAction();
      if (!applied) {
        runtime.scenario.logEvent("Defensive autopilot is on and will shape the team without the ball on the next action.");
      }
    } else {
      runtime.scenario.logEvent("Defensive autopilot is off.");
    }
    render();
  });
  ui.offensiveAutopilotButton?.addEventListener("click", () => {
    if (!runtime.scenario.canEditScenario()) {
      return;
    }
    state.offensiveAutopilot = !state.offensiveAutopilot;
    if (state.offensiveAutopilot) {
      const applied = applyOffensiveAutopilotForCurrentAction();
      if (!applied) {
        runtime.scenario.logEvent("Offensive autopilot is on and will shape the team with the ball on the next action.");
      }
    } else {
      if (state.autoPilotPlay?.active || state.isRunning) {
        pauseAutoPilotPlay("Auto play paused because offensive autopilot is off.");
      } else {
        cancelAutoPilotContinuation();
        state.autoPilotPlay.active = false;
      }
      runtime.scenario.logEvent("Offensive autopilot is off.");
    }
    render();
  });
  ui.autoV2DebugButton?.addEventListener("click", () => {
    runtime.controls.toggleAutoV2DebugOverlay();
  });
}
