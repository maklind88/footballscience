import { expect, test } from "@playwright/test";
import { checkWeekPlan, renderPlanCheck } from "../src/modules/periodization/periodization-plan-check.mjs";
import { createPeriodizationRenderer } from "../src/modules/periodization/periodization-renderer.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";

const dateValue = "2027-01-06";
const day = { daySchedule: "Training", sessionType: "Training", physicalLoad: "Hard" };
const event = { date: dateValue, type: "training", time: "10:00 - 11:15", title: "Training" };
const item = { dateValue, date: new Date(2027, 0, 6), day, events: [event] };
const session = { date: dateValue, blocks: [
  { label: "Block 1", title: "High press", minutes: "40" },
  { label: "Block 2", title: "Team game", minutes: 45 },
] };
const sessions = { [dateValue]: session };

test("Periodization Plan Check uses named exercise blocks for exactly one team training slot", () => {
  const snapshot = JSON.stringify({ item, sessions });
  const result = checkWeekPlan([item], sessions);
  expect(result.issues).toEqual([{ dateValue, label: "Wed, Jan 6", icon: "clock", title: "10 min over", detail: "85 min planned · 75 min scheduled" }]);
  expect(result.unchecked).toEqual([]);
  const exact = { ...item, events: [{ ...event, time: "9:00\u201310:25" }, { ...event, title: "Lift" }] };
  const checks = checkWeekPlan([exact], sessions);
  expect(checks).toEqual({ trainingDays: 1, issues: [], unchecked: [] });
  const clear = renderPlanCheck([exact], sessions, String);
  expect(clear.button).toContain('aria-label="Plan Check"');
  expect(clear.button).not.toContain("periodization-check-count");
  expect(JSON.stringify({ item, sessions })).toEqual(snapshot);
});

test("Periodization Plan Check ignores placeholders and Warm Up, and reports each missing field once", () => {
  const slots = { [dateValue]: { blocks: [
    { title: "Activation", id: "warm-up", minutes: 10 }, { title: "New Exercise", minutes: 15 },
    { title: "Empty block" }, { title: "Not set" }, { title: " " },
  ] } };
  const empty = { ...item, day: { ...day, physicalLoad: "" } };
  expect(checkWeekPlan([empty], slots).issues.map(i => i.title)).toEqual(["No blocks", "No load"]);
  expect(checkWeekPlan([item], {}).issues.map(i => i.title)).toEqual(["No blocks"]);
  expect(checkWeekPlan([{ ...empty, events: [] }], sessions).issues.map(i => i.title)).toEqual(["No load"]);
  expect(renderPlanCheck([item], undefined, String)).toBeNull();
});

test("Periodization Plan Check never guesses durations, dates or the intended event for a double session", () => {
  for (const time of ["", "09:15", "08:20-08:00", "10:99-11:45", "24:00-25:00", "10:00-11:00 AM", "10:00-11:00 <img>"]) {
    const result = checkWeekPlan([{ ...item, events: [{ ...event, time }] }], sessions);
    expect(result).toEqual({ trainingDays: 1, issues: [], unchecked: ["Wed, Jan 6"] });
  }
  const twice = { ...item, events: [event, { ...event, time: "14:00-15:00" }] };
  expect(checkWeekPlan([twice], sessions).issues).toEqual([]);
  expect(checkWeekPlan([twice], {}).issues).toHaveLength(1);
  for (const unavailable of [{ ...session, date: "2027-01-08" }, {}, { blocks: [{ title: "Play", minutes: -1 }] }]) {
    expect(checkWeekPlan([item], { [dateValue]: unavailable }).issues).toEqual([]);
  }
});

test("Periodization Plan Check leaves OFF, match, recovery, travel and standalone Lift, Gym or IDP alone", () => {
  const inactive = [
    { ...item, isOffDay: true }, { ...item, isMatchDay: true },
    { ...item, events: [event, { type: "match", date: dateValue }] },
    ...["Lift", "IDP", "Gym"].map(title => ({ ...item, events: [{ ...event, title }] })),
    ...["Travel Day", "Recovery", "Off"].map(daySchedule => ({ ...item, day: { daySchedule } })),
  ];
  expect(renderPlanCheck(inactive, {}, String)).toBeNull();
});

test("Periodization Plan Check does not read or display Sessions without the source permissions", () => {
  let reads = 0;
  let allowed = false;
  const renderer = createPeriodizationRenderer({
    canCheckWeekPlan: () => allowed, getSessionPlannerState: () => { reads++; return { sessions }; },
    formatDateValue: formatScheduleDateValue,
    getScheduleEventsForDate: key => key === dateValue ? [event] : [],
    getDay: key => key === dateValue ? day : { daySchedule: "Off" },
  });
  const show = () => renderer.renderWorkspace({ selectedYear: 2027, selectedMonthIndex: 0 }).bodyHtml;
  expect(show()).not.toContain("data-periodization-check");
  expect(reads).toBe(0);
  allowed = true;
  expect(show()).toContain("10 min over");
  expect(reads).toBe(1);
});
