export function createSimulatorScenarioRuntime({
  runtime, applyKickoffSetup, applyPhysicalProfileToPlayers, attackStylePresets,
  buildPlayerIntelligenceProfile, buildPlayerSprintProfile, canEditGameSimulatorWorkspace,
  cancelAutoPilotContinuation, canvas, clamp, clampToPitch, clearBallAction, cloneVector,
  defaultKickoffTeamId, defaultScenarioInfo, defaultTeamIdentities, defenseStylePresets, distance,
  getPlayerBallControlPoint, hasBallAction, pitch, setTeamFormationOnPlayers, teamRosterOrder, teams,
  ui, vec, document, state,
}) {
  function isPitchFullscreenActive() { return runtime.gameSimulatorFullscreenController?.isActive() ?? false; }
  function syncPitchFullscreenButton() { runtime.gameSimulatorFullscreenController?.syncButton(); }
  function updatePitchFullscreenHudLayout() { runtime.gameSimulatorFullscreenController?.updateHudLayout(); }
  async function togglePitchFullscreen() {
    await runtime.animation.ensureGameSimulatorControllers();
    await runtime.gameSimulatorFullscreenController?.toggle();
  }
  function hasUnsavedSimulatorWork() {
    return Boolean(
      state.simulatorDirty ||
state.sequence.dirty ||
state.draftStep ||
state.actionMode !== null ||
(hasBallAction() && !state.sequence.isPlaying)
    );
  }
  function resetUnsavedSimulatorSession() {
    cancelAutoPilotContinuation();
    runtime.sequence.cancelSequenceAdvance();
    if (document.fullscreenElement === ui.pitchStage) {
      document.exitFullscreen().catch(() => {});
    }
    if (state.autoPilotPlay) {
      state.autoPilotPlay.active = false;
      state.autoPilotPlay.possessionPlan = null;
      state.autoPilotPlay.receiveMomentum = null;
    }
    state.isRunning = false;
    state.drag = null;
    state.actionMode = null;
    state.keyboardActionMode = null;
    state.keyboardActionGraceMode = null;
    state.keyboardActionGraceUntil = 0;
    state.goalFlash = null;
    state.sequence.isPlaying = false;
    state.sequence.playbackIndex = -1;
    state.sequence.currentFrameIndex = -1;
    state.sequence.phase = null;
    state.sequence.transition = null;
    state.sequence.actionTargets = null;
    state.sequence.initialSnapshot = null;
    state.sequence.steps = [];
    state.sequence.dirty = false;
    state.example = null;
    state.scenario = { ...defaultScenarioInfo };
    state.draftStep = null;
    state.activeActionTargets = null;
    clearBallAction();
    applyKickoffSetup(state, {
      teamId: defaultKickoffTeamId,
      resetFormations: true,
    });
    state.time = 0;
    state.simulatorDirty = false;
    ui.playPauseButton.textContent = "Start";
    runtime.controls.updateModeButtons();
    runtime.controls.syncDefensiveAutopilotButton();
    runtime.controls.syncOffensiveAutopilotButton();
    runtime.controls.syncAutoV2DebugButton();
    runtime.setup.updateSequenceButtons();
    logEvent("Unsaved simulator session closed. New simulator session starts with a kick-off.");
  }
  function isSimulatorIntroActive() {
    return runtime.gameSimulatorWorkspaceController?.isIntroActive() ??
Boolean(runtime.animation.isGameSimulatorWorkspaceActive() && ui.gameSimulatorWorkspace?.classList.contains("is-simulator-intro"));
  }
  function resetGameSimulatorIntro() {
    if (runtime.gameSimulatorWorkspaceController) return runtime.gameSimulatorWorkspaceController.resetIntro();
    ui.gameSimulatorWorkspace?.classList.add("is-simulator-intro");
    ui.gameSimulatorWorkspace?.classList.remove("is-simulator-launched");
  }
  function syncGameSimulatorIntroState() {
    if (runtime.gameSimulatorWorkspaceController) return runtime.gameSimulatorWorkspaceController.syncIntroState();
    const workspace = ui.gameSimulatorWorkspace;
    if (runtime.animation.isGameSimulatorWorkspaceActive() && workspace && !workspace.classList.contains("is-simulator-launched")) {
      workspace.classList.add("is-simulator-intro");
    }
  }
  async function launchGameSimulatorFromIntro() {
    await runtime.animation.ensureGameSimulatorControllers();
    await runtime.gameSimulatorWorkspaceController?.launchFromIntro();
  }
  function pauseSimulatorForWorkspaceSwitch() {
    cancelAutoPilotContinuation();
    if (state.autoPilotPlay) {
      state.autoPilotPlay.active = false;
    }
    if (state.sequence.isPlaying) {
      runtime.sequence.stopSequencePlayback(false);
    }
    if (state.isRunning) {
      state.isRunning = false;
      ui.playPauseButton.textContent = "Start";
    }
    if (state.keyboardActionMode !== null) {
      runtime.playback.setKeyboardActionMode(null);
    }
    state.drag = null;
    runtime.playback.clearKeyboardActionGrace();
    if (document.fullscreenElement === ui.pitchStage) {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function canEditScenario() { return canEditGameSimulatorWorkspace() && !state.isRunning && !state.sequence.isPlaying; }
  function applyTeamFormation(teamId, formation) {
    teams[teamId].formation = formation;
    setTeamFormationOnPlayers(state.players, teamId, formation);
    applyPhysicalProfileToPlayers(state.players, state.physicalProfile);
    if (state.ball.ownerPlayerId && teamRosterOrder[teamId].includes(state.ball.ownerPlayerId) && !hasBallAction()) {
      const owner = getBallOwner();
      if (owner) {
        const controlPoint = getPlayerBallControlPoint(owner);
        state.ball.position = cloneVector(controlPoint);
        state.ball.startPosition = cloneVector(controlPoint);
        state.ball.target = cloneVector(controlPoint);
      }
    }
  }
  function getScaleX() { return canvas.width / pitch.length; }
  function getScaleY() { return canvas.height / pitch.width; }
  function getMetersToPixels() { return getScaleX(); }
  function toCanvas(point) {
    return {
      x: point.x * getScaleX(),
      y: point.y * getScaleY(),
    };
  }
  function eventToPitch(event) {
    const rect = canvas.getBoundingClientRect();
    return clampToPitch(
      vec(
        ((event.clientX - rect.left) / rect.width) * pitch.length,
        ((event.clientY - rect.top) / rect.height) * pitch.width
      ),
      0
    );
  }
  function logEvent(message) {
    if (state.eventLog[state.eventLog.length - 1] !== message) {
      state.eventLog.push(message);
      if (state.eventLog.length > 18) {
        state.eventLog = state.eventLog.slice(-18);
      }
    }
  }
  function getPlayerById(playerId) { return state.players.find((player) => player.id === playerId) ?? null; }
  function normalizeSelectedPlayerIds(playerIds = [], fallbackId = null) {
    const seen = new Set();
    const normalized = [];
    playerIds.forEach((playerId) => {
      if (!playerId || seen.has(playerId) || !getPlayerById(playerId)) {
        return;
      }
      seen.add(playerId);
      normalized.push(playerId);
    });
    if (!normalized.length && fallbackId && getPlayerById(fallbackId)) {
      normalized.push(fallbackId);
    }
    return normalized;
  }
  function getSelectedPlayerIds() { return normalizeSelectedPlayerIds(state.selectedPlayerIds, state.selectedPlayerId); }
  function setSelectedPlayers(playerIds, primaryId = null) {
    const normalized = normalizeSelectedPlayerIds(playerIds, primaryId ?? state.selectedPlayerId);
    const nextPrimary =
(primaryId && normalized.includes(primaryId) ? primaryId : null) ??
normalized[0] ??
null;
    state.selectedPlayerIds = normalized;
    state.selectedPlayerId = nextPrimary;
  }
  function setSingleSelectedPlayer(playerId) { setSelectedPlayers([playerId], playerId); }
  function clearSelectedPlayers() {
    state.selectedPlayerIds = [];
    state.selectedPlayerId = null;
  }
  function toggleSelectedPlayer(playerId) {
    const selectedIds = getSelectedPlayerIds();
    if (selectedIds.includes(playerId)) {
      if (selectedIds.length === 1) {
        setSingleSelectedPlayer(playerId);
        return;
      }
      const nextIds = selectedIds.filter((id) => id !== playerId);
      const nextPrimary = state.selectedPlayerId === playerId ? nextIds[0] : state.selectedPlayerId;
      setSelectedPlayers(nextIds, nextPrimary);
      return;
    }
    setSelectedPlayers([...selectedIds, playerId], state.selectedPlayerId ?? playerId);
  }
  function isPlayerSelected(playerId) { return getSelectedPlayerIds().includes(playerId); }
  function getSelectionPreviewIds() {
    if (state.drag?.type === "selection" && state.drag.moved && Array.isArray(state.drag.previewSelectedPlayerIds)) {
      return state.drag.previewSelectedPlayerIds;
    }
    return null;
  }
  function getRenderedSelectedPlayerIds() { return getSelectionPreviewIds() ?? getSelectedPlayerIds(); }
  function isPlayerRenderedSelected(playerId) { return getRenderedSelectedPlayerIds().includes(playerId); }
  function getRenderedPrimarySelectedPlayerId() {
    if (state.drag?.type === "selection" && state.drag.moved && state.drag.previewPrimaryPlayerId) {
      return state.drag.previewPrimaryPlayerId;
    }
    return state.selectedPlayerId;
  }
  function isSelectionModifierActive(event) { return event.shiftKey || event.metaKey || event.ctrlKey; }
  function getSelectedPlayer() { return getPlayerById(state.selectedPlayerId) ?? getPlayerById(getSelectedPlayerIds()[0]) ?? null; }
  function getBallOwner() { return getPlayerById(state.ball.ownerPlayerId); }
  function cloneTeamIdentity(identity) {
    return {
      attackStyle: identity?.attackStyle ?? "balanced",
      defenseStyle: identity?.defenseStyle ?? "balanced-block",
    };
  }
  function cloneTeamIdentities() {
    return {
      home: cloneTeamIdentity(teams.home.identity),
      away: cloneTeamIdentity(teams.away.identity),
    };
  }
  function cloneRestartPhase(restartPhase) {
    if (!restartPhase) {
      return null;
    }
    return {
      type: restartPhase.type ?? null,
      teamId: restartPhase.teamId ?? null,
      label: restartPhase.label ?? null,
      sideY: Number.isFinite(restartPhase.sideY) ? restartPhase.sideY : null,
      point: restartPhase.point ? cloneVector(restartPhase.point) : null,
      supportPlayerId: restartPhase.supportPlayerId ?? null,
      openingKey: restartPhase.openingKey ?? null,
      openingLabel: restartPhase.openingLabel ?? null,
    };
  }
  function applyTeamIdentities(identitySnapshot = {}) {
    ["home", "away"].forEach((teamId) => {
      const incoming = identitySnapshot[teamId] ?? teams[teamId].identity ?? {};
      const defaults = defaultTeamIdentities[teamId] ?? {};
      teams[teamId].identity = {
        attackStyle: incoming.attackStyle ?? defaults.attackStyle ?? "balanced",
        defenseStyle: incoming.defenseStyle ?? defaults.defenseStyle ?? "balanced-block",
      };
    });
  }
  function resetTeamIdentities() { applyTeamIdentities(defaultTeamIdentities); }
  function getTeamAttackStyleKey(teamId) { return teams[teamId]?.identity?.attackStyle ?? defaultTeamIdentities[teamId]?.attackStyle ?? "balanced"; }
  function getTeamDefenseStyleKey(teamId) { return teams[teamId]?.identity?.defenseStyle ?? defaultTeamIdentities[teamId]?.defenseStyle ?? "balanced-block"; }
  function getTeamAttackStyleProfile(teamId) {
    const styleKey = getTeamAttackStyleKey(teamId);
    return attackStylePresets[styleKey] ?? attackStylePresets.balanced;
  }
  function getTeamDefenseStyleProfile(teamId) {
    const styleKey = getTeamDefenseStyleKey(teamId);
    return defenseStylePresets[styleKey] ?? defenseStylePresets["balanced-block"];
  }
  function getPlayerPressureLoad(player, referencePoint = player.position) {
    const opponents = state.players.filter((candidate) => candidate.team !== player.team);
    let pressure = 0;
    opponents.forEach((opponent) => {
      const gap = distance(referencePoint, opponent.position);
      if (gap > 14) {
        return;
      }
      const zoneWeight = gap <= 4 ? 1 : gap <= 8 ? 0.72 : 0.38;
      pressure += (1 - gap / 14) * zoneWeight;
    });
    return clamp(pressure / 1.8, 0, 1);
  }
  function getNearestOpponentGap(player, referencePoint = player.position) {
    if (!player || !referencePoint) {
      return Infinity;
    }
    return state.players.reduce((nearestGap, candidate) => {
      if (candidate.team === player.team) {
        return nearestGap;
      }
      return Math.min(nearestGap, distance(referencePoint, candidate.position));
    }, Infinity);
  }
  function getPlayerDecisionContext(player) {
    const intelligenceProfile = player.intelligenceProfile ?? buildPlayerIntelligenceProfile(player);
    const sprintProfile = player.sprintProfile ?? buildPlayerSprintProfile(player);
    const pressure = getPlayerPressureLoad(player);
    const anticipationReduction =
player.reactionTime * (0.06 + intelligenceProfile.decisionSpeed * 0.1);
    const perceptionReduction =
player.reactionTime * (0.02 + intelligenceProfile.perception * 0.05);
    const tacticalReduction =
hasBallAction()
  ? player.reactionTime * 0.03 * intelligenceProfile.tacticalDiscipline
  : 0;
    const pressurePenalty =
player.reactionTime *
pressure *
(0.05 + (1 - intelligenceProfile.composure) * 0.16);
    const effectiveReactionTime = clamp(
      player.reactionTime - anticipationReduction - perceptionReduction - tacticalReduction + pressurePenalty,
      0.08,
      player.reactionTime + 0.08
    );
    const effectiveAcceleration = Math.max(
      0.01,
      player.acceleration *
sprintProfile.accelerationFactor *
(1 - pressure * (0.02 + (1 - intelligenceProfile.pressResistance) * 0.08))
    );
    const effectiveMaxSpeed = Math.max(
      0.01,
      player.maxSpeed *
sprintProfile.maxSpeedFactor *
(1 - pressure * (0.015 + (1 - intelligenceProfile.composure) * 0.05))
    );
    return {
      pressure,
      profile: intelligenceProfile,
      sprintProfile,
      reactionTime: effectiveReactionTime,
      acceleration: effectiveAcceleration,
      maxSpeed: effectiveMaxSpeed,
    };
  }

  return {
    isPitchFullscreenActive, syncPitchFullscreenButton, updatePitchFullscreenHudLayout,
    togglePitchFullscreen, hasUnsavedSimulatorWork, resetUnsavedSimulatorSession,
    isSimulatorIntroActive, resetGameSimulatorIntro, syncGameSimulatorIntroState,
    launchGameSimulatorFromIntro, pauseSimulatorForWorkspaceSwitch, canEditScenario, applyTeamFormation,
    getScaleX, getScaleY, getMetersToPixels, toCanvas, eventToPitch, logEvent, getPlayerById,
    normalizeSelectedPlayerIds, getSelectedPlayerIds, setSelectedPlayers, setSingleSelectedPlayer,
    clearSelectedPlayers, toggleSelectedPlayer, isPlayerSelected, getSelectionPreviewIds,
    getRenderedSelectedPlayerIds, isPlayerRenderedSelected, getRenderedPrimarySelectedPlayerId,
    isSelectionModifierActive, getSelectedPlayer, getBallOwner, cloneTeamIdentity, cloneTeamIdentities,
    cloneRestartPhase, applyTeamIdentities, resetTeamIdentities, getTeamAttackStyleKey,
    getTeamDefenseStyleKey, getTeamAttackStyleProfile, getTeamDefenseStyleProfile,
    getPlayerPressureLoad, getNearestOpponentGap, getPlayerDecisionContext,
  };
}
