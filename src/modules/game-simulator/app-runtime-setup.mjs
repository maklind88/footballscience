export function createSimulatorSetupRuntime({
  runtime, applyAutopilotsForCurrentAction, applyKickoffSetup, applyPhysicalProfileToPlayers,
  attackStylePresets, buildPlayerTendencyProfile, competitionPhysicalProfiles, defaultKickoffTeamId,
  defaultPhysicalProfileKey, defenseStylePresets, formatSpeed, hasBallAction, playerTendencyTemplates,
  refreshPlannedBallActionProfile, teams, ui, state, render,
}) {
  function syncFormationControls() {
    ui.homeFormationSelect.value = teams.home.formation;
    ui.awayFormationSelect.value = teams.away.formation;
    ui.homeLegendLabel.innerHTML = `<i class="swatch swatch-home"></i>${teams.home.name} ${teams.home.formation}`;
    ui.awayLegendLabel.innerHTML = `<i class="swatch swatch-away"></i>${teams.away.name} ${teams.away.formation}`;
  }
  function syncTeamIdentityControls() {
    if (ui.homeAttackStyleSelect) {
      ui.homeAttackStyleSelect.value = runtime.scenario.getTeamAttackStyleKey("home");
      ui.homeAttackStyleSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
    if (ui.homeDefenseStyleSelect) {
      ui.homeDefenseStyleSelect.value = runtime.scenario.getTeamDefenseStyleKey("home");
      ui.homeDefenseStyleSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
    if (ui.awayAttackStyleSelect) {
      ui.awayAttackStyleSelect.value = runtime.scenario.getTeamAttackStyleKey("away");
      ui.awayAttackStyleSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
    if (ui.awayDefenseStyleSelect) {
      ui.awayDefenseStyleSelect.value = runtime.scenario.getTeamDefenseStyleKey("away");
      ui.awayDefenseStyleSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
  }
  function syncPhysicalProfileControls() {
    if (ui.physicalProfileSelect) {
      ui.physicalProfileSelect.value = state.physicalProfile ?? defaultPhysicalProfileKey;
      ui.physicalProfileSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
  }
  function syncSurfaceControls() {
    if (ui.pitchSurfaceSelect) {
      ui.pitchSurfaceSelect.value = state.surfacePreset;
      ui.pitchSurfaceSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
  }
  function syncWeatherControls() {
    if (ui.weatherSelect) {
      ui.weatherSelect.value = state.weatherPreset;
      ui.weatherSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
  }
  function syncFirstTouchControls() {
    if (ui.firstTouchSelect) {
      ui.firstTouchSelect.value = state.firstTouchMode;
      ui.firstTouchSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
  }
  function syncDefensiveAggressionControls() {
    if (ui.defensiveAggressionSelect) {
      ui.defensiveAggressionSelect.value = state.defensiveAggressionPreset;
      ui.defensiveAggressionSelect.disabled = state.isRunning || state.sequence.isPlaying;
    }
  }
  function syncBallSpeedControls() {
    const isAuto = state.ballSpeedMode === "auto";
    ui.ballSpeedAutoButton.classList.toggle("is-active", isAuto);
    ui.ballSpeedManualButton.classList.toggle("is-active", !isAuto);
    ui.ballSpeed.disabled = isAuto;
    ui.ballSpeed.closest(".speed-control")?.classList.toggle("is-disabled", isAuto);
    ui.ballSpeed.value = String(state.ball.manualSpeed);
    ui.ballSpeedLabel.textContent = isAuto
      ? hasBallAction() || state.ball.inTransit
        ? `Auto • ${formatSpeed(state.ball.speed)}`
        : "Auto"
      : formatSpeed(state.ball.manualSpeed);
  }
  function syncDribbleSpeedControls() {
    const isAuto = state.dribbleSpeedMode === "auto";
    ui.dribbleSpeedAutoButton?.classList.toggle("is-active", isAuto);
    ui.dribbleSpeedManualButton?.classList.toggle("is-active", !isAuto);
    ui.dribbleSpeed.disabled = isAuto;
    ui.dribbleSpeed.closest(".speed-control")?.classList.toggle("is-disabled", isAuto);
    ui.dribbleSpeed.value = String(state.dribbleSpeed);
    const isLiveDribble = (hasBallAction() || state.ball.inTransit || !!state.draftStep) &&
(state.ball.actionType === "dribble" || state.draftStep?.actionType === "dribble");
    const displayedSpeed = state.draftStep?.actionType === "dribble"
      ? state.draftStep.speed
      : state.ball.actionType === "dribble"
        ? state.ball.currentSpeed || state.ball.speed || state.dribbleSpeed
        : state.dribbleSpeed;
    ui.dribbleSpeedLabel.textContent = isAuto
      ? isLiveDribble
        ? `Auto • ${formatSpeed(displayedSpeed)}`
        : "Auto"
      : formatSpeed(state.dribbleSpeed);
  }
  function updateSequenceButtons() {
    ui.playSequenceButton.textContent = state.sequence.isPlaying
      ? "Stop Playback"
      : "Play From Here";
    const isLocked = !runtime.scenario.canEditScenario() || hasBallAction() || !!state.draftStep;
    const hasPrevious = state.sequence.currentFrameIndex > -1;
    const hasNext = state.sequence.currentFrameIndex < state.sequence.steps.length - 1;
    ui.previousStepButton.disabled = isLocked || !hasPrevious;
    ui.nextStepButton.disabled = isLocked || !hasNext;
    ui.playSequenceButton.disabled =
(state.sequence.steps.length === 0 && !state.sequence.isPlaying) ||
(!state.sequence.isPlaying && isLocked);
    ui.clearSequenceButton.disabled = state.sequence.isPlaying || state.isRunning;
    if (!state.sequence.steps.length) {
      ui.sequenceStepLabel.textContent = "Start";
      return;
    }
    ui.sequenceStepLabel.textContent =
state.sequence.currentFrameIndex < 0
  ? `Start / ${state.sequence.steps.length}`
  : `Step ${state.sequence.currentFrameIndex + 1} / ${state.sequence.steps.length}`;
  }
  function refreshKickoffSetupIfWaitingToStart() {
    if (
      state.restartPhase?.type !== "kickoff" ||
state.isRunning ||
state.sequence.isPlaying ||
state.sequence.steps.length ||
hasBallAction() ||
state.draftStep
    ) {
      return;
    }
    applyKickoffSetup(state, {
      teamId: state.restartPhase.teamId ?? defaultKickoffTeamId,
      resetFormations: false,
    });
  }
  ui.passModeButton.addEventListener("click", () => {
    runtime.controls.toggleActionMode("pass");
  });
  ui.dribbleModeButton.addEventListener("click", () => {
    runtime.controls.toggleActionMode("dribble");
  });
  ui.shotModeButton.addEventListener("click", () => {
    runtime.controls.toggleActionMode("shot");
  });

  function updateTeamIdentity(teamId, type, styleKey) {
    if (!runtime.scenario.canEditScenario()) {
      syncTeamIdentityControls();
      return;
    }
    const team = teams[teamId];
    if (!team) {
      return;
    }
    if (type === "attack") {
      team.identity.attackStyle = attackStylePresets[styleKey] ? styleKey : "balanced";
      const style = runtime.scenario.getTeamAttackStyleProfile(teamId);
      runtime.scenario.logEvent(`${team.name} attack identity set to ${style.label}.`);
    } else {
      team.identity.defenseStyle = defenseStylePresets[styleKey] ? styleKey : "balanced-block";
      const style = runtime.scenario.getTeamDefenseStyleProfile(teamId);
      runtime.scenario.logEvent(`${team.name} defensive identity set to ${style.label}.`);
    }
    if (!state.isRunning && !state.sequence.isPlaying && hasBallAction()) {
      applyAutopilotsForCurrentAction({ silent: true });
    }
    syncTeamIdentityControls();
    render();
  }
  function updatePhysicalProfile(profileKey) {
    if (!runtime.scenario.canEditScenario()) {
      syncPhysicalProfileControls();
      return;
    }
    const nextProfile = competitionPhysicalProfiles[profileKey] ?? competitionPhysicalProfiles[defaultPhysicalProfileKey];
    state.physicalProfile = nextProfile.key;
    applyPhysicalProfileToPlayers(state.players, nextProfile.key);
    refreshPlannedBallActionProfile();
    if (!state.isRunning && !state.sequence.isPlaying && hasBallAction()) {
      applyAutopilotsForCurrentAction({ silent: true });
    }
    runtime.scenario.logEvent(`Physical level set to ${nextProfile.label}. Player speed, acceleration and auto carry speed now use that profile.`);
    syncPhysicalProfileControls();
    render();
  }
  function updateSelectedPlayerProfile(playerId, profileKey) {
    if (!runtime.scenario.canEditScenario()) {
      render();
      return;
    }
    const player = runtime.scenario.getPlayerById(playerId);
    const profile = playerTendencyTemplates[profileKey];
    if (!player || !profile) {
      render();
      return;
    }
    player.tendencyProfile = buildPlayerTendencyProfile({
      ...player,
      tendencyKey: profileKey,
    });
    if (hasBallAction()) {
      applyAutopilotsForCurrentAction({ silent: true });
    }
    runtime.scenario.logEvent(`${player.shortLabel} ${player.role} profile set to ${profile.label}.`);
    render();
  }

  return {
    syncFormationControls, syncTeamIdentityControls, syncPhysicalProfileControls, syncSurfaceControls,
    syncWeatherControls, syncFirstTouchControls, syncDefensiveAggressionControls, syncBallSpeedControls,
    syncDribbleSpeedControls, updateSequenceButtons, refreshKickoffSetupIfWaitingToStart,
    updateTeamIdentity, updatePhysicalProfile, updateSelectedPlayerProfile,
  };
}
