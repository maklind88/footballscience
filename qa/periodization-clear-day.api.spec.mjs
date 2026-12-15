import { expect, test } from "@playwright/test";
import { createEmptyPeriodizationDayPatch, createPeriodizationDayClearAction } from "../src/modules/periodization/periodization-clear-day.mjs";
import { createPeriodizationStateAdapter, normalizePeriodizationDay, periodizationFieldUpdatedAtKey, periodizationMultiFields, periodizationTrackedFields } from "../src/modules/periodization/periodization-state.mjs";

const date = "2026-12-01";
const oldDay = { nutritionPlan: "Meal plan", block1: "Pressing", preTrainingNotes: "Review", matchPhases: ["In Possession"] };
const stamp = "2026-12-07T13:00:00.000Z";

function harness(overrides = {}) {
  const state = { selectedDate: date, days: { [date]: structuredClone(oldDay), "2026-12-02": { nutritionPlan: "Other day" } } };
  const writes = [];
  const drafts = [];
  let renders = 0;
  let scope = "coach-1";
  let editable = true;
  const clear = createPeriodizationDayClearAction({
    getState: () => state,
    canEdit: () => editable,
    getScope: () => scope,
    confirm: async () => true,
    writeDay: (key, patch) => {
      writes.push([key, patch]);
      state.days[key] = normalizePeriodizationDay({ ...patch, [periodizationFieldUpdatedAtKey]: Object.fromEntries([...periodizationTrackedFields].map((field) => [field, stamp])) });
    },
    render: () => renders++,
    textDraftStore: { clear: (context) => drafts.push(context) },
    ...overrides,
  });
  return { state, writes, drafts, clear, renders: () => renders, setScope: (next) => { scope = next; }, setEditable: (next) => { editable = next; } };
}

test("Clear day uses every tracked field, with independent empty multiselect arrays", () => {
  const patch = createEmptyPeriodizationDayPatch();
  expect(Object.keys(patch).sort()).toEqual([...periodizationTrackedFields].sort());
  for (const [key, value] of Object.entries(patch)) expect(value).toEqual(periodizationMultiFields.has(key) ? [] : "");
  patch.matchPhases.push("Changed");
  expect(patch.subPhases).toEqual([]);
  expect(createEmptyPeriodizationDayPatch().matchPhases).toEqual([]);
});

test("Confirmed clear is one write for only the selected date and discards only that date's text drafts", async () => {
  const h = harness();
  expect(await h.clear(date)).toBe(true);
  expect(h.writes).toHaveLength(1);
  expect(h.writes[0]).toEqual([date, createEmptyPeriodizationDayPatch()]);
  expect(h.state.days["2026-12-02"]).toEqual({ nutritionPlan: "Other day" });
  expect(h.drafts.every(({ recordId, scope }) => recordId === date && scope === "coach-1")).toBe(true);
  expect(h.renders()).toBe(1);
});

for (const reason of ["cancel", "date", "scope", "permission", "updated", "replaced"]) {
  test(`Clear is rejected when confirmation is stale or cancelled: ${reason}`, async () => {
    let finish;
    let selectedState;
    const h = harness({
      confirm: () => new Promise((resolve) => { finish = resolve; }),
      getState: () => selectedState,
    });
    selectedState = h.state;
    const pending = h.clear(date);
    expect(await h.clear(date)).toBe(false);
    if (reason === "date") h.state.selectedDate = "2026-12-02";
    if (reason === "scope") h.setScope("coach-2");
    if (reason === "permission") h.setEditable(false);
    if (reason === "updated") h.state.days[date].nutritionPlan = "Newer meal plan";
    if (reason === "replaced") selectedState = structuredClone(h.state);
    finish(reason !== "cancel");
    expect(await pending).toBe(false);
    expect(h.writes).toEqual([]);
    expect(h.drafts).toEqual([]);
  });
}

test("Read-only access and an unselected date cannot start a destructive confirmation", async () => {
  let confirmations = 0;
  const h = harness({ confirm: async () => { confirmations++; return true; } });
  expect(await h.clear("2026-12-02")).toBe(false);
  h.setEditable(false);
  expect(await h.clear(date)).toBe(false);
  expect(confirmations).toBe(0);
});

test("Undo restores one day's previous fields exactly once", async () => {
  const h = harness();
  expect(await h.clear(date)).toBe(true);
  expect(h.clear.canUndo()).toBe(true);
  expect(await h.clear(date)).toBe(false);
  expect(h.clear.undo()).toBe(true);
  expect(h.state.days[date]).toMatchObject(oldDay);
  expect(h.clear.undo()).toBe(false);
  expect(h.writes).toHaveLength(2);
});

for (const change of ["user", "permission", "date", "revision"]) {
  test(`Undo fails closed on changed ${change}`, async () => {
    const h = harness();
    await h.clear(date);
    if (change === "user") h.setScope("another");
    if (change === "permission") h.setEditable(false);
    if (change === "date") h.state.selectedDate = "2026-12-02";
    if (change === "revision") h.state.days[date].nutritionPlan = "Later edit";
    expect(h.clear.undo()).toBe(false);
    expect(h.writes).toHaveLength(1);
  });
}

test("Clear survives import revisions, stale central hydration and newer edits after the clear", async () => {
  const h = harness();
  await h.clear(date);
  const adapter = createPeriodizationStateAdapter({
    importedVersion: "new-import", importedDays: { [date]: oldDay },
    getAllScheduleEvents: () => [{ type: "match", date: "2026-12-05" }],
    getScheduleEventsForDate: () => [{ type: "training", date }],
  });
  const reloaded = adapter.clonePeriodizationState({ ...h.state, importVersion: "old-import" });
  for (const field of periodizationTrackedFields) expect(reloaded.days[date][field]).toEqual(createEmptyPeriodizationDayPatch()[field]);
  expect(adapter.getPeriodizationDay(date, reloaded).matchDay).toBe("");
  expect(adapter.getPeriodizationDay(date, reloaded).daySchedule).toBe("");
  const merged = JSON.parse(adapter.mergePeriodizationStatePreservingLocalUi(JSON.stringify(reloaded), JSON.stringify({ ...reloaded, days: { [date]: oldDay } })));
  expect(merged.days[date].nutritionPlan).toBe("");
  expect(merged.days[date].matchPhases).toEqual([]);
  const newer = { ...merged, days: { [date]: { nutritionPlan: "New meal", fieldUpdatedAt: { nutritionPlan: "2026-12-07T14:00:00.000Z" } } } };
  const afterEdit = JSON.parse(adapter.mergePeriodizationStatePreservingLocalUi(JSON.stringify(merged), JSON.stringify(newer)));
  expect(afterEdit.days[date].nutritionPlan).toBe("New meal");
  expect(afterEdit.days[date].preTrainingNotes).toBe("");
});
