import { readSessionPlannerSource } from "./helpers/session-planner-source.mjs";
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createSessionPlannerLeaderboardAwardAction,
  createSessionPlannerTacticalController,
  createSessionPlannerTacticalHelpers,
  createSessionPlannerWorkspaceController,
  sessionPlannerRuntimeDelegateMethodNames,
} from "../src/modules/session-planner/index.mjs";
import { createSessionPlannerMedicalAvailabilitySelectors } from "../src/modules/session-planner/session-planner-medical-availability-selectors.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

function readProjectFile(path) {
  return readFileSync(resolve(root, path), "utf8");
}

function createWorkspaceNavigationHarness(options = {}) {
  const calls = [];
  const state = {
    selectedDate: "2026-05-01",
    sessions: {
      "2026-05-01": {
        id: "session-2026-05-01",
        date: "2026-05-01",
        title: "Training",
        selectedBlockId: "block-1",
        blocks: [
          {
            id: "block-1",
            title: "Warm-up",
            phase: ["Build-up"],
            libraryExerciseId: "exercise-1",
            postSessionNotes: "Review",
            fieldUpdatedAt: {},
          },
          { id: "block-2", title: "Game", phase: ["Pressing"], fieldUpdatedAt: {} },
        ],
      },
    },
  };
  const local = {
    sessionPlannerState: state,
    sessionPlannerPlayerBoardSelectedPlayerIds: [],
  };
  const workspaceElement = {
    innerHTML: "",
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const noop = () => {};
  const valuesEqual = (previousValue, nextValue) => {
    if (Object.is(previousValue, nextValue)) return true;
    try {
      return JSON.stringify(previousValue) === JSON.stringify(nextValue);
    } catch {
      return false;
    }
  };
  const deps = new Proxy({
    areSessionPlannerBlockFieldValuesEqual: valuesEqual,
    assignSessionPlannerBlockFieldValue: (block, field, rawValue) => {
      if (!block || !(field in block)) return false;
      block[field] = Array.isArray(rawValue) ? [...rawValue] : rawValue;
      return true;
    },
    canEditSessionPlanner: () => options.canEdit ?? false,
    clamp: (value, min, max) => Math.min(max, Math.max(min, Number(value))),
    createSessionPlannerDefaultState: () => state,
    createSessionPlannerEmptySession: (dateValue) => ({
      id: `session-${dateValue}`,
      date: dateValue,
      title: "Session",
      selectedBlockId: "",
      blocks: [],
    }),
    ensurePeriodizationState: noop,
    getDashboardSessionTotalMinutes: () => 0,
    getLocalState: () => local,
    getPeriodizationDay: () => ({ matchDay: 0 }),
    getPeriodizationMatchDayLabel: () => "",
    getScheduledSessionTitleForDate: () => "",
    getSessionPlannerExerciseLibrary: () => [{ id: "exercise-1", reviewNotes: [] }],
    getSessionPlannerExerciseReviewNotes: (exercise) => exercise.reviewNotes || [],
    cloneSessionPlannerLibraryExercise: (exercise) => JSON.parse(JSON.stringify(exercise)),
    createSessionPlannerReviewNoteId: () => "review-1",
    createSessionPlannerReviewNoteFromBlock: (block) => ({
      id: "review-1",
      notes: block.postSessionNotes,
      sessionDate: state.selectedDate,
      blockId: block.id,
    }),
    getSessionPlannerLibraryNow: () => "2026-05-01T12:00:00.000Z",
    getSessionPlannerLibraryUserId: () => "coach-1",
    getSessionPlannerPeriodizationBridge: () => ({
      close: () => calls.push("periodization-close"),
    }),
    isCurrentPlatformUserAdmin: () => false,
    markSessionPlannerBlockFieldsUpdated: (_block, fields) => calls.push(["marked", fields]),
    parseScheduleDateValue: (dateValue) => new Date(`${dateValue}T12:00:00.000Z`),
    readSessionPlannerState: () => state,
    renderSessionPlannerToast: noop,
    sessionPlannerMedicalAvailabilitySelectors: createSessionPlannerMedicalAvailabilitySelectors({
      getMedicalAvailabilityItems: (dateValue) => {
        calls.push(["availability", dateValue]);
        return [];
      },
    }),
    sessionPlannerWorkspaceRenderer: { renderWorkspace: () => "" },
    setSessionPlannerExerciseLibrary: () => calls.push("library-set"),
    setLocalState: (patch) => Object.assign(local, patch),
    syncSessionPlannerBoardHistoryBaseline: (type, block) => calls.push(["baseline", type, block?.id || ""]),
    ui: { sessionPlannerWorkspace: workspaceElement },
    win: {
      requestAnimationFrame: (callback) => callback(),
    },
    writeSessionPlannerState: () => {
      calls.push("write");
      return true;
    },
    writeSessionPlannerExerciseLibraryToStorage: (library) => {
      calls.push("library-write");
      return { saved: true, exercises: library };
    },
    ...options.deps,
  }, {
    get(target, property) {
      return Reflect.has(target, property) ? target[property] : noop;
    },
  });

  return {
    calls,
    controller: createSessionPlannerWorkspaceController(deps),
    local,
    state,
  };
}

test("Session Planner workspace controller owns workspace UI flow without owning the save pipeline", () => {
  const app = readProjectFile("app-runtime.js");
  const accessors = readProjectFile("src/modules/session-planner/session-planner-runtime-accessors.mjs");
  const appRuntimeComposer = readProjectFile("src/modules/session-planner/session-planner-app-runtime-composer.mjs");
  const workspaceComposer = readProjectFile("src/core/workspace-runtime-composer.mjs");
  const composer = readProjectFile("src/modules/session-planner/session-planner-runtime-service-composer.mjs");
  const runtimeService = readProjectFile("src/modules/session-planner/session-planner-runtime-service.mjs");
  const controller = readSessionPlannerSource("workspace-controller");
  const delegates = readProjectFile("src/modules/session-planner/session-planner-runtime-delegates.mjs");

  expect(typeof createSessionPlannerWorkspaceController).toBe("function");
  expect(app).toContain("createWorkspaceRuntimeComposition({");
  expect(app).not.toContain("createSessionPlannerRuntimeServiceComposition({");
  expect(workspaceComposer).toContain("createSessionPlannerRuntimeServiceComposition({");
  expect(app).not.toContain("createSessionPlannerRuntimeService({");
  expect(composer).toContain("createSessionPlannerRuntimeService({");
  expect(app).not.toContain("createSessionPlannerWorkspaceController({");
  expect(runtimeService).toContain("createSessionPlannerWorkspaceController({");
  expect(app).toContain("let sessionPlannerWorkspaceController;");
  expect(app).toContain("createSessionPlannerAppRuntimeComposition({");
  expect(appRuntimeComposer).toContain("createSessionPlannerRuntimeDelegates({");
  expect(app).not.toContain("} = sessionPlannerWorkspaceController;");
  expect(app).not.toContain("function renderSessionPlannerWorkspace(...args)");
  expect(app).toContain("renderSessionPlannerWorkspace,");
  expect(delegates).toContain('"renderSessionPlannerWorkspace"');
  expect(delegates).toContain('"printSessionPlannerCurrentSession"');
  expect(controller).toContain("function renderSessionPlannerWorkspace(options = {})");
  expect(controller).toContain("function getSessionPlannerSelectedSession()");
  expect(controller).toContain("function setSessionPlannerPlayerBoardOpen(isOpen)");
  expect(controller).toContain("function printSessionPlannerCurrentSession()");
  expect(controller).toContain("createSessionPlannerTacticalController");
  expect(controller).toContain("getLocalState");
  expect(controller).toContain("setLocalState");
  expect(controller).toContain("setSessionPlannerExerciseLibrary");
  expect(controller).not.toContain("sessionPlannerExerciseLibrary = writeResult.exercises");
  expect(controller).toContain("writeSessionPlannerState,");
  expect(controller).not.toContain("function writeSessionPlannerState()");
  expect(app).not.toContain("createSessionPlannerRuntimeStateService({");
  expect(runtimeService).toContain("createSessionPlannerRuntimeStateService({");
  expect(appRuntimeComposer).toContain("runtimeStateService: sources.getSessionPlannerRuntimeStateService()");
  expect(accessors).toContain("function writeSessionPlannerState(...args)");
  expect(app).not.toContain("const previousDateControls = ui.sessionPlannerWorkspace.querySelector");
});

test("Session Planner exposes exactly the documented workspace methods including tactical controls", () => {
  const { controller } = createWorkspaceNavigationHarness({ deps: { createSessionPlannerTacticalController } });
  expect(Object.keys(controller).sort()).toEqual([...sessionPlannerRuntimeDelegateMethodNames].sort());
  expect(Object.values(controller).every((method) => typeof method === "function")).toBe(true);
});

test("Deleting selected tactical drawings rechecks edit access before changing the draft", () => {
  const tactical = createSessionPlannerTacticalHelpers();
  let editable = true;
  const { calls, controller } = createWorkspaceNavigationHarness({ deps: {
    canEditSessionPlanner: () => editable,
    createSessionPlannerTacticalController,
    cloneSessionPlannerTacticalElement: tactical.cloneTacticalElement,
    cloneSessionPlannerTacticalFrame: tactical.cloneTacticalFrame,
    normalizeSessionPlannerTacticalFrames: tactical.normalizeTacticalFrames,
  } });
  const block = controller.getSessionPlannerSelectedBlock();
  block.tacticalElements = [{ id: "ball", type: "ball", x: 20, y: 40 }];
  controller.setSessionPlannerTacticalboardOpen(true);
  controller.setSessionPlannerTacticalSelectedElements(["ball"]);

  editable = false;
  controller.removeSelectedSessionPlannerTacticalElement();
  expect(controller.getSessionPlannerTacticalSelectedElementIds()).toEqual(["ball"]);
  expect(block.tacticalElements).toHaveLength(1);
  expect(calls).not.toContain("write");

  editable = true;
  controller.removeSelectedSessionPlannerTacticalElement();
  expect(controller.getSessionPlannerTacticalSelectedElementIds()).toEqual([]);
  expect(block.tacticalElements).toEqual([]);
  expect(calls.filter((call) => call === "write")).toHaveLength(1);
});

test("Session Planner Leaderboard shortcut eligibility stays date-, content-, and permission-bound", () => {
  const getNow = () => new Date("2026-08-25T12:00:00.000Z");
  const currentMonthAction = createSessionPlannerLeaderboardAwardAction({
    canEdit: true,
    getNow,
    selectedDate: "2026-08-24",
    session: { blocks: [{ id: "block-1" }] },
    sessionTitle: "  Pressing\n  and transition  ",
  });
  expect(currentMonthAction).toEqual({
    visible: true,
    enabled: true,
    command: {
      occurredOn: "2026-08-24",
      title: "Pressing and transition",
    },
    reason: "",
    statusLabel: "",
  });

  expect(createSessionPlannerLeaderboardAwardAction({
    canEdit: true,
    getNow,
    selectedDate: "2026-08-26",
    session: { blocks: [{ id: "block-1" }] },
  }).visible).toBe(false);
  expect(createSessionPlannerLeaderboardAwardAction({
    canEdit: true,
    getNow,
    selectedDate: "2026-08-24",
    session: { blocks: [] },
  }).visible).toBe(false);

  const closedMonthAction = createSessionPlannerLeaderboardAwardAction({
    canEdit: true,
    getNow,
    selectedDate: "2026-07-31",
    session: { blocks: [{ id: "block-1" }] },
  });
  expect(closedMonthAction.enabled).toBe(false);
  expect(closedMonthAction.command).toBeNull();
  expect(closedMonthAction.statusLabel).toBe("Month closed");
  expect(closedMonthAction.reason).toContain("active month");

  const readOnlyAction = createSessionPlannerLeaderboardAwardAction({
    canEdit: false,
    getNow,
    selectedDate: "2026-08-24",
    session: { blocks: [{ id: "block-1" }] },
  });
  expect(readOnlyAction.enabled).toBe(false);
  expect(readOnlyAction.command).toBeNull();
  expect(readOnlyAction.statusLabel).toBe("Read only");
});

test("Session Planner Leaderboard shortcut uses the injected UTC clock at a Stockholm month boundary", () => {
  const getNow = () => new Date("2026-08-31T22:30:00.000Z");
  const august = createSessionPlannerLeaderboardAwardAction({
    canEdit: true,
    getNow,
    selectedDate: "2026-08-31",
    session: { blocks: [{ id: "block-1" }] },
    sessionTitle: "Completed training",
  });
  const september = createSessionPlannerLeaderboardAwardAction({
    canEdit: true,
    getNow,
    selectedDate: "2026-09-01",
    session: { blocks: [{ id: "block-1" }] },
  });

  expect(august).toMatchObject({ enabled: true, command: { occurredOn: "2026-08-31" } });
  expect(september.visible).toBe(false);
});

test("Session Planner date and block navigation stays read-only and keeps board history baselines current", () => {
  const { calls, controller, state } = createWorkspaceNavigationHarness({ canEdit: false });

  controller.selectSessionPlannerDate("2026-05-02");

  expect(state.selectedDate).toBe("2026-05-02");
  expect(state.sessions["2026-05-02"]).toBeUndefined();
  expect(calls).not.toContain("write");
  expect(calls).toContainEqual(["availability", "2026-05-02"]);
  expect(calls).toContainEqual(["baseline", "tactical", ""]);
  expect(calls).toContainEqual(["baseline", "player", ""]);

  calls.length = 0;
  controller.selectSessionPlannerDate("2026-05-01");
  calls.length = 0;
  controller.selectSessionPlannerBlock("block-2");

  expect(state.sessions["2026-05-01"].selectedBlockId).toBe("block-2");
  expect(calls).not.toContain("write");
  expect(calls).toContainEqual(["availability", "2026-05-01"]);
  expect(calls).toContainEqual(["baseline", "tactical", "block-2"]);
  expect(calls).toContainEqual(["baseline", "player", "block-2"]);
});

test("Session Planner player board applies the shared warm-up and 25/50/75/100 block thresholds", () => {
  const { controller, state } = createWorkspaceNavigationHarness();
  const session = state.sessions["2026-05-01"];
  session.blocks = [
    { id: "warm-up", label: "Warm Up", title: "Activation", fieldUpdatedAt: {} },
    { ...session.blocks[0], label: "Block 1" },
    { ...session.blocks[1], label: "Block 2" },
    { id: "block-3", label: "Block 3", title: "Football load", fieldUpdatedAt: {} },
    { id: "block-4", label: "Block 4", title: "Full training", fieldUpdatedAt: {} },
  ];

  const rules = session.blocks.map((block) => controller.getSessionPlannerPlayerBoardRule(block));

  expect(rules).toEqual([
    { blockNumber: 0, label: "Warm Up", valueLabel: "10%+", min: 10 },
    { blockNumber: 1, label: "Block 1", valueLabel: "25%+", min: 25 },
    { blockNumber: 2, label: "Block 2", valueLabel: "50%+", min: 50 },
    { blockNumber: 3, label: "Block 3", valueLabel: "75%+", min: 75 },
    { blockNumber: 4, label: "Block 4", valueLabel: "100%", min: 100 },
  ]);
  expect([
    controller.isSessionPlannerPlayerVisibleForBoard(0, rules[0]),
    controller.isSessionPlannerPlayerVisibleForBoard(10, rules[0]),
    controller.isSessionPlannerPlayerVisibleForBoard(10, rules[1]),
    controller.isSessionPlannerPlayerVisibleForBoard(25, rules[1]),
    controller.isSessionPlannerPlayerVisibleForBoard(25, rules[2]),
    controller.isSessionPlannerPlayerVisibleForBoard(50, rules[2]),
    controller.isSessionPlannerPlayerVisibleForBoard(50, rules[3]),
    controller.isSessionPlannerPlayerVisibleForBoard(75, rules[3]),
    controller.isSessionPlannerPlayerVisibleForBoard(75, rules[4]),
    controller.isSessionPlannerPlayerVisibleForBoard(100, rules[4]),
  ]).toEqual([false, true, false, true, false, true, false, true, false, true]);
});

test("Session Planner block fields only write after a semantic value change", () => {
  const { calls, controller, state } = createWorkspaceNavigationHarness({ canEdit: true });

  expect(controller.updateSelectedSessionPlannerBlockField("title", "Warm-up")).toBe(false);
  expect(controller.updateSelectedSessionPlannerBlockField("phase", ["Build-up"])).toBe(false);
  expect(calls).not.toContain("write");
  expect(calls.some((call) => Array.isArray(call) && call[0] === "marked")).toBe(false);

  expect(controller.updateSelectedSessionPlannerBlockField("title", "Activation")).toBe(true);
  expect(state.sessions["2026-05-01"].blocks[0].title).toBe("Activation");
  expect(calls).toContainEqual(["marked", ["title"]]);
  expect(calls).toContain("write");
});

test("Session Planner unchanged post-session notes still complete the explicit library sync", () => {
  const { calls, controller } = createWorkspaceNavigationHarness({ canEdit: true });

  expect(controller.updateSelectedSessionPlannerBlockField("postSessionNotes", "Review", {
    syncExerciseReview: true,
  })).toBe(true);

  expect(calls).not.toContain("write");
  expect(calls).toContain("library-write");
  expect(calls).toContain("library-set");
});

test("session history, recovery and availability read their runtime state on demand", async () => {
  const profiles = { players: [{ id: "p1" }] };
  const { controller, local, calls } = createWorkspaceNavigationHarness({ deps: {
    getActiveWorkspaceId: () => "home",
    getPlayerProfilesState: () => profiles,
    ensurePlayerProfilesState: () => { throw new Error("not ready"); },
    getMedicalSelectedDate: () => "2026-05-02",
    medicalAvailabilitySelectors: { getMedicalAvailabilityItems: date => [date] },
    isCurrentPlatformUserAdmin: () => true,
    getPlatformAuthStore: () => ({ getSessionHistory: async () => ({ ok: true, entries: [{ id: "v1" }] }) }),
    sessionPlannerAutosaveBoundary: { markSessionPlannerWrite() {} },
  } });
  await controller.loadSessionPlannerHistory();
  expect(local.sessionPlannerHistoryEntries).toEqual([{ id: "v1" }]);
  expect(local.sessionPlannerHistoryLoading).toBe(false);
  local.sessionPlannerCentralSyncConflict = {};
  controller.resolveSessionPlannerCentralSyncConflict();
  expect(local.sessionPlannerCentralSyncConflict).toBeNull();
  expect(controller.getSessionPlannerPlayerBoardProfileState()).toBe(profiles);
  expect(controller.getMedicalAvailabilityItems()).toEqual(["2026-05-02"]);
  controller.getSessionPlannerAvailabilityItems();
  controller.getSessionPlannerAvailabilityItems("2026-05-03");
  expect(calls).toContainEqual(["availability", "2026-05-02"]);
  expect(calls).toContainEqual(["availability", "2026-05-03"]);
});

test("dropping a library exercise and checking edits use the library actions", async () => {
  const events = [];
  const { controller, local } = createWorkspaceNavigationHarness({ canEdit: true, deps: {
    ui: {},
    addSessionPlannerExerciseToLibraryFolder: (...args) => events.push(args),
    getSessionPlannerLibraryEditExercise: () => ({ id: "e1" }),
    hasSessionPlannerLibraryExerciseEditChanges: exercise => { events.push(exercise.id); return false; },
  } });
  const folder = { dataset: { sessionLibraryFolderDrop: "f1" }, classList: { add() {} } };
  const previous = globalThis.document;
  try {
    globalThis.document = { elementFromPoint: () => ({ closest: () => folder }) };
    local.sessionPlannerLibraryPointerDrag = { exerciseId: "e1", active: true };
    expect(controller.finishSessionPlannerLibraryPointerDrag({ clientX: 10, clientY: 15 })).toBe(true);
    expect(local.sessionPlannerLibraryPointerDrag).toBeNull();
    await controller.closeSessionPlannerLibrary();
    expect(events).toEqual([["e1", "f1"], "e1"]);
    expect(local.sessionPlannerLibraryOpen).toBe(false);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
