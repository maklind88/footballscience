import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import {
  createPeriodizationSessionBridge,
  createPeriodizationWorkspaceController,
  createPeriodizationWorkspaceShell,
  createPeriodizationRuntimeBindings,
  createPeriodizationRenderer,
  createPeriodizationStateAdapter,
  normalizePeriodizationMultiValue,
  periodizationFieldUpdatedAtKey,
  periodizationMultiFields,
  periodizationOptionLibrary,
  periodizationScalarFields,
  periodizationYear,
} from "../src/modules/periodization/index.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

function readProjectFile(path) {
  return readFileSync(resolve(root, path), "utf8");
}

function formatDateValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateValue(dateValue) {
  const [year, month, day] = String(dateValue).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createClosestTarget(selector, dataset = {}, extra = {}) {
  const target = {
    dataset,
    tagName: extra.tagName || "BUTTON",
    value: extra.value || "",
    closest: (query) => (query === selector ? target : null),
    matches: (query) => Boolean(extra.matches?.includes?.(query)),
  };
  return target;
}

test("Periodization extraction owns the state, renderer, controller, and bridge module file slots", () => {
  [
    "src/modules/periodization/index.mjs",
    "src/modules/periodization/periodization-state.mjs",
    "src/modules/periodization/periodization-renderer.mjs",
    "src/modules/periodization/periodization-controller.mjs",
    "src/modules/periodization/periodization-runtime-bindings.mjs",
    "src/modules/periodization/periodization-session-bridge.mjs",
    "src/modules/periodization/periodization-workspace-shell.mjs",
  ].forEach((path) => {
    expect(existsSync(resolve(root, path)), `${path} should exist`).toBe(true);
  });
});

test("Periodization app integration delegates state, renderer, controller, bridge, and merge helpers to the module", () => {
  const app = readProjectFile("app-runtime.js");
  const workspaceComposer = readProjectFile("src/core/workspace-runtime-composer.mjs");
  const accessors = readProjectFile("src/core/platform-runtime-accessors.mjs");
  const platformBindings = readProjectFile("src/core/platform-workspace-runtime-bindings.mjs");
  const runtimeBindings = readProjectFile("src/modules/periodization/periodization-runtime-bindings.mjs");
  const sessionPlannerBindings = readProjectFile("src/modules/session-planner/session-planner-runtime-bindings.mjs");

  expect(app).toContain("./src/modules/periodization/periodization-state.mjs");
  expect(app).toContain("./src/modules/periodization/periodization-renderer.mjs");
  expect(app).toContain("createPeriodizationStateAdapter");
  expect(app).toContain("createPeriodizationRenderer");
  expect(app).toContain("createWorkspaceRuntimeComposition({");
  expect(app).not.toContain("createPeriodizationRuntimeBindings({");
  expect(workspaceComposer).toContain("../modules/periodization/periodization-runtime-bindings.mjs");
  expect(workspaceComposer).toContain("createPeriodizationRuntimeBindings({");
  expect(runtimeBindings).toContain("createPeriodizationWorkspaceController");
  expect(runtimeBindings).toContain("createPeriodizationSessionBridge");
  expect(runtimeBindings).toContain("createPeriodizationWorkspaceShell");
  expect(runtimeBindings).toContain("function refreshSessionPlannerMatchDayChip()");
  const services = readProjectFile("src/core/platform-app-runtime-services-composer.mjs");
  expect(services).toContain("getPeriodizationDayFromState: periodizationStateAdapter.getPeriodizationDay");
  expect(readProjectFile("src/core/workspace-data-runtime-service.mjs"))
    .toContain('call("getPeriodizationDayFromState", dateValue, getPeriodizationState())');
  expect(runtimeBindings).toContain("renderWorkspace: renderPeriodizationWorkspace");
  expect(app).toContain("bindPlatformWorkspaceRuntimeBindings({");
  expect(app).not.toContain("periodizationWorkspaceController.bind()");
  expect(platformBindings).toContain("periodizationWorkspaceController?.bind?.()");
  expect(app).toContain("periodizationBridge: workspaceRuntimeComposition.sessionPlannerPeriodizationBridge");
  expect(app).not.toContain("function refreshSessionPlannerMatchDayChip()");
  expect(sessionPlannerBindings).toContain('callOptional(periodizationBridge, "handleClick", event)');
  expect(app).not.toContain("let sessionPlannerPeriodizationOverlayDate");
  expect(app).not.toContain('ui.periodizationBoard?.addEventListener("click"');
  expect(app).not.toContain("function renderPeriodizationDayCard(");
  expect(app).not.toContain("function renderPeriodizationWeek(");
  expect(app).not.toContain("function renderPeriodizationDayViewPanel(");
  expect(app).toContain("platform-runtime-accessors.mjs");
  expect(app).toContain("periodizationRuntimeBindings,");
  expect(accessors).toContain('callAccessorSource("periodizationRuntimeBindings", "renderPeriodizationWorkspace"');
  expect(app).not.toContain("function renderPeriodizationWorkspace() {");
  expect(app).not.toContain("function renderPeriodizationWorkspace(...args)");
  expect(app).not.toContain("function refreshPeriodizationBoardMultiField(");
  expect(app).not.toContain("const periodizationPhaseLibrary =");
  expect(app).not.toContain("function normalizePeriodizationDay(day");
  expect(app).not.toContain("function clonePeriodizationState(");
  expect(app).toContain("periodizationStateAdapter,");
  expect(accessors).toContain('callAccessorSource("periodizationStateAdapter", "mergePeriodizationStatePreservingLocalUi"');
  expect(app).not.toContain("function mergePeriodizationStatePreservingLocalUi(...args)");
  expect(app).not.toContain("function mergePeriodizationStatePreservingLocalUi(localValue");
});

test("Periodization runtime bindings own Session Planner bridge and match-day chip wiring", () => {
  expect(typeof createPeriodizationRuntimeBindings).toBe("function");

  const insertedChips = [];
  let existingChip = null;
  let matchDay = "Match Day -2";
  const summary = {
    querySelector: (selector) => selector === ".session-matchday-chip" ? existingChip : null,
    insertAdjacentHTML: (position, html) => {
      insertedChips.push({ position, html });
      existingChip = { textContent: null, remove() { existingChip = null; } };
    },
  };
  const workspace = {
    querySelector: (selector) =>
      selector === ".session-blocks-card .session-card-head .session-planner-summary-chips" ? summary : null,
  };
  const registered = [];
  const makeElement = (id) => ({
    addEventListener: (type) => registered.push(`${id}:${type}`),
  });
  const state = { selectedDate: "2026-05-08", selectedMonthIndex: 4 };
  let overlayMode = "view";
  const bindings = createPeriodizationRuntimeBindings({
    ui: {
      sessionPlannerWorkspace: workspace,
      periodizationTodayButton: makeElement("today"),
      periodizationPrevMonthButton: makeElement("prev"),
      periodizationNextMonthButton: makeElement("next"),
      periodizationMonthSelect: makeElement("month"),
      periodizationPickerGrid: makeElement("picker"),
      periodizationBoard: makeElement("board"),
    },
    renderer: {
      renderSessionSummary: (dateValue) => `<button>${dateValue}</button>`,
      renderDayPanel: (dateValue, options) => `<aside data-date="${dateValue}" data-mode="${options.mode}"></aside>`,
      renderWorkspace: () => ({
        bodyHtml: "",
        nextDisabled: false,
        prevDisabled: false,
        selectedMonthIndex: 4,
        selectedMonthName: "May",
        selectedYear: 2026,
      }),
    },
    parseDateValue,
    ensurePeriodizationState: () => state,
    isDateValueInYear: () => true,
    canEdit: () => true,
    writeDay: () => {},
    writePeriodizationState: () => {},
    renderSessionPlanner: () => {},
    getCustomFieldValue: () => "",
    getMultiFieldValue: () => [],
    isMultiField: () => false,
    getMultiSelectOpenField: () => "",
    setMultiSelectOpenField: () => {},
    setPeriodizationSelection: (dateValue, monthIndex) => {
      state.selectedDate = dateValue;
      state.selectedMonthIndex = monthIndex;
    },
    getPeriodizationState: () => state,
    getOverlayState: () => ({ open: false, mode: overlayMode }),
    setOverlayMode: (mode) => {
      overlayMode = mode;
    },
    jumpToToday: () => {},
    shiftMonth: () => {},
    setMonth: () => {},
    selectDate: () => {},
    setOverlayState: () => {},
    escapeHtml,
    getPeriodizationDay: () => ({ matchDay }),
    getPeriodizationMatchDayLabel: (value) => value,
    getSessionPlannerState: () => ({ selectedDate: "2026-05-08" }),
  });

  bindings.refreshSessionPlannerMatchDayChip();
  expect(insertedChips).toEqual([{ position: "afterbegin", html: '<strong class="session-matchday-chip">MD-2</strong>' }]);
  matchDay = "Match Day +1";
  bindings.refreshSessionPlannerMatchDayChip();
  expect(existingChip.textContent).toBe("MD+1");
  expect(insertedChips).toHaveLength(1);
  matchDay = "";
  bindings.refreshSessionPlannerMatchDayChip();
  expect(existingChip).toBeNull();
  bindings.periodizationWorkspaceController.bind();
  expect(registered).toContain("today:click");
  expect(bindings.renderSessionPlannerPeriodizationSummary("2026-05-08")).toContain("2026-05-08");
});

test("Periodization workspace shell renders chrome and refreshes dependent fields", () => {
  const classNames = new Set();
  const multiField = { outerHTML: "" };
  const overlayPanel = { scrollTop: 42 };
  const boardQueries = [];
  const ui = {
    periodizationShell: { classList: { add: (className) => classNames.add(className) } },
    periodizationHeading: { textContent: "" },
    periodizationBoard: {
      innerHTML: "",
      querySelector: (selector) => {
        boardQueries.push(selector);
        if (selector.includes('data-periodization-multi-field="subPhases"')) return multiField;
        if (selector === ".periodization-day-overlay .periodization-day-panel") return overlayPanel;
        return null;
      },
    },
    periodizationMonthSelect: { value: "" },
    periodizationWindowLabel: { textContent: "" },
    periodizationPrevMonthButton: { disabled: false },
    periodizationNextMonthButton: { disabled: false },
  };
  let overlayMode = "edit";
  const shell = createPeriodizationWorkspaceShell({
    ui,
    getState: () => ({ selectedDate: "2026-05-08" }),
    canEdit: () => false,
    getOverlayState: () => ({ open: true, mode: overlayMode }),
    setOverlayMode: (mode) => {
      overlayMode = mode;
    },
    renderer: {
      renderWorkspace: (_state, overlay) => {
        expect(overlay).toEqual({ overlayOpen: true, overlayMode: "view" });
        return {
          bodyHtml: "<section>Board</section>",
          nextDisabled: true,
          prevDisabled: false,
          selectedMonthIndex: 4,
          selectedMonthName: "May",
          selectedYear: 2026,
        };
      },
      renderMultiFieldForDate: (key, dateValue) => `<div>${key}:${dateValue}</div>`,
    },
  });

  shell.renderWorkspace();
  expect(overlayMode).toBe("view");
  expect(classNames.has("is-coach-board")).toBe(true);
  expect(ui.periodizationHeading.textContent).toBe("May 2026");
  expect(ui.periodizationBoard.innerHTML).toBe("<section>Board</section>");
  expect(overlayPanel.scrollTop).toBe(42);

  shell.refreshDependentFields("matchPhases");
  expect(multiField.outerHTML).toBe("<div>subPhases:2026-05-08</div>");
  expect(boardQueries.some((selector) => selector.includes("miniGamePrinciples"))).toBe(true);
});

test("Periodization controller delegates board clicks and field changes through the module boundary", () => {
  const calls = [];
  const registered = [];
  const makeElement = (id) => ({
    addEventListener: (type) => registered.push(`${id}:${type}`),
  });
  const controller = createPeriodizationWorkspaceController({
    ui: {
      periodizationTodayButton: makeElement("today"),
      periodizationPrevMonthButton: makeElement("prev"),
      periodizationNextMonthButton: makeElement("next"),
      periodizationMonthSelect: makeElement("month"),
      periodizationPickerGrid: makeElement("picker"),
      periodizationBoard: makeElement("board"),
    },
    getState: () => ({ selectedDate: "2026-05-08" }),
    canEdit: () => true,
    selectDate: (...args) => calls.push(["selectDate", ...args]),
    writeDay: (...args) => calls.push(["writeDay", ...args]),
    getCustomFieldValue: () => ["Progress quickly once pressure is broken"],
    getMultiFieldValue: () => ["In Possession"],
    isMultiField: (fieldKey) => fieldKey === "matchPhases",
    setMultiSelectOpenField: (fieldKey) => calls.push(["setOpen", fieldKey]),
    getMultiSelectOpenField: () => "",
    refreshMultiFields: (keys) => calls.push(["refreshMulti", keys]),
    refreshDependentFields: (fieldKey) => calls.push(["refreshDependent", fieldKey]),
    setOverlayState: (state) => calls.push(["overlay", state]),
    render: () => calls.push(["render"]),
  });

  controller.bind();
  expect(registered).toEqual([
    "board:toggle",
    "today:click",
    "prev:click",
    "next:click",
    "month:change",
    "picker:click",
    "board:click",
    "board:keydown",
    "board:input",
    "board:change",
    "board:focusin",
    "board:focusout",
  ]);

  controller.handleBoardClick({
    target: createClosestTarget("[data-periodization-edit-date]", { periodizationEditDate: "2026-05-09" }),
  });
  expect(calls).toContainEqual(["setOpen", ""]);
  expect(calls).toContainEqual(["selectDate", "2026-05-09", true, "edit"]);

  controller.handleBoardChange({
    target: createClosestTarget(
      "[data-periodization-field]",
      { periodizationField: "matchPhases" },
      { tagName: "INPUT", value: "unused" }
    ),
  });
  expect(calls).toContainEqual(["writeDay", "2026-05-08", { matchPhases: ["In Possession"] }, false]);
  expect(calls).toContainEqual(["refreshDependent", "matchPhases"]);
});

test("Periodization Session Planner bridge owns overlay state and save delegation", () => {
  const calls = [];
  const summaryCard = { outerHTML: "" };
  const bridge = createPeriodizationSessionBridge({
    ui: {
      sessionPlannerWorkspace: {
        querySelector: (selector) =>
          selector === '[data-session-periodization-date="2026-05-08"]' ? summaryCard : null,
      },
    },
    renderer: {
      renderSessionSummary: (dateValue) => `<button data-session-periodization-date="${dateValue}">Summary</button>`,
      renderDayPanel: (dateValue, options) => `<aside data-date="${dateValue}" data-mode="${options.mode}"></aside>`,
      renderMultiFieldForDate: () => "",
    },
    parseDateValue,
    ensurePeriodizationState: () => calls.push(["ensure"]),
    isDateValueInYear: (dateValue) => dateValue.startsWith("2026-"),
    canEdit: () => true,
    setPeriodizationSelection: (...args) => calls.push(["selectPeriodization", ...args]),
    setMultiSelectOpenField: (fieldKey) => calls.push(["openField", fieldKey]),
    getMultiSelectOpenField: () => "",
    writePeriodizationState: (options) => calls.push(["writeState", options]),
    renderSessionPlanner: (options) => calls.push(["renderSession", options]),
    writeDay: (...args) => calls.push(["writeDay", ...args]),
    getMultiFieldValue: () => ["Build Up"],
    isMultiField: (fieldKey) => fieldKey === "subPhases",
    refreshMatchDayChip: () => calls.push(["matchDayChip"]),
  });

  expect(bridge.open("2026-05-08", "edit")).toBe(true);
  expect(bridge.getOverlayState()).toEqual({ date: "2026-05-08", mode: "edit" });
  expect(bridge.renderOverlay()).toContain('data-mode="edit"');
  expect(calls).toContainEqual(["selectPeriodization", "2026-05-08", 4]);
  expect(calls).toContainEqual(["writeState", { syncCentral: false }]);

  const textField = createClosestTarget(
    "[data-periodization-field]",
    { periodizationField: "dailyFocus" },
    { tagName: "TEXTAREA", value: "Keep the ball", matches: [] }
  );
  const writesBeforeDraft = calls.filter(([name]) => name === "writeDay").length;
  expect(bridge.handleInput({ target: textField })).toBe(true);
  expect(calls.filter(([name]) => name === "writeDay")).toHaveLength(writesBeforeDraft);

  let prevented = false;
  expect(bridge.handleKeydown({ key: "Enter", target: textField, preventDefault: () => { prevented = true; } })).toBe(false);
  expect(calls.filter(([name]) => name === "writeDay")).toHaveLength(writesBeforeDraft);

  textField.blur = () => calls.push(["blur"]);
  expect(
    bridge.handleKeydown({
      key: "Enter",
      metaKey: true,
      target: textField,
      preventDefault: () => { prevented = true; },
    })
  ).toBe(true);
  expect(prevented).toBe(true);
  expect(calls).toContainEqual(["writeDay", "2026-05-08", { dailyFocus: "Keep the ball" }, false]);
  expect(calls).toContainEqual(["blur"]);

  bridge.handleChange({
    target: createClosestTarget(
      "[data-periodization-field]",
      { periodizationField: "subPhases" },
      { tagName: "INPUT", value: "unused" }
    ),
  });
  expect(calls).toContainEqual(["writeDay", "2026-05-08", { subPhases: ["Build Up"] }, false]);
  expect(calls).toContainEqual(["matchDayChip"]);
  expect(summaryCard.outerHTML).toContain('data-session-periodization-date="2026-05-08"');
});

test("Periodization state keeps the current default calendar and option contract", () => {
  const adapter = createPeriodizationStateAdapter({
    formatDateValue,
    parseDateValue,
    importedVersion: "ncc-test",
    importedDays: {},
    today: new Date(2026, 4, 12),
  });

  expect(periodizationYear).toBe(new Date().getFullYear());
  expect(adapter.defaultPeriodizationState).toMatchObject({
    selectedYear: 2026,
    selectedMonthIndex: 4,
    selectedDate: "2026-05-01",
    importVersion: "ncc-test",
  });
  expect(periodizationOptionLibrary.matchPhases).toContain("In Possession");
  expect(periodizationOptionLibrary.subPhases).toContain("Build Up");
  expect(periodizationScalarFields).toContain("nutritionPlan");
  expect(periodizationMultiFields.has("teamPrinciples")).toBe(true);
  expect(normalizePeriodizationMultiValue(["Build Up", "Build Up", " High Press "])).toEqual(["Build Up", "High Press"]);
  expect(
    createPeriodizationStateAdapter({ formatDateValue, parseDateValue }).normalizePeriodizationDay({
      nutritionPlan: "High carb dinner + hydration",
    }).nutritionPlan
  ).toBe("High carb dinner + hydration");
});

test("Periodization renderer keeps the day card and overlay contract", () => {
  const renderer = createPeriodizationRenderer({
    escapeHtml,
    formatDateValue,
    parseDateValue,
    getState: () => ({ selectedDate: "2026-05-08" }),
    getDay: () => ({
      daySchedule: "Training",
      sessionType: "Training",
      physicalLoad: "Moderate",
      pitchSize: "SSG",
      preTrainingVideo: "Training Prep",
      matchDay: "Match Day -2",
      nutritionPlan: "High carb dinner + hydration",
      matchPhases: ["In Possession"],
      subPhases: ["Build Up"],
      teamPrinciples: ["Progress quickly once pressure is broken"],
      miniGamePrinciples: ["Drive past press"],
    }),
    canEdit: () => true,
    isOffDay: () => false,
    getMultiSelectOpenField: () => "teamPrinciples",
    renderActionIcon: () => "icon",
  });

  const card = renderer.renderDayCard(new Date(2026, 4, 8), 4);
  expect(card).toContain("periodization-day-card");
  expect(card).toContain("Match Day -2");
  expect(card).toContain('data-periodization-edit-date="2026-05-08"');

  const panel = renderer.renderDayPanel("2026-05-08", { isOverlay: true, mode: "edit" });
  expect(panel).toContain("periodization-day-panel");
  expect(panel).toContain('data-periodization-field="physicalLoad"');
  expect(panel).toContain('data-periodization-field="nutritionPlan"');
  expect(panel).toContain("Nutrition Plan");
  expect(panel).toContain("High carb dinner + hydration");
  expect(panel).toContain('data-periodization-multi-field="teamPrinciples"');
  expect(panel).toContain("periodization-coach-edit");
  expect(panel).toContain('data-edit-date="2026-05-08"');
  expect(panel).toContain('data-edit-section="tactical"');
  expect(panel.indexOf("Tactical focus")).toBeLessThan(panel.indexOf("Preparation"));
  expect(panel).not.toMatch(/data-periodization-(reuse|clear-date|adjacent|history|undo)/);

  const editor = renderer.renderDayOverlay("2026-05-08", "edit");
  expect(editor).toContain("periodization-coach-edit");
  expect(editor.indexOf("Tactical focus")).toBeLessThan(editor.indexOf("Preparation"));
  expect(editor.indexOf("data-periodization-clear-date")).toBeGreaterThan(editor.indexOf('data-edit-section="links"'));
  // mainFocus is legacy stored data, not a field in either day editor.
  const scalar = periodizationScalarFields.filter(key => key !== "mainFocus").sort();
  for (const html of [panel, editor]) {
    const controls = [...html.matchAll(/data-periodization-field="([^"]+)"/g)].map(match => match[1]);
    expect(controls.filter(key => !periodizationMultiFields.has(key)).sort()).toEqual(scalar);
    for (const key of periodizationMultiFields) {
      expect(html).toContain(`data-periodization-multi-toggle="${key}"`);
      expect(html).toContain(`data-periodization-custom-field="${key}"`);
    }
  }
});

test("Periodization month view includes the week that contains the first day of the month", () => {
  const renderer = createPeriodizationRenderer({
    escapeHtml,
    formatDateValue,
    parseDateValue,
    getState: () => ({ selectedDate: "2026-07-04" }),
    getDay: () => ({
      daySchedule: "Training",
      sessionType: "Training",
      physicalLoad: "Moderate",
      matchDay: "N/A",
    }),
    canEdit: () => false,
    isOffDay: () => false,
    getMultiSelectOpenField: () => "",
    renderActionIcon: () => "icon",
  });

  const rendered = renderer.renderWorkspace({
    selectedYear: 2026,
    selectedMonthIndex: 6,
    selectedDate: "2026-07-04",
  });

  expect(rendered.bodyHtml).toContain('data-periodization-week-start="2026-06-29"');
  expect(rendered.bodyHtml).toContain("Jun 29 - Jul 5");
  expect(rendered.bodyHtml).toContain('data-periodization-date="2026-07-04"');
  expect(rendered.bodyHtml.indexOf('data-periodization-date="2026-07-04"')).toBeLessThan(
    rendered.bodyHtml.indexOf('data-periodization-date="2026-07-06"')
  );
});

test("Session Planner shows the current day overview for the selected date with read-only permissions", () => {
  const selected = "2026-12-24";
  const writes = [];
  const renderer = createPeriodizationRenderer({
    formatDateValue, parseDateValue,
    getDay: date => date === selected ? {
      daySchedule: "Training", subPhases: ["Build Up"], sessionNotes: "Keep the width",
    } : { daySchedule: "Off" },
    canEdit: () => false,
    getSessionPlannerState: () => ({ sessions: {
      [selected]: { date: selected, blocks: [{ label: "Block 1", title: "Passing", minutes: 20 }] },
      "2026-12-25": { blocks: [{ label: "Block 1", title: "Wrong day", minutes: 15 }] },
    } }),
  });
  const bridge = createPeriodizationSessionBridge({
    renderer, parseDateValue, canEdit: () => false, isDateValueInYear: date => date === selected,
    writePeriodizationState: options => writes.push(options), writeDay: () => writes.push("day"),
  });
  expect(bridge.open(selected, "edit")).toBe(true);
  const html = bridge.renderOverlay();
  expect(html).toContain("Thursday, December 24");
  expect(html).toContain("Week 52");
  expect(html).toContain("pv-priorities");
  expect(html).toContain("Build Up");
  expect(html).toContain("Keep the width");
  expect(html).toContain("pv-order");
  expect(html).toContain("Passing");
  expect(html).toContain("20 min");
  expect(html).not.toMatch(/Wrong day|Not set|data-periodization-(edit-selected|field|adjacent|history|review)/);
  expect(writes).toEqual([{ syncCentral: false }]);
});

test("Periodization day view reads planned exercise names from Session Planner blocks without writes", () => {
  const renderer = createPeriodizationRenderer({
    escapeHtml,
    formatDateValue,
    parseDateValue,
    getState: () => ({ selectedDate: "2026-05-08" }),
    getDay: () => ({
      daySchedule: "Training",
      sessionType: "Training",
      physicalLoad: "Moderate",
      pitchSize: "SSG",
      matchDay: "N/A",
      block2: "Manual Periodization Block",
    }),
    canEdit: () => true,
    isOffDay: () => false,
    getSessionPlannerState: () => ({
      sessions: {
        "2026-05-08": {
          blocks: [
            { id: "warm-up", label: "Warm Up", title: "Mobility Prep" },
            { id: "block-1", label: "Block 1", title: "Passing Gates" },
            { id: "block-2", label: "Block 2", title: "New Exercise" },
            { id: "block-3", label: "Block 3", title: "Finishing Waves" },
            { id: "block-4", label: "Block 4", title: "11v11 Transfer" },
          ],
        },
      },
    }),
    getMultiSelectOpenField: () => "",
    renderActionIcon: () => "icon",
  });

  const panel = renderer.renderDayPanel("2026-05-08", { isOverlay: true, mode: "view" });

  expect(panel).not.toContain("Mobility Prep");
  expect(panel).not.toContain("Warm Up");
  expect(panel).toContain("Passing Gates");
  expect(panel).toContain("Manual Periodization Block");
  expect(panel).toContain("Finishing Waves");
  expect(panel).toContain("11v11 Transfer");
  expect(panel).not.toContain("New Exercise");
});

test("Periodization day view never embeds local block reflections in either overlay", () => {
  const renderer = createPeriodizationRenderer({
    escapeHtml,
    formatDateValue,
    parseDateValue,
    getState: () => ({ selectedDate: "2026-05-08" }),
    getDay: () => ({
      daySchedule: "Training",
      sessionType: "Training",
      physicalLoad: "Moderate",
      pitchSize: "SSG",
      matchDay: "N/A",
      sessionPlanLink: "https://example.com/session",
      sessionVideoLink: "https://example.com/video",
      sessionGpsReportLink: "https://example.com/gps",
    }),
    canEdit: () => true,
    isOffDay: () => false,
    getSessionPlannerState: () => ({
      sessions: {
        "2026-05-08": {
          blocks: [
            { id: "warm-up", label: "Warm Up", title: "Mobility Prep", postSessionNotes: "Good readiness." },
            { id: "block-1", label: "Block 1", title: "Passing Gates", postSessionNotes: "Need cleaner angles.\nRepeat next week." },
            { id: "block-2", label: "Block 2", title: "Finishing Waves", postSessionNotes: "" },
          ],
        },
      },
    }),
    getMultiSelectOpenField: () => "",
    renderActionIcon: () => "icon",
  });

  const panel = renderer.renderDayPanel("2026-05-08", { isOverlay: true, mode: "view" });

  for (const html of [panel, renderer.renderDayOverlay("2026-05-08", "view")]) {
    expect(html).not.toMatch(/Good readiness|Need cleaner angles|Repeat next week|data-insight-fold/);
  }
  expect(panel).not.toContain("<h3>Links</h3>");
  expect(panel).not.toContain("Session Plan Link");
  expect(panel).not.toContain("Session GPS Report Link");
});

test("Periodization state derives match-day context from Schedule without overwriting manual match-day edits", () => {
  const allScheduleEvents = [
    { id: "training", date: "2026-05-08", type: "training", title: "Training" },
    { id: "match", date: "2026-05-10", type: "match", title: "Match" },
  ];
  const adapter = createPeriodizationStateAdapter({
    formatDateValue,
    parseDateValue,
    getScheduleEventsForDate: (dateValue) => allScheduleEvents.filter((event) => event.date === dateValue),
    getAllScheduleEvents: () => allScheduleEvents,
    getScheduleEventLabel: (type) => (type === "match" ? "Match" : "Training"),
  });

  const autoDay = adapter.getPeriodizationDay("2026-05-08", { days: {} });
  expect(autoDay).toMatchObject({
    daySchedule: "Training",
    sessionType: "Training",
    physicalLoad: "Moderate",
    matchDay: "Match Day -2",
  });

  const manualDay = adapter.getPeriodizationDay("2026-05-08", {
    days: {
      "2026-05-08": {
        daySchedule: "Training",
        sessionType: "Training",
        physicalLoad: "Moderate",
        matchDay: "Match Day +1",
        [periodizationFieldUpdatedAtKey]: {
          matchDay: "2026-05-07T12:00:00.000Z",
        },
      },
    },
  });
  expect(manualDay.matchDay).toBe("Match Day +1");
});

test("Periodization state merges stale local and central day edits by field timestamps", () => {
  const adapter = createPeriodizationStateAdapter({
    formatDateValue,
    parseDateValue,
    importedVersion: "ncc-test",
  });
  const localState = {
    selectedYear: 2026,
    selectedMonthIndex: 4,
    selectedDate: "2026-05-09",
    importVersion: "ncc-test",
    days: {
      "2026-05-09": {
        daySchedule: "Training",
        physicalLoad: "Low",
        sessionNotes: "Fresh coach note",
        [periodizationFieldUpdatedAtKey]: {
          physicalLoad: "2026-05-07T14:00:00.000Z",
          sessionNotes: "2026-05-07T16:00:00.000Z",
        },
      },
    },
  };
  const centralState = {
    selectedYear: 2026,
    selectedMonthIndex: 3,
    selectedDate: "2026-04-01",
    importVersion: "ncc-test",
    days: {
      "2026-05-09": {
        daySchedule: "Training",
        physicalLoad: "High",
        sessionNotes: "Older central note",
        [periodizationFieldUpdatedAtKey]: {
          physicalLoad: "2026-05-07T15:00:00.000Z",
          sessionNotes: "2026-05-07T13:00:00.000Z",
        },
      },
      "2026-05-10": {
        daySchedule: "Recovery",
        sessionNotes: "Central recovery",
      },
    },
  };

  const merged = JSON.parse(
    adapter.mergePeriodizationStatePreservingLocalUi(JSON.stringify(localState), JSON.stringify(centralState))
  );

  expect(merged.selectedMonthIndex).toBe(4);
  expect(merged.selectedDate).toBe("2026-05-09");
  expect(merged.days["2026-05-09"].physicalLoad).toBe("High");
  expect(merged.days["2026-05-09"].sessionNotes).toBe("Fresh coach note");
  expect(merged.days["2026-05-10"].sessionNotes).toBe("Central recovery");
});
