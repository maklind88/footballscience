export function createSimulatorAnimationRuntime({
  runtime, applyNearbyBallOrientation, canvas, getHubState, platformModuleLoader,
  renderWorkspaceChrome, stepSimulation, ui, win, document, state, render,
}) {
  let simulatorAnimationRuntime = null;
  let simulatorAnimationRuntimePromise = null;
  let simulatorAnimationLoopRequested = false;
  let gameSimulatorControllersPromise = null;

  function isGameSimulatorWorkspaceActive() { return getHubState()?.activeWorkspaceId === "game-simulator"; }
  function shouldIgnoreSimulatorTextOrModifierTarget(event) { const t = event?.target, tag = t?.tagName; return Boolean(event?.metaKey || event?.ctrlKey || event?.altKey || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag) || t?.isContentEditable); }
  async function ensureGameSimulatorControllers() {
    if (runtime.gameSimulatorWorkspaceController) return;
    if (!gameSimulatorControllersPromise) {
      gameSimulatorControllersPromise = platformModuleLoader.loadModule("game-simulator.controllers", () =>
        import("./controllers.mjs")
      )
        .then(({ createSimulatorControllers }) => {
          const controllers = createSimulatorControllers({
            windowRef: win, documentRef: document, bindButtonControls: false,
            getStageElement: () => ui.pitchStage,
            getCanvasElement: () => canvas,
            getButtonElement: () => ui.pitchFullscreenButton,
            getWorkspaceElement: () => ui.gameSimulatorWorkspace,
            getIntroElement: () => ui.gameSimulatorIntro,
            getPitchStageElement: () => ui.pitchStage,
            getIsActiveWorkspace: () => isGameSimulatorWorkspaceActive(),
            getOffensiveAutopilotEnabled: () => state.offensiveAutopilot,
            getKeyboardActionMode: () => state.keyboardActionMode,
            hasActiveMetricTooltip: runtime.controls.hasActiveMetricTooltip,
            log: (message) => runtime.scenario.logEvent(message),
            onActionModeChanged: () => { runtime.controls.updateModeButtons(); render(); },
            render,
            renderWorkspaceChrome,
            syncFullscreen: runtime.scenario.syncPitchFullscreenButton,
            syncFullscreenButton: runtime.scenario.syncPitchFullscreenButton,
            updateFullscreenHudLayout: runtime.scenario.updatePitchFullscreenHudLayout,
            ensureMetricTooltipLayer: runtime.playback.ensureMetricTooltipLayer,
            positionMetricTooltip: () => runtime.playback.positionMetricTooltip(runtime.activeMetricTooltipTarget),
            resetIntro: runtime.scenario.resetGameSimulatorIntro,
            toggleSpaceAutopilotPlayback: runtime.playback.toggleSpaceAutopilotPlayback,
            executePlannedAction: runtime.playback.executePlannedAction,
            setKeyboardActionMode: runtime.playback.setKeyboardActionMode,
            clearKeyboardActionGrace: runtime.playback.clearKeyboardActionGrace,
            requestAnimationFrame: (callback) => win.requestAnimationFrame(callback),
          });
          runtime.gameSimulatorFullscreenController = controllers.fullscreenController;
          runtime.gameSimulatorKeyboardState = controllers.keyboardState; runtime.gameSimulatorWorkspaceController = controllers.workspaceController;
          controllers.controlBindings.bind();
          runtime.scenario.syncGameSimulatorIntroState();
          runtime.scenario.syncPitchFullscreenButton();
          runtime.scenario.updatePitchFullscreenHudLayout();
        })
        .catch((error) => {
          gameSimulatorControllersPromise = null;
          throw error;
        });
    }
    return gameSimulatorControllersPromise;
  }
  function queueGameSimulatorControllersLoad() { ensureGameSimulatorControllers().catch(() => {}); }
  function resetSimulatorAnimationClock() {
    runtime.lastFrame = null;
  }
  async function getSimulatorAnimationRuntime() {
    if (simulatorAnimationRuntime) {
      return simulatorAnimationRuntime;
    }
    if (!simulatorAnimationRuntimePromise) {
      simulatorAnimationRuntimePromise = platformModuleLoader.loadModule("game-simulator.runtime", () =>
        import("./runtime.mjs")
      )
        .then(({ createSimulatorAnimationLoop }) => {
          simulatorAnimationRuntime = createSimulatorAnimationLoop({
            shouldRun: () => simulatorAnimationLoopRequested && isGameSimulatorWorkspaceActive(),
            onFrame: animationFrame,
          });
          return simulatorAnimationRuntime;
        })
        .catch((error) => {
          simulatorAnimationRuntimePromise = null;
          console.error(error);
          throw error;
        });
    }
    return simulatorAnimationRuntimePromise;
  }
  function startSimulatorAnimationLoop() {
    simulatorAnimationLoopRequested = true;
    getSimulatorAnimationRuntime()
      .then((runtime) => {
        if (simulatorAnimationLoopRequested && isGameSimulatorWorkspaceActive()) {
          runtime.start();
        }
      })
      .catch(() => {});
  }
  function stopSimulatorAnimationLoop() {
    simulatorAnimationLoopRequested = false;
    simulatorAnimationRuntime?.stop();
    resetSimulatorAnimationClock();
  }
  function animationFrame(timestamp) {
    if (!isGameSimulatorWorkspaceActive()) {
      resetSimulatorAnimationClock();
      return;
    }
    if (runtime.lastFrame === null) {
      runtime.lastFrame = timestamp;
    }
    const realDt = Math.min((timestamp - runtime.lastFrame) / 1000, 0.05);
    runtime.lastFrame = timestamp;
    if (state.isRunning) {
      stepSimulation(realDt);
    }
    applyNearbyBallOrientation(realDt);
    render();
  }

  return {
    isGameSimulatorWorkspaceActive, shouldIgnoreSimulatorTextOrModifierTarget,
    ensureGameSimulatorControllers, queueGameSimulatorControllersLoad, resetSimulatorAnimationClock,
    startSimulatorAnimationLoop, stopSimulatorAnimationLoop, animationFrame,
  };
}
