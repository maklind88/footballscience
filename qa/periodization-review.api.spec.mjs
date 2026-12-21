import { test, expect } from "@playwright/test";
import { createPeriodizationStateAdapter } from "../src/modules/periodization/periodization-state.mjs";
import { renderComparison, weekComparison } from "../src/modules/periodization/periodization-comparison.mjs";
import { trainingWeek } from "../src/modules/periodization/periodization-week-review.mjs";
import { tacticalHistory, bindPeriodizationReview } from "../src/modules/periodization/periodization-review.mjs";
import { createPeriodizationRenderer } from "../src/modules/periodization/periodization-renderer.mjs";
import { createWorkspaceDataRuntimeService } from "../src/core/workspace-data-runtime-service.mjs";

test("Date keys survive year boundaries, imports and leap years without accepting invalid dates", () => {
  const adapter = createPeriodizationStateAdapter({
    today: new Date(2027, 0, 2),
    importedDays: { "2026-12-31": { nutritionPlan: "Import" } },
    importedVersion: "new",
  });
  expect(adapter.defaultPeriodizationState.selectedYear).toBe(2027);
  const state = adapter.clonePeriodizationState({
    selectedYear: 2026, selectedDate: "2027-01-01", selectedMonthIndex: 11,
    days: {
      "2026-12-31": { nutritionPlan: "Staff" },
      "2027-01-01": { sessionNotes: "New year" },
      "2027-02-29": {}, "2028-02-29": {}, bad: {},
    },
  });
  expect(state).toMatchObject({ selectedYear: 2027, selectedMonthIndex: 0 });
  expect(Object.keys(state.days).sort()).toEqual(["2026-12-31", "2027-01-01", "2028-02-29"]);
  expect(state.days["2026-12-31"].nutritionPlan).toBe("Staff");
  expect(adapter.clonePeriodizationState(state)).toEqual(state);
  expect(adapter.isDateValueInYear("2027-01-01", 2026)).toBe(false);
});

test("Failed local day writes preserve the previous stored day", () => {
  const state = { days: { "2026-12-31": { nutritionPlan: "Current" } } };
  const adapter = createPeriodizationStateAdapter();
  const service = createWorkspaceDataRuntimeService({
    ...adapter, getPeriodizationState: () => state, canEditPeriodizationWorkspace: () => true,
    getPeriodizationDayFromState: adapter.getPeriodizationDay,
    win: { localStorage: { setItem: () => { throw new Error("quota"); } } },
  });
  expect(service.writePeriodizationDay("2026-12-31", { nutritionPlan: "" })).toBe(false);
  expect(state.days["2026-12-31"]).toEqual({ nutritionPlan: "Current" });
});

test("Tactical history counts distinct planned days within the inclusive four weeks", () => {
  const history = tacticalHistory("2027-01-01", {
    "2026-12-04": { matchPhases: ["Earlier"] },
    "2026-12-05": { matchPhases: ["In Possession", "In Possession", "Set Pieces"] },
    "2027-01-01": { matchPhases: ["In Possession"] },
    "2027-01-02": { matchPhases: ["Future"] },
  });
  expect(history.count).toBe(2);
  expect([...history.phases.keys()]).toEqual(["In Possession", "Set Pieces"]);
  expect(history.phases.get("In Possession")).toEqual(["2026-12-05", "2027-01-01"]);
});

test("Review escapes content and only compares verified paired GPS rows for the authorized activity", () => {
  const events = [{ id: "a", title: "<img>" }, { id: "b", title: "Other activity" }];
  const records = ["p1", "p2", "p3"].map(id => ({
    kind: "plan", subjectKey: "player:" + id, activityId: "a", targets: { distance: 5500, hsr: 250 },
  }));
  const data = {
    planningSources: { activityIds: ["a"], playerIds: ["p1", "p2"] },
    records, gpsActuals: { status: "ready", rows: [
      { playerId: "p1", activityId: "a", metrics: { distance: 5820, hsr: 151 }, comparable: ["distance"] },
      { playerId: "p2", activityId: "a", metrics: { distance: 9999 }, comparable: [] },
      { playerId: "p3", activityId: "a", metrics: { distance: 2500 }, comparable: ["distance"] },
    ] },
  };
  const show = () => renderComparison(data, events, s => s.replaceAll("<", "&lt;"));
  expect(show()).toContain("5.82 km");
  expect(show()).toContain("5.5 km");
  expect(show()).toContain("+0.32 km");
  expect(show()).toContain("1 player");
  expect(show()).not.toMatch(/Other activity|<img>|High-speed running/);
  data.gpsActuals.sample = true;
  expect(show()).not.toContain("<table>");
});

test("Review never starts a request without scope or while collapsed", async () => {
  let listener;
  let calls = 0;
  const target = {
    open: false, matches: () => true, dataset: { periodizationReview: "2026-12-31" },
    querySelector: () => ({ replaceChildren() {} }),
  };
  bindPeriodizationReview({ addEventListener: (_, handler) => { listener = handler; } }, {
    getScope: () => target.open ? "" : "team", getEvents: () => { calls++; return []; },
  });
  await listener({ target });
  target.open = true;
  await listener({ target });
  expect(calls).toBe(0);
});

test("Weekly review uses Monday through Sunday, keeps double sessions distinct and excludes standalone non-team activities", () => {
  const training = (id, title = "Training") => ({ id, title, type: "training" });
  const dates = [];
  const sessions = trainingWeek("2026-12-28", date => {
    dates.push(date);
    const items = date === "2027-01-01" ? [training("am"), training("pm"), training("lift", "Lift"),
      training("idp", "IDP"), training("gym", "Gym"), { type: "match" }, { type: "recovery" }] : [];
    return items.map(event => ({ ...event, date }));
  });
  expect(dates).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  expect(sessions.map(({ id, multiple }) => [id, multiple])).toEqual([["am", true], ["pm", true]]);
});

test("Weekly review pairs by metric and authorized IDs, without substituting missing or sample GPS for actuals", () => {
  const events = [{ id: "training" }, { id: "unlinked" }, { id: "other-team" }];
  const records = ["training", "unlinked"].flatMap(activityId => ["a", "b", "c"].map((id, i) => ({
    kind: "plan", activityId, subjectKey: "player:" + id,
    targets: { distance: 5000 + i * 1000, hsr: 300 + i * 100, sprint: 100 },
  })));
  const rows = ["a", "b", "c"].map((playerId, i) => ({ playerId, activityId: "training",
    metrics: { distance: 6000, hsr: 0, sprint: 220 }, comparable: i ? ["distance"] : ["distance", "hsr"] }));
  const data = { records, planningSources: { playerIds: ["a", "b", "a"], activityIds: ["training", "unlinked"] },
    gpsActuals: { status: "ready", rows } };
  const metrics = Object.fromEntries(weekComparison(data, events).map(({ key, cells }) => [key, cells]));
  expect(metrics.distance[0]).toEqual({ count: 2, target: "5.5 km", gps: "6 km", difference: "+0.5 km" });
  expect(metrics.hsr[0]).toEqual({ count: 1, target: "300 m", gps: "0 m", difference: "−300 m" });
  expect(metrics.sprint[0]).toEqual({ status: "Zones unconfirmed", target: "100 m" });
  expect(metrics.hsr[1]).toEqual({ status: "No linked GPS", target: "350 m" });
  expect(metrics.hsr[2]).toEqual({ status: "Activity not linked" });
  data.gpsActuals.sample = true;
  expect(weekComparison(data, events)[0].cells[0]).toEqual({ status: "GPS unavailable" });
});

test("Session access alone cannot reveal local block notes, a Coach gets only a collapsed date control", () => {
  let scope = "";
  const date = "2027-01-20";
  const session = { date: "2027-01-21", blocks: [{ label: "Block 1", title: "Press", postSessionNotes: "<private>" }] };
  const renderer = createPeriodizationRenderer({
    canCheckWeekPlan: () => true, getInsightsScope: () => scope,
    getSessionPlannerState: () => ({ sessions: { [date]: session } }),
  });
  expect(renderer.renderDayOverlay(date, "view")).not.toContain("data-insight-fold");
  scope = "coach";
  session.date = date;
  const panel = renderer.renderDayOverlay(date, "view");
  expect(panel).toContain('data-insight-fold="2027-01-20"');
  expect(panel).not.toContain("private");
});

test("The week and day only summarize accessible plans for this date and preserve missing block numbers", () => {
  const date = "2026-08-26";
  let available = false;
  const session = { date, blocks: [
    { label: "Warm Up", title: "Warmup exercise", minutes: 10 },
    { label: "Block 1", title: "Pressing", minutes: 15 },
    { label: "Block 3", title: "Finish & shoot", minutes: 25, postSessionNotes: "Private" },
  ] };
  const renderer = createPeriodizationRenderer({
    canCheckWeekPlan: () => available,
    getDay: () => ({ daySchedule: "Training", subPhases: ["Build Up"], nutritionPlan: "Lunch", preTrainingVideo: "Video preview" }),
    parseDateValue: value => new Date(value + "T12:00:00"),
    formatDateValue: value => value.toISOString().slice(0, 10),
    getSessionPlannerState: () => ({ sessions: { [date]: session } }),
  });
  const overview = () => renderer.renderWorkspace({ selectedYear: 2026, selectedMonthIndex: 7 }).bodyHtml;
  const day = () => renderer.renderDayOverlay(date, "view");
  expect(overview() + day()).not.toMatch(/Pressing|Finish &amp; shoot|40 min/);
  available = true;
  const view = day();
  expect(overview()).toContain('class="pw-plan">2 blocks · 40 min');
  expect(view).toContain("Session Planner · 2 blocks");
  expect(view).toContain("40 min");
  expect(view).toMatch(/Block 3<\/span>\s*<strong>Finish &amp; shoot/);
  expect(view).not.toMatch(/Block 2|Warmup exercise|Private/);
  expect(view.match(/Build Up/g)).toHaveLength(1);
  expect(view.indexOf("Lunch")).toBeLessThan(view.indexOf("Session plan"));
  expect(view.indexOf("Session plan")).toBeLessThan(view.indexOf("Video preview"));
  session.date = "2026-08-27";
  expect(overview() + day()).not.toMatch(/Pressing|Finish &amp; shoot|40 min/);
});

test("Session order times require one complete plan, including any warm-up, for the selected date", () => {
  const date = "2026-08-26";
  const day = { daySchedule: "Training", physicalLoad: "Hard" };
  const event = { date, type: "training", title: "Training", time: "09:20-10:00" };
  const warmUp = { label: "Warm Up", title: "Mobility", minutes: 10 };
  const one = { label: "Block 1", title: "Press", minutes: 15 };
  const two = { label: "Block 2", title: "Finish", minutes: 15 };
  function show({ events = [event], blocks = [warmUp, one, two], overrides = {} } = {}) {
    return createPeriodizationRenderer({
      canCheckWeekPlan: () => true,
      getSessionPlannerState: () => ({ sessions: { [date]: { date, blocks } } }),
      getDay: () => ({ ...day, ...overrides }),
      getScheduleEventsForDate: () => events,
    }).renderDayOverlay(date, "view");
  }
  const html = show();
  expect(html).toContain("09:30 – 10:00 · 30 min");
  expect(html).toContain('<time datetime="09:45">09:45</time>');
  expect(html).not.toContain("Mobility");
  for (const ambiguous of [
    { events: [] },
    { events: [event, { ...event, time: "15:00-16:00" }] },
    { events: [{ ...event, time: "09:20" }] },
    { events: [{ ...event, time: "09:20-10:30" }] },
    { events: [{ ...event, time: "09:20-09:50" }] },
    { blocks: [{ ...warmUp, minutes: 0 }, one, two] },
    { blocks: [warmUp, { ...one, time: "09:40" }, two] },
    { blocks: [warmUp, two, one] },
    { blocks: [warmUp, one, { ...two, label: "Block 3" }] },
    { overrides: { daySchedule: "Off" } },
  ]) {
    const untimed = show(ambiguous);
    expect(untimed).not.toContain("<time ");
    expect(untimed).toContain("Finish");
  }
  const partial = show({ blocks: [one, { ...two, minutes: 0 }] });
  expect(partial).not.toMatch(/<time |0 min|<small>15 min<\/small><\/h3>/);
  expect(partial).toContain("15 min");
  const manual = show({ overrides: { block1: "<replacement>" } });
  expect(manual).not.toContain("<time ");
  expect(manual).toContain("&lt;replacement&gt;");
  expect(manual.match(/15 min/g)).toHaveLength(1);
});

test("Missing load is shown only with the corresponding Plan Check issue", () => {
  let allowed = false;
  const renderer = createPeriodizationRenderer({
    canCheckWeekPlan: () => allowed, getSessionPlannerState: () => ({ sessions: {} }),
    formatDateValue: date => date.toISOString().slice(0, 10),
    getDay: date => ({ daySchedule: date === "2026-08-26" ? "Training" : "Off" }),
  });
  const week = () => renderer.renderWorkspace({ selectedYear: 2026, selectedMonthIndex: 7 }).bodyHtml;
  expect(week()).not.toContain("pw-load-missing");
  allowed = true;
  expect(week().match(/pw-load-missing/g)).toHaveLength(1);
});

test("Read-only Periodization hides empty fields and all destructive actions without affecting Sessions", () => {
  const renderer = createPeriodizationRenderer({
    parseDateValue: date => new Date(date + "T12:00:00"),
    formatDateValue: d => d.toISOString().slice(0, 10),
    getDay: () => ({ daySchedule: "Training", nutritionPlan: "<input>" }),
    canEdit: () => false,
  });
  const view = renderer.renderDayOverlay("2026-12-31", "edit");
  expect(view).toContain("&lt;input&gt;");
  expect(view).not.toMatch(/data-periodization-clear-date|data-periodization-undo|data-periodization-edit-selected|Not set/);
  expect(view).toContain('data-periodization-adjacent="2027-01-01"');
  expect(renderer.renderDayPanel("2026-12-31", { mode: "view", isOverlay: true })).not.toMatch(/data-periodization-adjacent|data-periodization-review/);
});
