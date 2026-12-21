import { createSimulatorScenarioRuntime } from "./app-runtime-scenario.mjs";
import { createSimulatorAnimationRuntime } from "./app-runtime-animation.mjs";
import { createSimulatorPlaybackRuntime } from "./app-runtime-playback.mjs";
import { createSimulatorControlsRuntime } from "./app-runtime-controls.mjs";
import { createSimulatorSetupRuntime } from "./app-runtime-setup.mjs";
import { bindSimulatorEventsRuntime } from "./app-runtime-events.mjs";
import { createGameSimulatorCanvasRenderer } from "./canvas-renderer.mjs";
import { createGameSimulatorPointerController } from "./pointer-controller.mjs";
import { createGameSimulatorAppRuntimeSequenceAdapter } from "./app-runtime-sequence-adapter.mjs";
import { createGameSimulatorSequenceEngine } from "./sequence-engine.mjs";

function noop() {}

function createStateProxy(getAppState) {
  return new Proxy({}, {
    get(_target, property) {
      return getAppState?.()?.[property];
    },
    set(_target, property, value) {
      const currentState = getAppState?.();
      if (currentState) {
        currentState[property] = value;
      }
      return true;
    },
    has(_target, property) {
      return property in (getAppState?.() ?? {});
    },
    ownKeys() {
      return Reflect.ownKeys(getAppState?.() ?? {});
    },
    getOwnPropertyDescriptor(_target, property) {
      const descriptor = Object.getOwnPropertyDescriptor(getAppState?.() ?? {}, property);
      return descriptor ? { ...descriptor, configurable: true } : undefined;
    },
    deleteProperty(_target, property) {
      const currentState = getAppState?.();
      if (currentState && property in currentState) {
        delete currentState[property];
      }
      return true;
    },
  });
}

export function createGameSimulatorAppRuntimeController(deps = {}) {
  const {
    applyAutopilotsForCurrentAction = noop,
    applyBallExecutionProfile = noop,
    applyKickoffSetup = noop,
    applyNearbyBallOrientation = noop,
    applyPhysicalProfileToPlayers = noop,
    applyDefensiveAutopilotForCurrentAction = noop,
    applyOffensiveAutopilotForCurrentAction = noop,
    applyResolvedBallProfile = noop,
    attackStylePresets = {},
    ballRadiusMeters = 0,
    buildPlayerIntelligenceProfile = noop,
    buildPlayerSprintProfile = noop,
    buildPlayerTendencyProfile = noop,
    canEditGameSimulatorWorkspace = () => false,
    cancelAutoPilotContinuation = noop,
    canvas,
    clamp = (value, min, max) => Math.max(min, Math.min(max, value)),
    clampToCircle = noop,
    clampToPitch = (point) => point,
    clearAutoPilotReceiveMomentum = noop,
    clearBallAction = noop,
    clearSecurePossession = noop,
    cloneAutoV2DecisionTriggers = noop,
    cloneDefensiveAutopilotIntents = noop,
    cloneGoalEvent = noop,
    cloneOffensiveAutopilotIntents = noop,
    cloneSecurePossession = noop,
    cloneShotPlacement = noop,
    cloneVector = (point) => ({ x: point?.x ?? 0, y: point?.y ?? 0 }),
    competitionPhysicalProfiles = {},
    computeReachDistance = noop,
    configureBallTravelProfile = noop,
    createInitialState = noop,
    createPlayer = noop,
    createTransitionPlan = noop,
    ctx,
    defaultKickoffTeamId = "home",
    defaultPhysicalProfileKey = "professional",
    defaultScenarioInfo = {},
    defaultTeamIdentities = {},
    defenseStylePresets = {},
    describeStep = noop,
    distance = noop,
    documentRef = globalThis.document,
    formatSpeed = (value) => `${Number(value || 0).toFixed(1)} m/s`,
    gameSimulatorSidebarRenderer,
    getActionOrigin = noop,
    getActionSpeed = noop,
    getEditableRadius = noop,
    getGoalDirectionSign = noop,
    getHubState = () => null,
    getPlayerBallControlPoint = noop,
    getPlayerFacingAngle = noop,
    getPlayerMagnetLabel = noop,
    getProjectedActionDuration = noop,
    getRecordedStepEndSnapshot = noop,
    getRequestedActionMode = noop,
    getSequenceFrameSnapshot = noop,
    getState = () => ({}),
    hasBallAction = () => false,
    issueBallCommand = noop,
    issuePassCommand = noop,
    lerp = noop,
    normalize = noop,
    pauseAutoPilotPlay = noop,
    persistCurrentFrameSnapshot = noop,
    pitch = {},
    planAutoPilotNextAction = noop,
    platformModuleLoader,
    playerRadiusMeters = 0,
    playerTendencyTemplates = {},
    refreshPlannedBallActionProfile = noop,
    renderWorkspaceChrome = noop,
    resolveExecutedShotTarget = noop,
    resolveRecordedStepProfile = noop,
    rotatePlayerBodyAlongMovement = noop,
    sequenceLibraryStorageKey = "football-simulator-sequence-library-v2",
    sequenceStorageKey = "football-simulator-sequence-v1",
    setBallOwner = noop,
    setDribbleCarryPathForBall = noop,
    setState = noop,
    setTeamFormationOnPlayers = noop,
    snapshotsMatch = noop,
    squadBlueprints = {},
    stepSimulation = noop,
    subtract = noop,
    teamRosterOrder = {},
    teams = {},
    ui = {},
    vec = (x, y) => ({ x, y }),
    win = globalThis,
  } = deps;
  const document = documentRef;
  const getAppState = typeof getState === "function" ? getState : () => ({});
  const setAppState = typeof setState === "function" ? setState : noop;
  const state = createStateProxy(getAppState);

  // Cross-controller callbacks run after the per-instance runtime has been wired.
  const runtime = {
    lastFrame: null,
    gameSimulatorFullscreenController: null,
    gameSimulatorKeyboardState: null,
    gameSimulatorWorkspaceController: null,
    activeMetricTooltipTarget: null,
    pinnedMetricTooltipTarget: null,
  };
  runtime.scenario = createSimulatorScenarioRuntime({
    runtime, applyKickoffSetup, applyPhysicalProfileToPlayers, attackStylePresets,
    buildPlayerIntelligenceProfile, buildPlayerSprintProfile, canEditGameSimulatorWorkspace,
    cancelAutoPilotContinuation, canvas, clamp, clampToPitch, clearBallAction, cloneVector,
    defaultKickoffTeamId, defaultScenarioInfo, defaultTeamIdentities, defenseStylePresets, distance,
    getPlayerBallControlPoint, hasBallAction, pitch, setTeamFormationOnPlayers, teamRosterOrder, teams,
    ui, vec, document, state,
  });
  const {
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
  } = runtime.scenario;
  runtime.animation = createSimulatorAnimationRuntime({
    runtime, applyNearbyBallOrientation, canvas, getHubState, platformModuleLoader,
    renderWorkspaceChrome, stepSimulation, ui, win, document, state, render,
  });
  const {
    isGameSimulatorWorkspaceActive, shouldIgnoreSimulatorTextOrModifierTarget,
    ensureGameSimulatorControllers, queueGameSimulatorControllersLoad, resetSimulatorAnimationClock,
    startSimulatorAnimationLoop, stopSimulatorAnimationLoop, animationFrame,
  } = runtime.animation;
  runtime.playback = createSimulatorPlaybackRuntime({
    runtime, applyBallExecutionProfile, applyResolvedBallProfile, clamp, cloneShotPlacement,
    cloneVector, configureBallTravelProfile, distance, getActionSpeed, hasBallAction,
    pauseAutoPilotPlay, planAutoPilotNextAction, resolveExecutedShotTarget, resolveRecordedStepProfile,
    setDribbleCarryPathForBall, ui, win, document, state, render,
  });
  const {
    executePlannedAction, pauseLiveSimulation, resumeLiveSimulation, toggleSpaceAutopilotPlayback,
    clearKeyboardActionGrace, armKeyboardActionGrace, getPointerRequestedActionMode,
    consumePointerActionMode, setKeyboardActionMode, positionMetricTooltip, ensureMetricTooltipLayer,
    showMetricTooltip, hideMetricTooltip,
  } = runtime.playback;
  runtime.controls = createSimulatorControlsRuntime({
    runtime, applyKickoffSetup, clearBallAction, defaultKickoffTeamId, defaultScenarioInfo,
    getRequestedActionMode, hasBallAction, ui, win, document, state, render,
  });
  const {
    updateModeButtons, syncDefensiveAutopilotButton, syncOffensiveAutopilotButton,
    syncAutoV2DebugButton, toggleAutoV2DebugOverlay, hasActiveMetricTooltip,
    bindGameSimulatorLateUiEvents, bindGameSimulatorSequenceUiEvents, toggleActionMode,
  } = runtime.controls;
  runtime.setup = createSimulatorSetupRuntime({
    runtime, applyAutopilotsForCurrentAction, applyKickoffSetup, applyPhysicalProfileToPlayers,
    attackStylePresets, buildPlayerTendencyProfile, competitionPhysicalProfiles, defaultKickoffTeamId,
    defaultPhysicalProfileKey, defenseStylePresets, formatSpeed, hasBallAction, playerTendencyTemplates,
    refreshPlannedBallActionProfile, teams, ui, state, render,
  });
  const {
    syncFormationControls, syncTeamIdentityControls, syncPhysicalProfileControls, syncSurfaceControls,
    syncWeatherControls, syncFirstTouchControls, syncDefensiveAggressionControls, syncBallSpeedControls,
    syncDribbleSpeedControls, updateSequenceButtons, refreshKickoffSetupIfWaitingToStart,
    updateTeamIdentity, updatePhysicalProfile, updateSelectedPlayerProfile,
  } = runtime.setup;

  var gameSimulatorSequenceEngine;
  const gameSimulatorSequenceAdapter = createGameSimulatorAppRuntimeSequenceAdapter({
    getSequenceEngine: () => gameSimulatorSequenceEngine,
    sequenceLibraryStorageKey,
    win,
  });
  runtime.sequence = gameSimulatorSequenceAdapter;
  const {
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
  } = gameSimulatorSequenceAdapter;
  gameSimulatorSequenceEngine = createGameSimulatorSequenceEngine({
    applyBallExecutionProfile: (...args) => applyBallExecutionProfile(...args),
    applyPhysicalProfileToPlayers: (...args) => applyPhysicalProfileToPlayers(...args),
    applyResolvedBallProfile: (...args) => applyResolvedBallProfile(...args),
    applyTeamIdentities: (...args) => applyTeamIdentities(...args),
    buildPlayerTendencyProfile: (...args) => buildPlayerTendencyProfile(...args),
    canEditScenario: (...args) => canEditScenario(...args),
    clamp,
    clearAutoPilotReceiveMomentum: (...args) => clearAutoPilotReceiveMomentum(...args),
    clearBallAction: (...args) => clearBallAction(...args),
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
    configureBallTravelProfile: (...args) => configureBallTravelProfile(...args),
    createInitialState,
    createPlayer: (...args) => createPlayer(...args),
    createTransitionPlan: (...args) => createTransitionPlan(...args),
    defaultScenarioInfo,
    describeStep: (...args) => describeStep(...args),
    distance,
    getActionSpeed: (...args) => getActionSpeed(...args),
    getPlayerById: (...args) => getPlayerById(...args),
    getPlayerFacingAngle,
    getRecordedStepEndSnapshot: (...args) => getRecordedStepEndSnapshot(...args),
    getSelectedPlayerIds: (...args) => getSelectedPlayerIds(...args),
    getSequenceFrameSnapshot: (...args) => getSequenceFrameSnapshot(...args),
    hasBallAction: (...args) => hasBallAction(...args),
    logEvent,
    persistCurrentFrameSnapshot,
    pitch,
    playerTendencyTemplates,
    resolveRecordedStepProfile: (...args) => resolveRecordedStepProfile(...args),
    setDribbleCarryPathForBall: (...args) => setDribbleCarryPathForBall(...args),
    setLastFrame: (nextLastFrame) => { runtime.lastFrame = nextLastFrame; },
    setSelectedPlayers: (...args) => setSelectedPlayers(...args),
    setState: setAppState,
    setTeamFormationOnPlayers: (...args) => setTeamFormationOnPlayers(...args),
    sequenceLibraryStorageKey,
    sequenceStorageKey,
    snapshotsMatch: (...args) => snapshotsMatch(...args),
    squadBlueprints,
    teams,
    ui,
    updateModeButtons: (...args) => updateModeButtons(...args),
    updateSequenceButtons: (...args) => updateSequenceButtons(...args),
    vec,
    win,
    getState: getAppState,
  });
  const gameSimulatorCanvasRenderer = createGameSimulatorCanvasRenderer({
    ballRadiusMeters,
    canvas,
    clamp,
    cloneVector,
    computeReachDistance,
    ctx,
    gameSimulatorSidebarRenderer,
    getActionOrigin,
    getActiveExampleOverlay,
    getBallOwner,
    getGoalDirectionSign,
    getMetersToPixels,
    getPlayerBallControlPoint,
    getPlayerFacingAngle,
    getPlayerMagnetLabel,
    getProjectedActionDuration,
    getRenderedPrimarySelectedPlayerId,
    hasBallAction,
    isPlayerRenderedSelected,
    lerp,
    normalize,
    pitch,
    playerRadiusMeters,
    syncBallSpeedControls,
    syncDefensiveAggressionControls,
    syncDefensiveAutopilotButton,
    syncDribbleSpeedControls,
    syncFirstTouchControls,
    syncFormationControls,
    syncOffensiveAutopilotButton,
    syncPhysicalProfileControls,
    syncSurfaceControls,
    syncTeamIdentityControls,
    syncWeatherControls,
    toCanvas,
    updatePitchFullscreenHudLayout,
    updateSequenceButtons,
    win,
    getState: getAppState,
  });
  function render() {   gameSimulatorCanvasRenderer.render(); }
  win.renderGameSimulator = render;
  const gameSimulatorPointerController = createGameSimulatorPointerController({
    canvas,
    getState: () => state,
    playerRadiusMeters,
    ballRadiusMeters,
    pitch,
    distance,
    clamp,
    cloneVector,
    normalizeSelectedPlayerIds,
    hasBallAction,
    getPlayerById,
    getPlayerBallControlPoint,
    refreshPlannedBallActionProfile,
    getPointerRequestedActionMode,
    issuePassCommand,
    issueBallCommand,
    consumePointerActionMode,
    clearBallAction,
    logEvent,
    isSelectionModifierActive,
    toggleSelectedPlayer,
    isPlayerSelected,
    setSingleSelectedPlayer,
    setSelectedPlayers,
    getSelectedPlayerIds,
    getActionOrigin,
    getEditableRadius,
    eventToPitch,
    clampToPitch,
    subtract,
    clampToCircle,
    rotatePlayerBodyAlongMovement,
    clearSecurePossession,
    markSimulatorDirty,
    clearSelectedPlayers,
    render,
  });

  bindSimulatorEventsRuntime({
    runtime, applyDefensiveAutopilotForCurrentAction, applyOffensiveAutopilotForCurrentAction,
    cancelAutoPilotContinuation, clearBallAction, createInitialState, defaultScenarioInfo,
    hasBallAction, pauseAutoPilotPlay, refreshPlannedBallActionProfile, setBallOwner, ui, setAppState,
    state, render,
  });

  return Object.freeze({
    applyTeamFormation, applyTeamIdentities, applySnapshot, applyCommittedSnapshot, animationFrame, armKeyboardActionGrace,
    bindGameSimulatorLateUiEvents, bindGameSimulatorSequenceUiEvents, buildSnapshotFromFormations, canEditScenario, cancelSequenceAdvance, captureSnapshot, clearKeyboardActionGrace,
    clearSelectedPlayers, cloneRestartPhase, cloneScenarioInfo, cloneSequenceStep, cloneSnapshot, cloneTeamIdentities,
    cloneTeamIdentity, consumePointerActionMode, createCommittedSnapshotFromCurrentState, createLowBlockPressExample,
    createStepThumbnail, downloadSequence, ensureGameSimulatorControllers, eventToPitch, executePlannedAction,
    finishSequencePlayback, getActiveExampleOverlay, getBallOwner, getMetersToPixels, getNearestOpponentGap,
    getPlayerById, getPlayerDecisionContext, getPlayerPressureLoad, getPointerRequestedActionMode,
    getRenderedPrimarySelectedPlayerId, getRenderedSelectedPlayerIds, getSavedSequenceById, getScaleX, getScaleY,
    getSelectedPlayer, getSelectedPlayerIds, getSelectionPreviewIds, getTeamAttackStyleKey, getTeamAttackStyleProfile,
    getTeamDefenseStyleKey, getTeamDefenseStyleProfile, goToSequenceFrame, hasUnsavedSimulatorWork,
    isGameSimulatorWorkspaceActive, isPitchFullscreenActive, isPlayerRenderedSelected, isPlayerSelected, isSelectionModifierActive,
    isSimulatorIntroActive, launchGameSimulatorFromIntro, loadLowBlockPressExample, loadSavedSequenceEntry, loadSequenceData,
    loadSequenceFromLocal, logEvent, markSequenceDirty, markSimulatorDirty, markSimulatorSaved, normalizeSelectedPlayerIds,
    ensureMetricTooltipLayer, hideMetricTooltip, hasActiveMetricTooltip, positionMetricTooltip, showMetricTooltip,
    pauseLiveSimulation, pauseSimulatorForWorkspaceSwitch, pointerController: gameSimulatorPointerController, queueGameSimulatorControllersLoad,
    queueNextSequenceStep, readSavedSequenceLibrary, removeSavedSequenceEntry, render, resetGameSimulatorIntro,
    resetSimulatorAnimationClock, resetTeamIdentities, resetUnsavedSimulatorSession, resumeLiveSimulation, sanitizeFileName,
    saveSequenceToLocal, serializeSequence, setKeyboardActionMode, setSelectedPlayers, setSingleSelectedPlayer,
    refreshKickoffSetupIfWaitingToStart, syncAutoV2DebugButton, syncBallSpeedControls, syncDefensiveAggressionControls,
    syncDefensiveAutopilotButton, syncDribbleSpeedControls, syncFirstTouchControls, syncFormationControls,
    syncOffensiveAutopilotButton, syncPhysicalProfileControls, syncSurfaceControls, syncTeamIdentityControls,
    syncWeatherControls, toggleActionMode, toggleAutoV2DebugOverlay, updateModeButtons, updatePhysicalProfile,
    updateSelectedPlayerProfile, updateSequenceButtons, updateTeamIdentity,
    shouldIgnoreSimulatorTextOrModifierTarget, startRecordedAction, startSequencePlayback, startSequenceStep, startSimulatorAnimationLoop,
    stopSequencePlayback, stopSimulatorAnimationLoop, syncGameSimulatorIntroState, syncPitchFullscreenButton, toCanvas,
    togglePitchFullscreen, toggleSelectedPlayer, toggleSpaceAutopilotPlayback, updatePitchFullscreenHudLayout,
    withSnapshotOverrides, writeSavedSequenceLibrary,
  });
}
