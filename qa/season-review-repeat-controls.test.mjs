import assert from "node:assert/strict";
import test from "node:test";
import { applyReviewCommand } from "../src/modules/season-review/domain.mjs";
import { suggestedNextDate } from "../src/modules/season-review/cadence.mjs";
import { frequency } from "../src/modules/season-review/ui.mjs";

const season = { id: "this", startsOn: "2031-08-01", endsOn: "2032-06-30" };
const note = { id: "note", seasonId: season.id, date: season.startsOn, text: "Watch timing" };
const state = { seasons: [season], reflections: [note], followUps: [] };
const activate = fields => applyReviewCommand(state, {
  type: "activate", seasonId: season.id,
  items: [{ reflectionId: note.id, agreement: "Review", blockIds: [], dueDate: "2031-08-15", ...fields }],
}).followUps[0];
const visit = (item, fields) => applyReviewCommand({ ...state, followUps: [item] }, {
  type: "checkin", id: item.id, action: "Updated", decision: "adjust", date: "2031-08-16",
  nextDate: "2031-09-11", seasonId: season.id, ...fields,
}).followUps[0];

test("Custom intervals require positive integers and never invent a new due date across a season boundary", () => {
  for (const intervalDays of [undefined, NaN, 0, -4, 2.5, "10", Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => activate({ cadence: "custom", intervalDays }), { status: 400 });
    assert.throws(() => visit(activate({}), { nextCadence: "custom", nextIntervalDays: intervalDays }), { status: 400 });
  }
  const plan = activate({ cadence: "custom", intervalDays: 10 });
  assert.equal(frequency(plan), "Every 10 days");
  assert.equal(suggestedNextDate(plan, "2031-08-11", season), "2031-08-25");
  assert.equal(suggestedNextDate(plan, "2031-08-25", season), "2031-09-04");
  assert.equal(suggestedNextDate(plan, season.endsOn, season), "");
  assert.equal(suggestedNextDate({ ...plan, intervalDays: Number.MAX_SAFE_INTEGER }, plan.dueDate, season), "");
  assert.equal(frequency({ ...plan, intervalDays: 1 }), "Daily");
  assert.deepEqual(plan.history, []);
});

test("Repeated adjustments preserve the original dates, reasoning, next focus and calendar anchor", () => {
  const original = activate({ cadence: "weekly" });
  const custom = visit(original, { nextCadence: "custom", nextIntervalDays: 4, rationale: "  Give space ", nextFocus: "Crosses" });
  assert.equal(custom.intervalDays, 4);
  assert.equal(custom.dueDate, "2031-09-11");
  assert.equal(custom.history[0].previousCadence, "weekly");
  assert.equal(custom.history[0].rationale, "Give space");
  assert.equal(custom.history[0].nextFocus, "Crosses");
  const monthly = visit(custom, { date: "2031-09-11", nextDate: "2031-10-31", nextCadence: "monthly" });
  assert.equal(monthly.intervalDays, undefined);
  assert.equal(monthly.history[1].previousIntervalDays, 4);
  assert.deepEqual(monthly.history[0], custom.history[0]);
  assert.equal(suggestedNextDate(monthly, "2031-10-31", season), "2031-11-30");
  const once = visit(monthly, { date: "2031-10-31", nextDate: "2031-11-07", nextCadence: "" });
  assert.equal(once.cadence, undefined);
  assert.equal(suggestedNextDate(once, "2031-11-07", season), "");
  assert.deepEqual(original.history, []);
  assert.equal(original.dueDate, "2031-08-15");
});

test("Private check-in prompts remain optional and cannot alter the source or the previous history", () => {
  const plan = activate({});
  const row = visit(plan, { rationale: " ", nextFocus: "", history: ["forged"], reflectionId: "forged" });
  assert.equal(row.reflectionId, note.id);
  assert.equal(row.history.length, 1);
  assert.equal(row.history[0].rationale, undefined);
  assert.equal(row.history[0].nextFocus, undefined);
  for (const fields of [{ rationale: {} }, { nextFocus: "a".repeat(2001) }, { nextCadence: "bad" },
    { nextCadence: "matches-5" }, { nextIntervalDays: 10 }, { decision: "close", nextCadence: "weekly" }]) {
    assert.throws(() => visit(plan, fields), { status: 400 });
  }
});

test("Note match follow-ups require a valid first milestone and a confirmed, dated review", () => {
  const match = { cadence: "matches-5", dueDate: "", firstMatch: 10 };
  for (const firstMatch of [undefined, -5, 0, 1, 5.5, "10", Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => activate({ ...match, firstMatch }), { status: 400 });
  }
  assert.throws(() => activate({ ...match, dueDate: season.startsOn }), { status: 400 });
  const item = activate(match);
  assert.equal(item.nextMatch, 10);
  assert.throws(() => visit(item, { nextDate: "", nextCadence: "weekly" }), { status: 400 });
  assert.throws(() => visit(item, { nextDate: "", date: "" }), { status: 400 });
  const saved = visit(item, { nextDate: "", nextMatch: 999, rationale: "Reason", nextFocus: "Plan" });
  assert.equal(saved.nextMatch, 15);
  assert.equal(saved.history[0].scheduledMatch, 10);
  assert.equal(saved.history[0].rationale, "Reason");
  assert.equal(saved.history[0].nextFocus, "Plan");
});
