import { createSequenceSnapshots } from "./sequence-snapshots.mjs";
import { createSequenceLowBlockExample } from "./sequence-low-block-example.mjs";
import { createSequenceLocalLibrary } from "./sequence-local-library.mjs";
import { createSequenceFileActions } from "./sequence-file-actions.mjs";
import { createGameSimulatorEngineStateProxy } from "./engine-state-proxy.mjs";

export function createGameSimulatorSequenceEngine(deps = {}) {
  const {
    applyBallExecutionProfile,
    applyPhysicalProfileToPlayers,
    applyResolvedBallProfile,
    applyTeamIdentities,
    buildPlayerTendencyProfile,
    canEditScenario,
    clamp,
    clearAutoPilotReceiveMomentum,
    clearBallAction,
    cloneAutoV2DecisionTriggers,
    cloneDefensiveAutopilotIntents,
    cloneGoalEvent,
    cloneOffensiveAutopilotIntents,
    cloneRestartPhase,
    cloneSecurePossession,
    cloneShotPlacement,
    cloneTeamIdentities,
    cloneTeamIdentity,
    cloneVector,
    competitionPhysicalProfiles,
    configureBallTravelProfile,
    createInitialState,
    createPlayer,
    createTransitionPlan,
    defaultScenarioInfo,
    describeStep,
    distance,
    getActionSpeed,
    getPlayerById,
    getPlayerFacingAngle,
    getRecordedStepEndSnapshot,
    getSelectedPlayerIds,
    getSequenceFrameSnapshot,
    hasBallAction,
    logEvent,
    persistCurrentFrameSnapshot,
    pitch,
    playerTendencyTemplates,
    resolveRecordedStepProfile,
    setDribbleCarryPathForBall,
    setLastFrame,
    setSelectedPlayers,
    setState,
    setTeamFormationOnPlayers,
    sequenceLibraryStorageKey,
    sequenceStorageKey,
    snapshotsMatch,
    squadBlueprints,
    teams,
    ui,
    updateModeButtons,
    updateSequenceButtons,
    vec,
    win,
    getState,
    documentRef = globalThis.document,
    URLRef = globalThis.URL,
    BlobRef = globalThis.Blob,
  } = deps;
  const state = createGameSimulatorEngineStateProxy(getState);

  const {
    captureSnapshot, applySnapshot, cloneSnapshot, cloneSequenceStep, buildSnapshotFromFormations,
    withSnapshotOverrides,
  } = createSequenceSnapshots({
    applyPhysicalProfileToPlayers, applyTeamIdentities, buildPlayerTendencyProfile,
    clearAutoPilotReceiveMomentum, cloneAutoV2DecisionTriggers, cloneDefensiveAutopilotIntents,
    cloneGoalEvent, cloneOffensiveAutopilotIntents, cloneRestartPhase, cloneSecurePossession,
    cloneShotPlacement, cloneTeamIdentities, cloneTeamIdentity, cloneVector,
    competitionPhysicalProfiles, createPlayer, getPlayerFacingAngle, getSelectedPlayerIds,
    playerTendencyTemplates, setSelectedPlayers, setTeamFormationOnPlayers, squadBlueprints, teams,
    state,
  });

  const { createLowBlockPressExample, loadLowBlockPressExample } = createSequenceLowBlockExample({
    clearBallAction, createInitialState, logEvent, setLastFrame, setState, ui, updateModeButtons,
    updateSequenceButtons, vec, state, applySnapshot, cloneSnapshot, buildSnapshotFromFormations,
    withSnapshotOverrides, cancelSequenceAdvance,
  });

  const {
    cloneScenarioInfo, markSimulatorDirty, markSequenceDirty, markSimulatorSaved,
    readSavedSequenceLibrary, writeSavedSequenceLibrary, sanitizeFileName,
  } = createSequenceLocalLibrary({
    defaultScenarioInfo, logEvent, sequenceLibraryStorageKey, sequenceStorageKey, win, state,
  });

  function goToSequenceFrame(frameIndex) {
    if (!canEditScenario()) {
      return;
    }
    if (hasBallAction() || state.draftStep) {
      logEvent("Finish or clear the current action before switching steps.");
      return;
    }
    const maxFrameIndex = state.sequence.steps.length - 1;
    const nextFrameIndex = clamp(frameIndex, -1, maxFrameIndex);
    if (state.sequence.steps.length) {
      persistCurrentFrameSnapshot(captureSnapshot());
    }
    clearBallAction();
    applySnapshot(getSequenceFrameSnapshot(nextFrameIndex));
    state.sequence.currentFrameIndex = nextFrameIndex;
    state.time = 0;
    ui.playPauseButton.textContent = "Start";
  }
  function cancelSequenceAdvance() {
    if (state.sequence.playbackTimeoutId !== null) {
      win.clearTimeout(state.sequence.playbackTimeoutId);
      state.sequence.playbackTimeoutId = null;
    }
  }
  function stopSequencePlayback(shouldLog = true) {
    const restoreFrameIndex = clamp(
      state.sequence.currentFrameIndex,
      -1,
      state.sequence.steps.length - 1
    );
    cancelSequenceAdvance();
    state.sequence.isPlaying = false;
    state.sequence.playbackIndex = -1;
    state.sequence.phase = null;
    state.sequence.transition = null;
    state.sequence.actionTargets = null;
    clearBallAction();
    if (state.sequence.steps.length) {
      applySnapshot(getSequenceFrameSnapshot(restoreFrameIndex));
      state.sequence.currentFrameIndex = restoreFrameIndex;
    }
    state.isRunning = false;
    state.time = 0;
    ui.playPauseButton.textContent = "Start";
    updateSequenceButtons();
    if (shouldLog) {
      logEvent("Sequence playback stopped.");
    }
  }
  function finishSequencePlayback() {
    cancelSequenceAdvance();
    state.sequence.isPlaying = false;
    state.sequence.currentFrameIndex = state.sequence.steps.length - 1;
    state.sequence.playbackIndex = -1;
    state.sequence.phase = null;
    state.sequence.transition = null;
    state.sequence.actionTargets = null;
    state.isRunning = false;
    state.time = 0;
    ui.playPauseButton.textContent = "Start";
    updateSequenceButtons();
    logEvent("Sequence playback is complete.");
  }
  function queueNextSequenceStep() {
    const nextIndex = state.sequence.playbackIndex + 1;
    if (nextIndex >= state.sequence.steps.length) {
      finishSequencePlayback();
      return;
    }
    cancelSequenceAdvance();
    state.sequence.playbackTimeoutId = win.setTimeout(() => {
      state.sequence.playbackTimeoutId = null;
      startSequenceStep(nextIndex);
    }, 16);
  }
  function startRecordedAction(step) {
    applySnapshot(step.beforeSnapshot);
    state.ballSpeedMode = step.speedMode ?? state.ballSpeedMode;
    const resolvedProfile = resolveRecordedStepProfile(step);
    state.sequence.phase = "action";
    state.sequence.transition = null;
    state.sequence.actionTargets = new Map(
      getRecordedStepEndSnapshot(step).players.map((player) => [
        player.id,
        cloneVector(player.position),
      ])
    );
    if (step.actionType === "dribble") {
      state.dribbleSpeed = step.speed;
      ui.dribbleSpeed.value = String(step.speed);
      ui.dribbleSpeedLabel.textContent = `${step.speed.toFixed(1)} m/s`;
      applyResolvedBallProfile(resolvedProfile);
      state.ball.ownerPlayerId = step.carrierPlayerId;
      state.ball.position = cloneVector(step.beforeSnapshot.ball.position);
      state.ball.startPosition = cloneVector(step.beforeSnapshot.ball.position);
      state.ball.target = cloneVector(step.target);
      state.ball.inTransit = true;
      state.ball.elapsedTravelTime = 0;
      state.ball.actionType = "dribble";
      state.ball.initiatorPlayerId = step.carrierPlayerId ?? null;
      state.ball.carrierPlayerId = step.carrierPlayerId;
      state.ball.receiverPlayerId = null;
      applyBallExecutionProfile("dribble", getPlayerById(step.carrierPlayerId), step.target, resolvedProfile);
      configureBallTravelProfile(
        "dribble",
        distance(state.ball.startPosition, state.ball.target),
        getActionSpeed(),
        resolvedProfile
      );
      {
        const carrier = getPlayerById(step.carrierPlayerId);
        if (carrier) {
          setDribbleCarryPathForBall(carrier, carrier.position, state.ball.target);
        }
      }
    } else if (step.actionType === "recovery") {
      applyResolvedBallProfile(resolvedProfile);
      state.ball.speed = step.speed;
      state.ball.position = cloneVector(step.beforeSnapshot.ball.position);
      state.ball.startPosition = cloneVector(step.beforeSnapshot.ball.position);
      state.ball.target = cloneVector(step.target);
      state.ball.inTransit = true;
      state.ball.elapsedTravelTime = 0;
      state.ball.actionType = "recovery";
      state.ball.initiatorPlayerId = step.carrierPlayerId ?? null;
      state.ball.carrierPlayerId = step.carrierPlayerId ?? null;
      state.ball.receiverPlayerId = null;
      state.ball.ownerPlayerId = null;
      state.ball.recoveryDuration = Math.max(step.recoveryDuration ?? 0, 0.35);
      state.ball.currentSpeed = 0;
      state.ball.launchSpeed = 0;
      state.ball.finalSpeed = 0;
      state.ball.deceleration = 0;
      state.ball.trackDistanceTotal = 0;
      state.ball.trackDistanceCovered = 0;
    } else {
      state.ball.speed = step.speed;
      if (step.actionType === "pass") {
        state.firstTouchMode = step.firstTouchMode ?? state.firstTouchMode;
      }
      if (step.speedMode === "manual") {
        state.ball.manualSpeed = step.speed;
      }
      applyResolvedBallProfile(resolvedProfile);
      state.ball.position = cloneVector(step.beforeSnapshot.ball.position);
      state.ball.startPosition = cloneVector(step.beforeSnapshot.ball.position);
      state.ball.target = cloneVector(step.target);
      state.ball.inTransit = true;
      state.ball.elapsedTravelTime = 0;
      state.ball.actionType = step.actionType;
      state.ball.initiatorPlayerId = step.beforeSnapshot.ball.ownerPlayerId ?? null;
      state.ball.carrierPlayerId = null;
      state.ball.receiverPlayerId = step.actionType === "pass" ? step.receiverPlayerId ?? null : null;
      state.ball.firstTouchMode = step.actionType === "pass" ? step.firstTouchMode ?? "auto" : null;
      state.ball.ownerPlayerId = null;
      applyBallExecutionProfile(step.actionType, getPlayerById(step.beforeSnapshot.ball.ownerPlayerId), step.target, resolvedProfile);
      configureBallTravelProfile(
        step.actionType,
        distance(state.ball.startPosition, state.ball.target),
        getActionSpeed(),
        resolvedProfile
      );
    }
    state.players.forEach((player) => {
      player.actionOrigin = cloneVector(player.position);
    });
    state.isRunning = true;
    ui.playPauseButton.textContent = "Pause";
  }
  const {
    createCommittedSnapshotFromCurrentState, applyCommittedSnapshot, serializeSequence,
    loadSequenceData, saveSequenceToLocal, loadSequenceFromLocal, downloadSequence, createStepThumbnail,
  } = createSequenceFileActions({
    clearBallAction, cloneVector, defaultScenarioInfo, distance, hasBallAction, logEvent,
    persistCurrentFrameSnapshot, pitch, sequenceStorageKey, squadBlueprints, teams, ui,
    updateSequenceButtons, win, documentRef, URLRef, BlobRef, state, captureSnapshot, applySnapshot,
    cloneSnapshot, cloneSequenceStep, cloneScenarioInfo, markSimulatorSaved, writeSavedSequenceLibrary,
    sanitizeFileName,
  });

  function startSequenceStep(index) {
    if (!state.sequence.isPlaying) {
      return;
    }
    const step = state.sequence.steps[index];
    if (!step) {
      finishSequencePlayback();
      return;
    }
    state.sequence.playbackIndex = index;
    if (index > 0 && !snapshotsMatch(captureSnapshot(), step.beforeSnapshot)) {
      const transitionPlan = createTransitionPlan(captureSnapshot(), step.beforeSnapshot);
      if (step.beforeSnapshot.formations) {
        teams.home.formation = step.beforeSnapshot.formations.home ?? teams.home.formation;
        teams.away.formation = step.beforeSnapshot.formations.away ?? teams.away.formation;
      }
      if (transitionPlan.duration > 0.02) {
        clearBallAction();
        state.sequence.phase = "transition";
        state.sequence.transition = transitionPlan;
        state.isRunning = true;
        ui.playPauseButton.textContent = "Pause";
        logEvent(`Transitioning into step ${index + 1}.`);
        return;
      }
      applySnapshot(step.beforeSnapshot);
    }
    startRecordedAction(step);
    const description = describeStep(step, index);
    logEvent(`Playing ${description.title.toLowerCase()}.`);
  }
  function startSequencePlayback() {
    if (!state.sequence.steps.length) {
      logEvent("There is no sequence to play yet.");
      return;
    }
    if (hasBallAction() || state.draftStep) {
      logEvent("Finish or clear the current action before starting sequence playback.");
      return;
    }
    const startIndex = state.sequence.currentFrameIndex < 0
      ? 0
      : state.sequence.currentFrameIndex;
    persistCurrentFrameSnapshot(captureSnapshot());
    cancelSequenceAdvance();
    state.sequence.isPlaying = true;
    state.sequence.playbackIndex = -1;
    state.sequence.phase = null;
    state.sequence.transition = null;
    state.sequence.actionTargets = null;
    state.time = 0;
    ui.playPauseButton.textContent = "Pause";
    updateSequenceButtons();
    startSequenceStep(startIndex);
  }
  function getActiveExampleOverlay() {
    if (!state.example?.overlaySteps?.length) {
      return null;
    }
    if (state.sequence.isPlaying && state.sequence.playbackIndex >= 0) {
      return (
        state.example.overlaySteps[state.sequence.playbackIndex] ??
  state.example.overlaySteps[state.example.overlaySteps.length - 1]
      );
    }
    return state.example.overlaySteps[0];
  }
  function getSavedSequenceById(sequenceId) {
    return state.savedSequences.find((entry) => entry.id === sequenceId) ?? null;
  }
  function loadSavedSequenceEntry(sequenceId) {
    const entry = getSavedSequenceById(sequenceId);
    if (!entry) {
      logEvent("The saved sequence could not be found.");
      return;
    }
    if (loadSequenceData(entry.sequence)) {
      logEvent(`Sequence "${entry.name}" loaded.`);
    } else {
      logEvent(`Sequence "${entry.name}" could not be read.`);
    }
  }
  function removeSavedSequenceEntry(sequenceId) {
    const entry = getSavedSequenceById(sequenceId);
    if (!entry) {
      return;
    }
    writeSavedSequenceLibrary(
      state.savedSequences.filter((candidate) => candidate.id !== sequenceId)
    );
    logEvent(`Sequence "${entry.name}" was removed from local storage.`);
  }

  return {
    captureSnapshot,
    applySnapshot,
    cloneSnapshot,
    cloneSequenceStep,
    buildSnapshotFromFormations,
    withSnapshotOverrides,
    createLowBlockPressExample,
    loadLowBlockPressExample,
    cloneScenarioInfo,
    markSimulatorDirty,
    markSequenceDirty,
    markSimulatorSaved,
    readSavedSequenceLibrary,
    writeSavedSequenceLibrary,
    sanitizeFileName,
    goToSequenceFrame,
    cancelSequenceAdvance,
    stopSequencePlayback,
    finishSequencePlayback,
    queueNextSequenceStep,
    startRecordedAction,
    createCommittedSnapshotFromCurrentState,
    applyCommittedSnapshot,
    serializeSequence,
    loadSequenceData,
    saveSequenceToLocal,
    loadSequenceFromLocal,
    downloadSequence,
    createStepThumbnail,
    startSequenceStep,
    startSequencePlayback,
    getActiveExampleOverlay,
    getSavedSequenceById,
    loadSavedSequenceEntry,
    removeSavedSequenceEntry,
  };
}
