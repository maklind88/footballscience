import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createGameSimulatorAppRuntimeController, createGameSimulatorRuntimeEntry } from "../src/modules/game-simulator/index.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

function readProjectFile(path) {
  return readFileSync(resolve(root, path), "utf8");
}

test("game simulator app runtime controller owns simulator runtime wiring", () => {
  const app = readProjectFile("app-runtime.js");
  const controller = [
    readProjectFile("src/modules/game-simulator/app-runtime-controller.mjs"),
    readProjectFile("src/modules/game-simulator/app-runtime-scenario.mjs"),
    readProjectFile("src/modules/game-simulator/app-runtime-animation.mjs"),
    readProjectFile("src/modules/game-simulator/app-runtime-playback.mjs"),
    readProjectFile("src/modules/game-simulator/app-runtime-controls.mjs"),
    readProjectFile("src/modules/game-simulator/app-runtime-setup.mjs"),
    readProjectFile("src/modules/game-simulator/app-runtime-events.mjs"),
  ].join("\n");
  const facade = readProjectFile("src/modules/game-simulator/runtime-facade.mjs");
  const lazyBridge = readProjectFile("src/modules/game-simulator/lazy-runtime-bridge.mjs");
  const runtimeEntry = readProjectFile("src/modules/game-simulator/runtime-entry.mjs");

  expect(typeof createGameSimulatorAppRuntimeController).toBe("function");
  expect(app).toContain("createGameSimulatorLazyRuntimeBridge({");
  expect(app).not.toContain('import(platformModuleLoader.versionedHref("./src/modules/game-simulator/runtime-entry.mjs"))');
  expect(app).not.toContain("function ensureGameSimulatorRuntime()");
  expect(app).not.toContain("function invokeGameSimulatorRuntime");
  expect(lazyBridge).toContain('import(platformModuleLoader.versionedHref("/src/modules/game-simulator/runtime-entry.mjs"))');
  expect(lazyBridge).toContain("ensureGameSimulatorRuntime: ensureRuntime");
  expect(lazyBridge).toContain("function invokeRuntime");
  expect(app).not.toContain('from "./src/modules/game-simulator/app-runtime-controller.mjs"');
  expect(runtimeEntry).toContain("createGameSimulatorAppRuntimeController({");
  expect(runtimeEntry).toContain("createGameSimulatorRuntimeFacade({");
  expect(runtimeEntry).toContain("function invokeGameSimulatorAppRuntime");
  expect(app).not.toContain("function executePlannedAction(...args)");
  expect(facade).toContain('"executePlannedAction"');
  expect(app).not.toContain("const gameSimulatorCanvasRenderer = createGameSimulatorCanvasRenderer");
  expect(app).not.toContain("const gameSimulatorPointerController = createGameSimulatorPointerController");
  expect(controller).toContain('from "./app-runtime-sequence-adapter.mjs"');
  expect(controller).toContain("createGameSimulatorAppRuntimeSequenceAdapter");
  expect(controller).toContain("createGameSimulatorSequenceEngine");
  expect(controller).toContain("createGameSimulatorCanvasRenderer");
  expect(controller).toContain("createGameSimulatorPointerController");
  expect(controller).not.toContain("function invokeGameSimulatorSequenceEngine");
  expect(controller).toContain("function executePlannedAction()");
  expect(controller).toContain("function pauseSimulatorForWorkspaceSwitch()");
  expect(controller).toContain("hasActiveMetricTooltip, positionMetricTooltip");
  expect(controller).toContain("function createStateProxy(getAppState)");
  expect(controller).toContain('import("./controllers.mjs")');
  expect(controller).toContain('import("./runtime.mjs")');
  expect(controller).toContain('getHubState()?.activeWorkspaceId === "game-simulator"');
});

function createRuntime() {
  const ui = new Proxy({}, {
    get(elements, key) {
      const classes = new Set();
      return elements[key] ??= {
        addEventListener(type, handler) { this[type] = handler; },
        appendChild(child) { child.parentElement = this; },
        querySelectorAll: () => [],
        closest: () => null,
        setAttribute() {},
        style: { removeProperty() {}, setProperty() {} },
        classList: {
          add: value => classes.add(value),
          remove: value => classes.delete(value),
          contains: value => classes.has(value),
          toggle() {},
        },
        dataset: {},
      };
    },
  });
  const context = new Proxy({ measureText: () => ({ width: 10 }) }, {
    get: (target, key) => target[key] ?? (() => {}),
  });
  const canvas = { width: 840, height: 544, getContext: () => context, addEventListener() {} };
  const documentRef = {
    body: ui.body,
    getElementById: id => id === "pitchCanvas" ? canvas : ui[id],
    querySelector: () => ui.node,
    documentElement: ui.node,
    addEventListener() {},
  };
  const runtime = createGameSimulatorRuntimeEntry({
    ui,
    documentRef,
    canEditGameSimulatorWorkspace: () => true,
    getHubState: () => ({ activeWorkspaceId: "game-simulator" }),
    platformModuleLoader: { loadModule: (_id, load) => load() },
    win: { document: documentRef, addEventListener() {}, requestAnimationFrame: callback => callback(), clearTimeout, setTimeout },
  });
  runtime.initialize();
  return { runtime, ui, documentRef };
}

test("simulator reset replaces shared state and keeps the controls bound to the new session", () => {
  const { runtime, ui } = createRuntime();
  runtime.loadLowBlockPressExample();
  const oldState = runtime.getState();
  expect(oldState.sequence.steps.length).toBeGreaterThan(0);

  ui.resetButton.click();
  const next = runtime.getState();
  expect(next).not.toBe(oldState);
  expect(next.sequence.steps).toEqual([]);
  expect(next.restartPhase.type).toBe("kickoff");
  expect(ui.sequenceStepLabel.textContent).toBe("Start");
  expect(ui.ballSpeed.value).toBe(String(next.ball.manualSpeed));
  expect(ui.dribbleSpeed.value).toBe(String(next.dribbleSpeed));
  expect(ui.firstTouchSelect.value).toBe(next.firstTouchMode);
  expect(ui.defensiveAggressionSelect.value).toBe(next.defensiveAggressionPreset);
  ui.playbackSpeed.input({ target: { value: "2" } });
  expect(next.playbackSpeed).toBe(2);
  expect(oldState.playbackSpeed).toBe(1);
});

test("simulator saves a changed frame and restores it when stepping back", () => {
  const { runtime } = createRuntime();
  runtime.loadLowBlockPressExample();
  const { players, sequence } = runtime.getState();
  const player = players[0];
  player.position.x += 0.75;
  const position = { ...player.position };
  const saved = runtime.serializeSequence();
  expect(saved.steps[0].beforeSnapshot.players[0].position).toEqual(position);
  runtime.goToSequenceFrame(0);
  expect(sequence.currentFrameIndex).toBe(0);
  runtime.goToSequenceFrame(-1);
  expect(runtime.getState().players[0].position).toEqual(position);
});

test("simulator applies a completed action snapshot through the engine boundary", () => {
  const { runtime } = createRuntime();
  const snapshot = runtime.captureSnapshot();
  snapshot.players[0].position.x += 1;
  runtime.applyCommittedSnapshot(snapshot);
  expect(runtime.getState().players[0].position).toEqual(snapshot.players[0].position);
});

test("simulator moves the tooltip into and out of fullscreen", () => {
  const { runtime, ui, documentRef } = createRuntime();
  documentRef.fullscreenElement = ui.pitchStage;
  runtime.ensureMetricTooltipLayer();
  expect(ui.metricTooltip.parentElement).toBe(ui.pitchStage);
  documentRef.fullscreenElement = null;
  runtime.ensureMetricTooltipLayer();
  expect(ui.metricTooltip.parentElement).toBe(documentRef.body);
});

test("simulator launch and pause preserve unsaved steps while switching workspaces", async () => {
  const { runtime, ui } = createRuntime();
  runtime.syncGameSimulatorIntroState();
  expect(runtime.isSimulatorIntroActive()).toBe(true);
  await runtime.launchGameSimulatorFromIntro();
  expect(runtime.isSimulatorIntroActive()).toBe(false);
  expect(runtime.isPitchFullscreenActive()).toBe(false);
  expect(ui.pitchFullscreenButton.textContent).toBe("Fullscreen");

  runtime.loadLowBlockPressExample();
  runtime.markSequenceDirty();
  const state = runtime.getState();
  const stepCount = state.sequence.steps.length;
  state.isRunning = true;
  runtime.pauseSimulatorForWorkspaceSwitch();
  expect(state.isRunning).toBe(false);
  expect(runtime.hasUnsavedSimulatorWork()).toBe(true);
  expect(state.sequence.steps).toHaveLength(stepCount);

  runtime.resetUnsavedSimulatorSession();
  expect(runtime.hasUnsavedSimulatorWork()).toBe(false);
  expect(state.sequence.steps).toHaveLength(0);
});

test("separate simulator instances keep their session state and controls independent", () => {
  const left = createRuntime();
  const right = createRuntime();
  left.runtime.loadLowBlockPressExample();
  left.runtime.markSequenceDirty();
  const leftState = left.runtime.getState();
  const steps = leftState.sequence.steps.length;
  expect(steps).toBeGreaterThan(0);

  right.ui.resetButton.click();
  expect(right.runtime.getState().sequence.steps).toEqual([]);
  expect(left.runtime.getState()).toBe(leftState);
  expect(leftState.sequence.steps).toHaveLength(steps);
  expect(left.runtime.hasUnsavedSimulatorWork()).toBe(true);

  left.documentRef.fullscreenElement = left.ui.pitchStage;
  left.runtime.ensureMetricTooltipLayer();
  right.runtime.ensureMetricTooltipLayer();
  expect(left.ui.metricTooltip.parentElement).toBe(left.ui.pitchStage);
  expect(right.ui.metricTooltip.parentElement).toBe(right.documentRef.body);
});
