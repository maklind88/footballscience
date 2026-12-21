export function createSimulatorPlaybackRuntime({
  runtime, applyBallExecutionProfile, applyResolvedBallProfile, clamp, cloneShotPlacement,
  cloneVector, configureBallTravelProfile, distance, getActionSpeed, hasBallAction,
  pauseAutoPilotPlay, planAutoPilotNextAction, resolveExecutedShotTarget, resolveRecordedStepProfile,
  setDribbleCarryPathForBall, ui, win, document, state, render,
}) {
  function executePlannedAction() {
    if (!runtime.animation.isGameSimulatorWorkspaceActive()) {
      return;
    }
    if (state.isRunning || state.sequence.isPlaying) {
      return;
    }
    if (!hasBallAction()) {
      runtime.scenario.logEvent("Set a new ball target before starting the action.");
      render();
      return;
    }
    if (state.draftStep?.beforeSnapshot && !state.activeActionTargets) {
      const actionTargetSnapshot = runtime.sequence.captureSnapshot();
      const resolvedProfile = resolveRecordedStepProfile(state.draftStep);
      state.activeActionTargets = new Map(
        actionTargetSnapshot.players.map((player) => [
          player.id,
          cloneVector(player.position),
        ])
      );
      runtime.sequence.applySnapshot(state.draftStep.beforeSnapshot);
      runtime.scenario.setSelectedPlayers(
        actionTargetSnapshot.selectedPlayerIds ?? [],
        actionTargetSnapshot.selectedPlayerId ?? actionTargetSnapshot.selectedPlayerIds?.[0] ?? null
      );
      if (state.draftStep.actionType === "dribble") {
        const carrier = runtime.scenario.getPlayerById(state.draftStep.carrierPlayerId);
        state.dribbleSpeed = state.draftStep.speed;
        ui.dribbleSpeed.value = String(state.draftStep.speed);
        ui.dribbleSpeedLabel.textContent = `${state.draftStep.speed.toFixed(1)} m/s`;
        applyResolvedBallProfile(resolvedProfile);
        state.ball.position = cloneVector(state.draftStep.beforeSnapshot.ball.position);
        state.ball.startPosition = cloneVector(state.draftStep.beforeSnapshot.ball.position);
        state.ball.target = cloneVector(state.draftStep.target);
        state.ball.inTransit = true;
        state.ball.elapsedTravelTime = 0;
        state.ball.actionType = "dribble";
        state.ball.initiatorPlayerId = state.draftStep.carrierPlayerId ?? null;
        state.ball.carrierPlayerId = state.draftStep.carrierPlayerId ?? null;
        state.ball.receiverPlayerId = null;
        state.ball.ownerPlayerId = state.draftStep.carrierPlayerId ?? null;
        applyBallExecutionProfile("dribble", carrier, state.draftStep.target, resolvedProfile);
        configureBallTravelProfile(
          "dribble",
          distance(state.ball.startPosition, state.ball.target),
          getActionSpeed(),
          resolvedProfile
        );
        if (carrier) {
          setDribbleCarryPathForBall(carrier, carrier.position, state.ball.target);
        }
      } else if (state.draftStep.actionType === "recovery") {
        applyResolvedBallProfile(resolvedProfile);
        state.ball.speed = state.draftStep.speed;
        state.ball.position = cloneVector(state.draftStep.beforeSnapshot.ball.position);
        state.ball.startPosition = cloneVector(state.draftStep.beforeSnapshot.ball.position);
        state.ball.target = cloneVector(state.draftStep.target);
        state.ball.inTransit = true;
        state.ball.elapsedTravelTime = 0;
        state.ball.actionType = "recovery";
        state.ball.initiatorPlayerId = state.draftStep.carrierPlayerId ?? null;
        state.ball.carrierPlayerId = state.draftStep.carrierPlayerId ?? null;
        state.ball.receiverPlayerId = null;
        state.ball.ownerPlayerId = null;
        state.ball.recoveryDuration = Math.max(state.draftStep.recoveryDuration ?? 0, 0.35);
        state.ball.currentSpeed = 0;
        state.ball.launchSpeed = 0;
        state.ball.finalSpeed = 0;
        state.ball.deceleration = 0;
        state.ball.trackDistanceTotal = 0;
        state.ball.trackDistanceCovered = 0;
      } else {
        const initiator = runtime.scenario.getPlayerById(state.draftStep.beforeSnapshot.ball.ownerPlayerId);
        state.ballSpeedMode = state.draftStep.speedMode ?? state.ballSpeedMode;
        state.ball.speed = state.draftStep.speed;
        if (state.draftStep.speedMode === "manual") {
          state.ball.manualSpeed = state.draftStep.speed;
        }
        applyResolvedBallProfile(resolvedProfile);
        state.ball.position = cloneVector(state.draftStep.beforeSnapshot.ball.position);
        state.ball.startPosition = cloneVector(state.draftStep.beforeSnapshot.ball.position);
        const intendedTarget = cloneVector(state.draftStep.target);
        state.ball.target = cloneVector(intendedTarget);
        state.ball.inTransit = true;
        state.ball.elapsedTravelTime = 0;
        state.ball.actionType = state.draftStep.actionType;
        state.ball.initiatorPlayerId = state.draftStep.beforeSnapshot.ball.ownerPlayerId ?? null;
        state.ball.carrierPlayerId = null;
        state.ball.receiverPlayerId = state.draftStep.receiverPlayerId ?? null;
        state.ball.firstTouchMode = state.draftStep.firstTouchMode ?? "auto";
        state.ball.ownerPlayerId = null;
        applyBallExecutionProfile(state.draftStep.actionType, initiator, intendedTarget, resolvedProfile);
        if (state.draftStep.actionType === "shot") {
          const executedTarget = resolveExecutedShotTarget(initiator, intendedTarget, resolvedProfile) ?? intendedTarget;
          state.ball.target = cloneVector(executedTarget);
          state.draftStep.intendedTarget = cloneVector(intendedTarget);
          state.draftStep.target = cloneVector(executedTarget);
          state.draftStep.shotPlacement = cloneShotPlacement(state.ball.shotPlacement);
        }
        configureBallTravelProfile(
          state.draftStep.actionType,
          distance(state.ball.startPosition, state.ball.target),
          getActionSpeed(),
          resolvedProfile
        );
      }
      state.players.forEach((player) => {
        player.actionOrigin = cloneVector(player.position);
      });
    }
    state.isRunning = true;
    ui.playPauseButton.textContent = "Pause";
    runtime.scenario.logEvent("Action started.");
  }
  function pauseLiveSimulation(message = "Simulation paused.") {
    state.isRunning = false;
    ui.playPauseButton.textContent = "Start";
    runtime.scenario.logEvent(message);
    runtime.setup.updateSequenceButtons();
    render();
  }
  function resumeLiveSimulation(message = "Simulation resumed.") {
    state.isRunning = true;
    ui.playPauseButton.textContent = "Pause";
    runtime.scenario.logEvent(message);
    runtime.setup.updateSequenceButtons();
    render();
  }
  function toggleSpaceAutopilotPlayback() {
    if (!state.offensiveAutopilot) {
      return;
    }
    if (state.sequence.isPlaying) {
      if (state.isRunning) {
        pauseAutoPilotPlay("Auto play paused.");
        return;
      }
      state.autoPilotPlay.active = true;
      resumeLiveSimulation("Autopilot playback resumed.");
      return;
    }
    if (state.isRunning) {
      pauseAutoPilotPlay("Auto play paused.");
      return;
    }
    if (state.autoPilotPlay?.active && !hasBallAction() && !state.draftStep) {
      pauseAutoPilotPlay("Auto play paused.");
      return;
    }
    state.autoPilotPlay.active = true;
    if (state.ball.inTransit && (hasBallAction() || state.draftStep)) {
      resumeLiveSimulation("Auto play resumed.");
      return;
    }
    if (hasBallAction() || state.draftStep) {
      executePlannedAction();
      render();
      return;
    }
    planAutoPilotNextAction({ startImmediately: true });
  }

  function clearKeyboardActionGrace() { runtime.gameSimulatorKeyboardState?.clearKeyboardActionGrace(state); }
  function armKeyboardActionGrace(mode, durationMs = 220) {
    if (runtime.gameSimulatorKeyboardState) return runtime.gameSimulatorKeyboardState.armKeyboardActionGrace(state, mode, durationMs);
    state.keyboardActionGraceMode = mode;
    state.keyboardActionGraceUntil = Date.now() + durationMs;
  }
  function getPointerRequestedActionMode() { return runtime.gameSimulatorKeyboardState?.getPointerRequestedActionMode(state) ?? state.keyboardActionMode ?? state.actionMode; }
  function consumePointerActionMode(mode) { runtime.gameSimulatorKeyboardState?.consumePointerActionMode(state, mode); }
  function setKeyboardActionMode(mode) {
    if (runtime.gameSimulatorKeyboardState) return runtime.gameSimulatorKeyboardState.setKeyboardActionMode(state, mode);
    if (state.keyboardActionMode === mode) return;
    state.keyboardActionMode = mode;
    runtime.controls.updateModeButtons();
    render();
  }


  function positionMetricTooltip(target) {
    if (!ui.metricTooltip || !target) {
      return;
    }
    if (!target.isConnected) {
      hideMetricTooltip({ force: true });
      return;
    }
    const rect = target.getBoundingClientRect();
    const padding = 12;
    const tooltipWidth = ui.metricTooltip.offsetWidth;
    const tooltipHeight = ui.metricTooltip.offsetHeight;
    let left = rect.left + rect.width / 2 - tooltipWidth / 2;
    let top = rect.bottom + 10;
    left = clamp(left, padding, win.innerWidth - tooltipWidth - padding);
    if (top + tooltipHeight > win.innerHeight - padding) {
      top = rect.top - tooltipHeight - 10;
    }
    top = clamp(top, padding, win.innerHeight - tooltipHeight - padding);
    ui.metricTooltip.style.left = `${left}px`;
    ui.metricTooltip.style.top = `${top}px`;
  }
  function ensureMetricTooltipLayer() {
    if (!ui.metricTooltip) {
      return;
    }
    const layerRoot = document.fullscreenElement ?? document.body;
    if (ui.metricTooltip.parentElement !== layerRoot) {
      layerRoot.appendChild(ui.metricTooltip);
    }
  }
  function showMetricTooltip(target, { pinned = false } = {}) {
    const helpText = target?.dataset?.metricHelp;
    if (!ui.metricTooltip || !helpText) {
      return;
    }
    ensureMetricTooltipLayer();
    runtime.activeMetricTooltipTarget = target;
    runtime.pinnedMetricTooltipTarget = pinned ? target : runtime.pinnedMetricTooltipTarget;
    ui.metricTooltip.textContent = helpText;
    ui.metricTooltip.hidden = false;
    ui.metricTooltip.classList.add("is-visible");
    ui.metricTooltip.dataset.metricLabel = target.dataset.metricLabel ?? "";
    target.setAttribute("aria-expanded", "true");
    positionMetricTooltip(target);
  }
  function hideMetricTooltip({ force = false } = {}) {
    if (!ui.metricTooltip) {
      return;
    }
    if (!force && runtime.pinnedMetricTooltipTarget) {
      return;
    }
    if (runtime.activeMetricTooltipTarget) {
      runtime.activeMetricTooltipTarget.setAttribute("aria-expanded", "false");
    }
    runtime.activeMetricTooltipTarget = null;
    runtime.pinnedMetricTooltipTarget = null;
    ui.metricTooltip.classList.remove("is-visible");
    ui.metricTooltip.hidden = true;
    delete ui.metricTooltip.dataset.metricLabel;
  }

  return {
    executePlannedAction, pauseLiveSimulation, resumeLiveSimulation, toggleSpaceAutopilotPlayback,
    clearKeyboardActionGrace, armKeyboardActionGrace, getPointerRequestedActionMode,
    consumePointerActionMode, setKeyboardActionMode, positionMetricTooltip, ensureMetricTooltipLayer,
    showMetricTooltip, hideMetricTooltip,
  };
}
