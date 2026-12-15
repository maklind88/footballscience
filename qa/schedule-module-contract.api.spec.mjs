import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createDefaultScheduleState,
  createScheduleDayClipboard,
  createScheduleEventSelection,
  createScheduleEventsClipboard,
  createScheduleHomeMonthRenderer,
  createScheduleWorkspaceController,
  createScheduleWorkspaceRenderer,
  moveScheduleEventToDate,
  pasteScheduleClipboard,
  removeScheduleEventsById,
  selectScheduleStateDate,
  setScheduleDayNote,
  setScheduleStateOverviewSpan,
  setScheduleStateViewMode,
  shiftScheduleStateWindow,
  upsertScheduleEventFromValues,
} from "../src/modules/schedule/index.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

function readProjectFile(path) {
  return readFileSync(resolve(root, path), "utf8");
}

test("Schedule extraction owns the required module file slots", () => {
  [
    "src/modules/schedule/index.mjs",
    "src/modules/schedule/schedule-renderer.mjs",
    "src/modules/schedule/schedule-state.mjs",
    "src/modules/schedule/schedule-actions.mjs",
    "src/modules/schedule/schedule-adapter.mjs",
    "src/modules/schedule/schedule-controller.mjs",
    "src/modules/schedule/schedule-home-month-renderer.mjs",
    "src/modules/schedule/schedule.css",
  ].forEach((path) => {
    expect(existsSync(resolve(root, path)), `${path} should exist`).toBe(true);
  });
});

test("Schedule renders the current month preview for Home from the shared schedule state", () => {
  const renderer = createScheduleHomeMonthRenderer({
    getNow: () => new Date(2026, 7, 19),
  });
  const markup = renderer.render({
    todayValue: "2026-08-19",
    state: {
      visibleEventTypes: ["training", "match", "travel", "other"],
      events: [
        { id: "training", date: "2026-08-19", type: "training", title: "Training" },
        { id: "match", date: "2026-08-22", type: "match", title: "Match" },
        { id: "travel", date: "2026-08-23", type: "travel", title: "Travel" },
        { id: "hidden", date: "2026-08-24", type: "recovery", title: "Recovery" },
        { id: "other", date: "2026-08-25", type: "other", title: "Team photos", color: "violet" },
        { id: "next-month", date: "2026-09-01", type: "training", title: "Training" },
      ],
    },
  });

  expect(markup).toContain("<h2>August 2026</h2>");
  expect(markup).toContain('data-dashboard-select-schedule-date="2026-08-19"');
  expect(markup).toContain('class="dashboard-schedule-day is-today has-event is-training"');
  expect(markup).toContain('data-dashboard-select-schedule-date="2026-08-22"');
  expect(markup).toContain("data-dashboard-schedule-prev");
  expect(markup).toContain("data-dashboard-schedule-today");
  expect(markup).toContain("data-dashboard-schedule-next");
  expect(markup).toContain("is-match");
  expect(markup).toContain('class="dashboard-schedule-day has-event is-other"');
  expect(markup).toContain("Team photos");
  expect(markup).toContain('style="--schedule-other-color:#8b5cc7"');
  expect(markup).toContain("is-travel");
  expect(markup).not.toContain("Recovery");
  expect(markup).not.toContain("2026-09-01");

  const selectedMarkup = renderer.render({
    todayValue: "2026-08-19",
    monthValue: renderer.shiftMonthValue("2026-08-01", 1),
    selectedDate: "2026-09-01",
    state: {
      visibleEventTypes: ["training"],
      events: [
        {
          id: "next-month",
          date: "2026-09-01",
          time: "10:30",
          type: "training",
          title: "Next month training",
          note: "Pitch 2",
        },
      ],
    },
  });

  expect(selectedMarkup).toContain("<h2>September 2026</h2>");
  const selectedDay = selectedMarkup.match(/<button\b[^>]*data-dashboard-select-schedule-date="2026-09-01"[^>]*>/)?.[0];
  expect(selectedDay).toContain('class="dashboard-schedule-day is-selected has-event is-training"');
  expect(selectedDay).toContain('aria-label="Tuesday, 1 September 2026. Next month training"');
  expect(selectedDay).toContain('aria-pressed="true"');
  expect(selectedMarkup).not.toContain("dashboard-schedule-day-panel");
  expect(selectedMarkup).not.toContain("data-dashboard-open-schedule-date");
  expect(selectedMarkup).not.toContain("Pitch 2");
});

test("Home schedule preview limits month navigation and event markers to a custom season", () => {
  const renderer = createScheduleHomeMonthRenderer();
  const season = { id: "winter", label: "2025/26", startsOn: "2025-08-15", endsOn: "2026-05-22" };
  const state = {
    events: [
      { id: "before", date: "2025-08-14", type: "match", title: "Outside start" },
      { id: "first", date: season.startsOn, type: "training", title: "First fixture" },
      { id: "last", date: season.endsOn, type: "training", title: "Last fixture" },
      { id: "after", date: "2026-05-23", type: "match", title: "Outside end" },
    ],
  };

  const firstMonth = renderer.render({ season, state, todayValue: "2025-07-20", selectedDate: "2025-08-14" });
  expect(firstMonth).toContain("<h2>August 2025</h2>");
  expect(firstMonth).toContain('aria-label="Previous month" disabled');
  expect(firstMonth).toContain('aria-label="Go to today" disabled');
  expect(firstMonth).toContain('aria-label="Next month">');
  expect(firstMonth).toContain('data-dashboard-select-schedule-date="2025-08-15"');
  expect(firstMonth).toContain("First fixture");
  expect(firstMonth).toContain('class="dashboard-schedule-day is-outside-season" aria-label="Thursday, 14 August 2025. Outside selected season" disabled');
  expect(firstMonth).not.toContain('data-dashboard-select-schedule-date="2025-08-14"');
  expect(firstMonth).not.toContain("Outside start");
  expect(firstMonth).not.toContain('aria-pressed="true"');

  const lastMonth = renderer.render({ season, state, todayValue: "2026-05-22", monthValue: "2026-06-01" });
  expect(lastMonth).toContain("<h2>May 2026</h2>");
  expect(lastMonth).toContain('aria-label="Previous month">');
  expect(lastMonth).toContain('aria-label="Go to today">');
  expect(lastMonth).toContain('aria-label="Next month" disabled');
  expect(lastMonth).toContain('data-dashboard-select-schedule-date="2026-05-22"');
  expect(lastMonth).toContain("Last fixture");
  expect(lastMonth).not.toContain("Outside end");
  expect(renderer.render({ state, todayValue: "2026-05-22" })).toContain("Outside end");
});

test("Schedule app integration delegates controller wiring to the module", () => {
  const app = readProjectFile("app-runtime.js");
  const index = readProjectFile("index.html");
  const homeRenderer = readProjectFile("src/modules/home/dashboard-renderer.mjs");
  const appComposer = readProjectFile("src/core/platform-app-runtime-services-composer.mjs");
  const composer = readProjectFile("src/core/platform-runtime-services-composer.mjs");
  const platformBindings = readProjectFile("src/core/platform-workspace-runtime-bindings.mjs");

  expect(app).toContain("./src/core/platform-app-runtime-services-composer.mjs");
  expect(appComposer).toContain("./platform-runtime-services-composer.mjs");
  expect(app).not.toContain("./src/modules/schedule/schedule-controller.mjs");
  expect(composer).toContain("../modules/schedule/schedule-controller.mjs");
  expect(composer).toContain("createScheduleWorkspaceController({");
  expect(app).toContain("./src/modules/schedule/schedule-state.mjs");
  expect(app).toContain("bindPlatformWorkspaceRuntimeBindings({");
  expect(app).not.toContain("scheduleWorkspaceController.bind()");
  expect(platformBindings).toContain("scheduleWorkspaceController?.bind?.()");
  expect(app).toContain("renderScheduleWorkspace,");
  expect(composer).toContain("scheduleWorkspaceController.render()");
  expect(app).not.toContain("ui.schedulePrevMonthButton?.addEventListener");
  expect(app).not.toContain("data-edit-schedule-event");
  expect(app).not.toContain("function renderScheduleEventCard(event");
  expect(app).not.toContain("function renderScheduleMonthDay(date");
  expect(app).toContain("scheduleWorkspaceController?.selectDate(dateValue);");
  expect(app).not.toContain("selectScheduleDate(dateValue);");
  expect(index).not.toContain('id="scheduleMonthViewButton"');
  expect(index).not.toContain('id="scheduleWeekViewButton"');
  expect(index).not.toContain('id="scheduleCalendarGrid"');
  expect(index).not.toContain('id="scheduleWeekGrid"');
  expect(index).not.toContain('id="scheduleOverviewViewButton"');
  expect(index).not.toContain('id="schedulePlannerViewButton"');
  expect(index).not.toContain('id="scheduleOverviewGrid"');
  expect(index).toContain('id="schedulePlannerGrid"');
  expect(index).not.toContain('id="dashboardSchedulePreview"');
  expect(homeRenderer).toContain('id="dashboardSchedulePreview"');
});

function createFakeElement(dataset = {}) {
  const listeners = new Map();
  return {
    dataset,
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    dispatch(type, event = {}) {
      listeners.get(type)?.({
        preventDefault: () => {},
        target: this,
        currentTarget: this,
        ...event,
      });
    },
    reset() {},
  };
}

test("Schedule controller owns date navigation and shortcut clipboard wiring", async () => {
  const state = createDefaultScheduleState(new Date(2026, 4, 7));
  state.viewMode = "planner";
  state.events = [{ id: "training", date: "2026-06-01", time: "10:00", type: "training", title: "Training" }];
  const writes = [];
  const renderContexts = [];
  const ui = {
    scheduleNextMonthButton: createFakeElement(),
  };
  const controller = createScheduleWorkspaceController({
    ui,
    document: { addEventListener() {} },
    window: { requestAnimationFrame: (run) => run(), matchMedia: () => ({ matches: true }) },
    renderer: { renderWorkspace: (context) => renderContexts.push(context) },
    getState: () => state,
    ensureState: () => state,
    writeState: (options = {}) => writes.push(options),
    canEdit: () => true,
    canCreateSession: () => true,
    isActive: () => true,
    isEditableKeyboardTarget: () => false,
    getEventsForDate: (dateValue) => state.events.filter((event) => event.date === dateValue),
    getVisibleEvents: (events) => events,
    getVisibleMonthEvents: () => [],
    getSelectedDayContext: () => ({ sessionSnapshot: { hasSession: false, blocks: [], minutes: 0 } }),
  });

  controller.bind();
  ui.scheduleNextMonthButton.dispatch("click");

  expect(state.selectedMonthIndex).toBe(5);
  expect(state.selectedDate).toBe("2026-06-01");
  expect(writes[0]).toEqual({ syncCentral: false });
  expect(renderContexts).toHaveLength(1);

  let copyPrevented = false;
  controller.handleDocumentKeydown({
    key: "c",
    target: null,
    preventDefault: () => {
      copyPrevented = true;
    },
  });
  expect(copyPrevented).toBe(true);
  expect(controller.getUiState().clipboard.events).toHaveLength(1);

  controller.selectDate("2026-06-02");
  let pastePrevented = false;
  controller.handleDocumentKeydown({
    key: "v",
    target: null,
    preventDefault: () => {
      pastePrevented = true;
    },
  });

  expect(pastePrevented).toBe(true);
  await expect.poll(() => state.events.map((event) => event.date)).toEqual(["2026-06-01", "2026-06-02"]);
});

test("Schedule exposes failed local saves, retains the draft and does not accept an older receipt", async () => {
  const state = createDefaultScheduleState(new Date(2026, 10, 5));
  state.events = [{ id: "training", date: "2026-11-05", type: "training", title: "Training" }];
  const listeners = new Map();
  let fails = true;
  const controller = createScheduleWorkspaceController({
    document: { addEventListener() {} },
    window: { addEventListener: (name, fn) => listeners.set(name, fn) },
    renderer: { renderWorkspace() {} },
    getState: () => state, ensureState: () => state,
    writeState: (options = {}) => options.syncCentral === false || !fails,
    canEdit: () => true, isActive: () => true,
    getEventsForDate: date => state.events.filter(event => event.date === date),
    getVisibleEvents: events => events,
    getSelectedDayContext: () => ({ sessionSnapshot: { hasSession: false, blocks: [], minutes: 0 } }),
  });
  controller.bind();
  controller.copySelectedDay();
  controller.selectDate("2026-11-06");
  await controller.pasteClipboardToSelectedDay();
  expect(state.events).toHaveLength(2);
  expect(controller.getUiState().syncStatus).toMatchObject({ status: "issue", message: expect.stringContaining("Not saved to team") });
  controller.updateSyncStatus("saved", "Saved");
  expect(controller.getUiState().syncStatus.status).toBe("issue");
  let warned = false;
  listeners.get("beforeunload")({ preventDefault: () => { warned = true; } });
  expect(warned).toBe(true);
  fails = false;
  controller.selectDate("2026-11-09");
  await controller.pasteClipboardToSelectedDay();
  expect(controller.getUiState().syncStatus.status).toBe("saving");
  controller.updateSyncStatus("saved", "Saved");
  expect(controller.getUiState().syncStatus).toMatchObject({ status: "saved", message: "Saved to team" });
  warned = false;
  listeners.get("beforeunload")({ preventDefault: () => { warned = true; } });
  expect(warned).toBe(false);
});

test("Schedule feedback expires only after a successful save and outside Undo interaction", () => {
  const state = createDefaultScheduleState(new Date(2026, 10, 5));
  let portal, timeout, interacting = false;
  const controller = createScheduleWorkspaceController({
    document: {
      getElementById: () => portal,
      createElement: () => ({
        dataset: {}, setAttribute: () => {}, append: () => {}, replaceChildren: () => {},
        matches: () => interacting, remove: () => { portal = undefined; },
      }),
      body: { append: node => { portal = node; } },
    },
    window: {
      setTimeout: (callback, delay) => {
        if (delay === 6000) timeout = callback;
        return delay === 6000 ? 1 : 0;
      },
      clearTimeout: () => { timeout = undefined; },
    },
    renderer: { renderWorkspace() {} },
    getState: () => state,
    isActive: () => true,
  });
  const expire = () => {
    const callback = timeout;
    timeout = undefined;
    callback();
  };

  controller.updateSyncStatus("saved");
  expect(timeout).toBeDefined();
  controller.updateSyncStatus("saving", "Saving to team...");
  expect(timeout).toBeUndefined();
  controller.updateSyncStatus("issue", "Not saved to team");
  expect(timeout).toBeUndefined();
  expect(portal).toBeDefined();

  controller.updateSyncStatus("saved");
  interacting = true;
  expire();
  expect(portal).toBeDefined();
  expect(timeout).toBeDefined();
  interacting = false;
  expire();
  expect(portal).toBeUndefined();
  expect(controller.getUiState().syncStatus).toBeNull();
});

test("Schedule controller remeasures planner width after the view becomes active", () => {
  const state = createDefaultScheduleState(new Date(2026, 5, 1));
  state.viewMode = "planner";
  state.selectedYear = 2026;
  state.selectedMonthIndex = 5;
  state.selectedDate = "2026-06-01";

  let renderCount = 0;
  const rafCallbacks = new Map();
  let nextFrameId = 1;
  const ui = {
    schedulePlannerGrid: {
      clientWidth: 1280,
      dataset: { months: "3" },
      parentElement: { clientWidth: 1280 },
    },
    scheduleWorkspace: { clientWidth: 1280 },
  };
  const window = {
    requestAnimationFrame(callback) {
      const id = nextFrameId;
      nextFrameId += 1;
      rafCallbacks.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      rafCallbacks.delete(id);
    },
  };
  const flushAnimationFrame = () => {
    const callbacks = Array.from(rafCallbacks.values());
    rafCallbacks.clear();
    callbacks.forEach((callback) => callback());
  };

  const controller = createScheduleWorkspaceController({
    ui,
    window,
    renderer: {
      getPlannerMonthCountForWidth: (width) => (width >= 1180 ? 4 : 3),
      renderWorkspace() {
        renderCount += 1;
        ui.schedulePlannerGrid.dataset.months = renderCount === 1 ? "3" : "4";
      },
    },
    getState: () => state,
    ensureState: () => state,
    canEdit: () => true,
    canCreateSession: () => true,
    isActive: () => true,
    getEventsForDate: () => [],
    getVisibleEvents: (events) => events,
    getVisibleMonthEvents: () => [],
    getSelectedDayContext: () => ({ sessionSnapshot: { hasSession: false, blocks: [], minutes: 0 } }),
  });

  controller.render();
  expect(renderCount).toBe(1);

  flushAnimationFrame();
  expect(renderCount).toBe(1);

  flushAnimationFrame();
  expect(renderCount).toBe(2);
  expect(ui.schedulePlannerGrid.dataset.months).toBe("4");

  flushAnimationFrame();
  flushAnimationFrame();
  expect(renderCount).toBe(2);
});

test("Schedule actions preserve navigation, copy paste, and upsert behavior", () => {
  const state = createDefaultScheduleState(new Date(2026, 4, 7));
  expect(state.dayNotes).toEqual({});
  expect(state.viewMode).toBe("planner");

  setScheduleStateViewMode(state, "month");
  expect(state.viewMode).toBe("planner");

  setScheduleStateViewMode(state, "overview");
  setScheduleStateOverviewSpan(state, 6);
  selectScheduleStateDate(state, "2026-05-08");
  expect(state).toMatchObject({
    selectedYear: 2026,
    selectedMonthIndex: 4,
    selectedDate: "2026-05-08",
    viewMode: "planner",
    overviewSpan: 6,
  });

  const result = upsertScheduleEventFromValues(state, {
    date: "2026-05-08",
    time: "10:00",
    type: "training",
    title: "Training",
    note: "Pitch",
  });
  expect(result).toEqual({ changed: true, editingEventId: "" });
  expect(state.events).toHaveLength(1);

  const clipboard = createScheduleDayClipboard(state.events);
  selectScheduleStateDate(state, "2026-05-09");
  pasteScheduleClipboard(state, clipboard);
  expect(state.events.map((event) => event.date)).toEqual(["2026-05-08", "2026-05-09"]);

  const movedEventId = state.events.find((event) => event.date === "2026-05-09")?.id;
  const moveResult = moveScheduleEventToDate(state, movedEventId, "2026-05-10");
  expect(moveResult.changed).toBe(true);
  expect(state.events.find((event) => event.id === movedEventId)?.date).toBe("2026-05-10");

  const duplicateMoveResult = moveScheduleEventToDate(state, movedEventId, "2026-05-08");
  expect(duplicateMoveResult).toMatchObject({ changed: false, confirmationRequired: true });
  expect(state.events).toHaveLength(2);
  const confirmedDuplicateMoveResult = moveScheduleEventToDate(state, movedEventId, "2026-05-08", {
    allowDuplicateRemoval: true,
  });
  expect(confirmedDuplicateMoveResult.changed).toBe(true);
  expect(state.events).toHaveLength(1);
  expect(state.events[0]).toMatchObject({ date: "2026-05-08", title: "Training" });

  expect(setScheduleDayNote(state, "2026-05-09", "Bus leaves after lunch")).toBe(true);
  expect(state.dayNotes["2026-05-09"]).toBe("Bus leaves after lunch");
  expect(setScheduleDayNote(state, "2026-05-09", "")).toBe(false);
  expect(state.dayNotes["2026-05-09"]).toBe("Bus leaves after lunch");
  expect(setScheduleDayNote(state, "2026-05-09", "", { allowRemoval: true })).toBe(true);
  expect(state.dayNotes["2026-05-09"]).toBeUndefined();

  const selection = createScheduleEventSelection([state.events[0].id]);
  selection.toggle("second-event");
  expect(selection.values()).toEqual([state.events[0].id, "second-event"]);
  selection.toggle(state.events[0].id);
  expect(selection.values()).toEqual(["second-event"]);
  selection.replace(state.events[0].id);
  expect(selection.values()).toEqual([state.events[0].id]);

  const multiClipboard = createScheduleEventsClipboard([
    state.events[0],
    { ...state.events[0], id: "second-event", title: "Meeting", type: "meeting" },
  ]);
  expect(multiClipboard).toMatchObject({ kind: "events" });
  expect(multiClipboard.events).toHaveLength(2);

  expect(removeScheduleEventsById(state, [state.events[0].id])).toMatchObject({
    changed: false,
    confirmationRequired: true,
  });
  expect(state.events).toHaveLength(1);
  expect(removeScheduleEventsById(state, [state.events[0].id], { allowRemoval: true })).toMatchObject({
    changed: true,
    removedCount: 1,
  });
  expect(state.events).toHaveLength(0);

  shiftScheduleStateWindow(state, 6);
  expect(state.selectedDate).toBe("2026-11-01");
});

test("Schedule renderer keeps Planner and selected-day operations", () => {
  const renderer = createScheduleWorkspaceRenderer({
    getNow: () => new Date(2026, 4, 8),
    getPeriodizationDay: () => ({ daySchedule: "Training" }),
    getPeriodizationDayScheduleLabel: (day) => day.daySchedule,
  });
  const state = {
    selectedYear: 2026,
    selectedMonthIndex: 4,
    selectedDate: "2026-05-08",
    viewMode: "planner",
    overviewSpan: 6,
    events: [{ id: "training", date: "2026-05-08", time: "10:00", type: "training", title: "Training" }],
  };

  const insights = renderer.renderDayInsights(
    {
      canCreateSession: true,
      getSelectedDayContext: () => ({
        sessionSnapshot: { hasSession: false, blocks: [], minutes: 0 },
      }),
    },
    "2026-05-08",
    state.events
  );
  expect(insights).toContain("Create Session");
  expect(insights).toContain("Open Periodization");

  expect(renderer.getPlannerMonthCountForWidth(1280)).toBe(4);
  expect(renderer.getPlannerMonthCountForWidth(980)).toBe(3);
  expect(renderer.getPlannerMonthCountForWidth(640)).toBe(2);

  const plannerDay = renderer.renderPlannerDay(
    {
      state: {
        selectedDate: "2026-05-08",
        dayNotes: { "2026-05-08": "Bus leaves after lunch" },
      },
      canEdit: true,
      getEventsForDate: () => [],
      getVisibleEvents: (events) => events,
    },
    new Date(2026, 4, 8)
  );
  expect(plannerDay).toContain("schedule-planner-note-indicator");
  expect(plannerDay).toContain("Bus leaves after lunch");
});
