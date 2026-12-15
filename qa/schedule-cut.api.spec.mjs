import { expect, test } from "@playwright/test";
import { createScheduleDaysClipboard, getSchedulePasteTargets } from "../src/modules/schedule/schedule-actions.mjs";
import { asScheduleCut, prepareScheduleMove } from "../src/modules/schedule/schedule-cut.mjs";
import { createScheduleWorkspaceController } from "../src/modules/schedule/schedule-controller.mjs";
import { createDefaultScheduleState } from "../src/modules/schedule/schedule-state.mjs";
import { sortSchedulePlannerEvents } from "../src/modules/schedule/events.mjs";

const matchDay = "2027-03-13";
const noteDay = "2027-03-15";

function fixture() {
  const state = {
    ...createDefaultScheduleState(new Date(2027, 2, 13)),
    events: [
      { id: "match", date: matchDay, title: "NCC - Denver", type: "match", note: "Home", time: "19:00", plannerOrder: 2 },
      { id: "photo", date: matchDay, title: "Team photos", type: "other", color: "rose", plannerOrder: 1 },
      { id: "lift", date: "2027-04-01", title: "Lift", type: "training" },
    ],
    dayNotes: { [matchDay]: "Kickoff: 19:00 ET", [noteDay]: "Staff note", "2027-04-01": "Morning gym" },
  };
  const getEventsForDate = date => state.events.filter(event => event.date === date);
  const cut = asScheduleCut(createScheduleDaysClipboard([noteDay, matchDay], getEventsForDate, state.dayNotes));
  const move = dates => prepareScheduleMove(state, cut, getSchedulePasteTargets(cut, dates));
  return { state, getEventsForDate, move };
}

test("Cut pairs marked dates, moves a note-only day and preserves IDs, activity metadata and destination notes", () => {
  const { state, move } = fixture();
  const before = structuredClone(state);
  const { draft, changedDays } = move(["2027-05-02", "2027-04-01"]);
  expect(state).toEqual(before);
  expect(changedDays).toBe(2);
  expect(draft.dayNotes).toEqual({
    "2027-04-01": "Morning gym\nKickoff: 19:00 ET", "2027-05-02": "Staff note",
  });
  expect(sortSchedulePlannerEvents(draft.events)).toMatchObject([
    { id: "lift", date: "2027-04-01" },
    { id: "photo", date: "2027-04-01", color: "rose" },
    { id: "match", date: "2027-04-01", time: "19:00", note: "Home", title: "NCC - Denver" },
  ]);
  expect(move(["2027-12-31"]).draft.dayNotes["2028-01-02"]).toBe("Staff note");
});

test("Cut rejects stale sources, duplicate destinations and count mismatches without a partial move", () => {
  const { state, move } = fixture();
  expect(move([matchDay, noteDay])).toEqual({ changedDays: 0 });
  expect(move(["2027-04-01", "2027-04-02", "2027-04-03"]).error).toBeTruthy();
  state.events.push({ ...state.events[0], date: "2027-04-01", id: "other-match" });
  const before = structuredClone(state);
  expect(move(["2027-04-01"])).toEqual({ error: expect.stringContaining("Nothing moved") });
  expect(state).toEqual(before);
  state.dayNotes[noteDay] = "Updated since cut";
  expect(move(["2027-05-01"]).stale).toBe(true);
  state.dayNotes[noteDay] = "Staff note";
  state.events[0].time = "20:00";
  expect(move(["2027-05-01"]).stale).toBe(true);
});

test("Native cut leaves editing alone, rechecks write access and never syncs before paste", () => {
  const { state, getEventsForDate } = fixture();
  const handlers = {};
  const writes = [];
  let canEdit = true;
  const controller = createScheduleWorkspaceController({
    document: { addEventListener: (name, fn) => { handlers[name] = fn; } },
    window: {}, renderer: { renderWorkspace() {} },
    getState: () => state, getEventsForDate, isActive: () => true, canEdit: () => canEdit,
    isEditableKeyboardTarget: target => target === "textarea",
    writeState: options => { if (options.syncCentral !== false) writes.push(options); },
  });
  controller.bind();
  let text = "";
  const event = { type: "cut", clipboardData: { setData: (_, value) => { text = value; } } };
  handlers.cut({ ...event, target: "textarea" });
  expect(controller.getUiState().clipboard).toBeNull();
  handlers.cut(event);
  expect(text).toContain("Kickoff: 19:00 ET");
  controller.selectDate("2027-05-01");
  canEdit = false;
  handlers.paste({});
  expect(getEventsForDate(matchDay)).toHaveLength(2);
  expect(writes).toHaveLength(0);
  controller.render();
  expect(controller.getUiState().clipboard).toBeNull();
  canEdit = true;
  controller.selectDate(matchDay);
  handlers.cut(event);
  controller.selectDate("2027-05-01");
  handlers.paste({});
  expect(writes).toHaveLength(1);
  expect(getEventsForDate(matchDay)).toHaveLength(0);
  expect(getEventsForDate("2027-05-01")).toHaveLength(2);
  expect(controller.getUiState().clipboard).toBeNull();
});
