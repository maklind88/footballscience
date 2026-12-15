import { expect, test } from "@playwright/test";
import { normalizeScheduleState, sortSchedulePlannerEvents } from "../src/modules/schedule/events.mjs";
import { cloneScheduleState, mergeScheduleStatePreservingLocalUi } from "../src/modules/schedule/schedule-state.mjs";
import {
  createScheduleDayClipboard,
  createScheduleDaysClipboard,
  getScheduleClipboardText,
  getScheduleEventsReorderedWithinDay,
  getSchedulePasteTargets,
  moveScheduleEventToDate,
  pasteScheduleClipboard,
  selectScheduleStateDate,
  upsertScheduleEventFromValues,
} from "../src/modules/schedule/schedule-actions.mjs";

test("Schedule stores manual Planner order without changing dates, times or unrelated events", () => {
  const date = "2027-01-05";
  const training = { id: "training", date, type: "training", title: "Training", time: "11:00" };
  const lift = { id: "lift", date, type: "training", title: "Lift", time: "12:00" };
  const other = { id: "other", date: "2027-01-06", type: "training", title: "Training" };
  const before = [training, other, lift];
  expect(getScheduleEventsReorderedWithinDay(before, "lift", "other", false)).toBeNull();
  expect(getScheduleEventsReorderedWithinDay(before, "lift", "training", true)).toBeNull();
  const events = getScheduleEventsReorderedWithinDay(before, "lift", "training", false);
  expect(events).toEqual([{ ...training, plannerOrder: 2 }, other, { ...lift, plannerOrder: 1 }]);
  expect(events[1]).toBe(other);

  const central = mergeScheduleStatePreservingLocalUi(
    JSON.stringify({ selectedDate: other.date, events: before }),
    JSON.stringify({ selectedDate: date, events })
  );
  for (const state of [cloneScheduleState(JSON.parse(central)), normalizeScheduleState(central)]) {
    expect(state.selectedDate).toBe(other.date);
    expect(sortSchedulePlannerEvents(state.events.filter((event) => event.date === date)).map((event) => event.id))
      .toEqual(["lift", "training"]);
  }
  const editable = cloneScheduleState(JSON.parse(central));
  expect(moveScheduleEventToDate(editable, "lift", other.date).changed).toBe(true);
  expect(editable.events.find((event) => event.id === "lift")).not.toHaveProperty("plannerOrder");
});

test("Schedule quick add appends to the existing Planner order without changing other dates or duplicating a plan", () => {
  const date = "2027-01-05";
  const training = { id: "training", date, type: "training", title: "Training", time: "08:00" };
  const match = { id: "match", date, type: "match", title: "Match", time: "16:00", plannerOrder: 1 };
  const travel = { id: "travel", date, type: "travel", title: "Travel" };
  const nextDay = { id: "next", date: "2027-01-06", type: "training", title: "Training" };
  const state = { events: [training, nextDay, travel, match] };
  const options = { appendToPlannerDay: true };
  const lift = { date, type: "training", title: "Lift" };
  upsertScheduleEventFromValues(state, lift, "", options);
  const savedEvents = state.events;
  upsertScheduleEventFromValues(state, lift, "", options);
  expect(state.events).toBe(savedEvents);
  expect(state.events.find((event) => event.id === nextDay.id)).toBe(nextDay);
  expect(state.events.find((event) => event.id === training.id)).toMatchObject({ time: "08:00", plannerOrder: 2 });
  const restored = cloneScheduleState(JSON.parse(JSON.stringify(state)));
  expect(sortSchedulePlannerEvents(restored.events.filter((event) => event.date === date)).map((event) => event.title))
    .toEqual(["Match", "Training", "Travel", "Lift"]);
});

test("Schedule planner date selection keeps the visible month window", () => {
  const state = {
    selectedYear: 2027,
    selectedMonthIndex: 0,
    selectedDate: "2027-01-01",
    viewMode: "planner",
    overviewSpan: 6,
  };

  selectScheduleStateDate(state, "2027-02-12", { plannerWindowMonths: 3 });

  expect(state.selectedDate).toBe("2027-02-12");
  expect(state.selectedYear).toBe(2027);
  expect(state.selectedMonthIndex).toBe(0);
});

test("Schedule planner date selection moves the window when the date is outside view", () => {
  const state = {
    selectedYear: 2027,
    selectedMonthIndex: 0,
    selectedDate: "2027-01-01",
    viewMode: "planner",
    overviewSpan: 6,
  };

  selectScheduleStateDate(state, "2027-04-01", { plannerWindowMonths: 3 });

  expect(state.selectedDate).toBe("2027-04-01");
  expect(state.selectedYear).toBe(2027);
  expect(state.selectedMonthIndex).toBe(3);
});

test("Schedule today-style selection can force the planner window to the selected date", () => {
  const state = {
    selectedYear: 2027,
    selectedMonthIndex: 0,
    selectedDate: "2027-01-01",
    viewMode: "planner",
    overviewSpan: 6,
  };

  selectScheduleStateDate(state, "2027-02-12", {
    keepPlannerWindow: false,
    plannerWindowMonths: 3,
  });

  expect(state.selectedDate).toBe("2027-02-12");
  expect(state.selectedYear).toBe(2027);
  expect(state.selectedMonthIndex).toBe(1);
});

test("Schedule day paste refuses to replace plans without confirmed removal", () => {
  const state = {
    selectedYear: 2026,
    selectedMonthIndex: 4,
    selectedDate: "2026-05-12",
    events: [
      { id: "existing", date: "2026-05-12", time: "09:00", type: "off", title: "Existing" },
    ],
  };
  const clipboard = createScheduleDayClipboard([
    { id: "copied", date: "2026-05-09", time: "10:00", type: "training", title: "Copied" },
  ]);

  pasteScheduleClipboard(state, clipboard);
  expect(state.events).toHaveLength(1);
  expect(state.events[0]).toMatchObject({ id: "existing", title: "Existing" });

  pasteScheduleClipboard(state, clipboard, { allowRemoval: true });
  expect(state.events).toHaveLength(1);
  expect(state.events[0]).toMatchObject({ date: "2026-05-12", title: "Copied" });
});

test("Schedule append-only paste uses explicit target dates without replacing plans or duplicating matches", () => {
  const source = { id: "source", type: "training", title: "Training", date: "2027-01-03" };
  const existing = { id: "match", type: "match", title: "Match", date: "2027-01-04" };
  const state = { selectedDate: source.date, events: [source, existing] };
  const clipboard = createScheduleDayClipboard([source]);

  for (const date of [existing.date, "2027-01-05", existing.date]) {
    pasteScheduleClipboard(state, clipboard, { date, appendOnly: true });
  }

  expect(state.selectedDate).toBe(source.date);
  expect(state.events.slice(0, 2)).toEqual([source, existing]);
  expect(state.events.slice(2)).toMatchObject([
    { title: "Training", date: existing.date },
    { title: "Training", date: "2027-01-05" },
  ]);
  expect(new Set(state.events.map((event) => event.id)).size).toBe(4);
});

test("Schedule day blocks preserve offsets across DST, empty days, note-only dates and manual order", () => {
  const match = { id: "m", date: "2027-03-15", type: "match", title: "NCC - Boston", time: "19:00", note: "Home", plannerOrder: 2 };
  const photos = { id: "p", date: match.date, type: "other", title: "Photos", color: "rose", plannerOrder: 1 };
  const notes = { "2027-03-14": "Staff only", [match.date]: "Kickoff: 19:00 ET" };
  const block = createScheduleDaysClipboard(
    [match.date, "2027-03-13", "2027-03-14"], date => date === match.date ? [match, photos] : [], notes
  );
  match.title = "Changed later";
  notes[match.date] = "Changed later";
  expect(getScheduleClipboardText(block)).toContain("Photos\n19:00 - NCC - Boston - Home\nKickoff: 19:00 ET");
  expect(getSchedulePasteTargets(block, ["2027-04-02", "2027-04-04"])).toEqual([]);
  const targets = getSchedulePasteTargets(block, ["2027-12-30"]);
  expect(targets.map(item => item.date)).toEqual(["2027-12-30", "2027-12-31", "2028-01-01"]);
  const state = {
    events: [{ id: "a", date: "2028-01-01", type: "training", title: "Lift" }],
    dayNotes: { "2027-12-30": "Unchanged", "2027-12-31": "Meeting" },
  };
  for (const { date, content } of [...targets, ...targets]) {
    pasteScheduleClipboard(state, content, { date, appendOnly: true });
  }
  expect(state.dayNotes).toEqual({
    "2027-12-30": "Unchanged", "2027-12-31": "Meeting\nStaff only", "2028-01-01": "Kickoff: 19:00 ET",
  });
  expect(sortSchedulePlannerEvents(state.events)).toMatchObject([
    { id: "a", title: "Lift" },
    { title: "Photos", type: "other", color: "rose", date: "2028-01-01" },
    { title: "NCC - Boston", type: "match", time: "19:00", note: "Home", date: "2028-01-01" },
  ]);
  expect(state.events.every(event => !["m", "p"].includes(event.id))).toBe(true);
});

test("Schedule copying just a note keeps existing plans, and a cancelled replacement also leaves notes intact", () => {
  const date = "2027-02-13";
  const plan = { id: "home", date, type: "match", title: "NCC - Denver" };
  const state = { selectedDate: date, events: [plan], dayNotes: { [date]: "Staff" } };
  const note = createScheduleDaysClipboard(["2027-01-20"], () => [], { "2027-01-20": "Bus at 10" });
  pasteScheduleClipboard(state, note);
  pasteScheduleClipboard(state, createScheduleDayClipboard([{ ...plan, title: "Different plan" }], "Other"));
  expect(state.events).toEqual([plan]);
  expect(state.dayNotes[date]).toBe("Staff\nBus at 10");
  expect(createScheduleDaysClipboard([date], () => [], {})).toBeNull();
});

test("Schedule edit refuses duplicate merge until removal is confirmed", () => {
  const state = {
    selectedYear: 2026,
    selectedMonthIndex: 4,
    selectedDate: "2026-05-12",
    events: [
      { id: "existing", date: "2026-05-12", time: "10:00", type: "training", title: "Training" },
      { id: "editing", date: "2026-05-12", time: "11:00", type: "meeting", title: "Meeting" },
    ],
  };
  const values = {
    date: "2026-05-12",
    time: "10:00",
    type: "training",
    title: "Training",
    note: "",
  };

  expect(upsertScheduleEventFromValues(state, values, "editing")).toMatchObject({
    changed: false,
    confirmationRequired: true,
    duplicateEventId: "existing",
  });
  expect(state.events.map((event) => event.id)).toEqual(["existing", "editing"]);

  expect(
    upsertScheduleEventFromValues(state, values, "editing", { allowDuplicateRemoval: true })
  ).toMatchObject({ changed: true });
  expect(state.events.map((event) => event.id)).toEqual(["existing"]);
});
