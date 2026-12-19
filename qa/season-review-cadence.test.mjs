import assert from "node:assert/strict";
import test from "node:test";
import { suggestedNextDate } from "../src/modules/season-review/cadence.mjs";
import { applyReviewCommand, continuationSeasons, targetSeasons } from "../src/modules/season-review/domain.mjs";

const before = { id: "original", startsOn: "2030-07-01", endsOn: "2031-06-30" };
const season = { id: "first", startsOn: "2031-07-01", endsOn: "2032-06-30" };
const after = { id: "second", startsOn: "2032-07-01", endsOn: "2033-06-30" };
const model = {
  seasons: [season, before, after], followUps: [], reflections: [],
  document: { seasonId: before.id, text: "# Private notes\nFirst passage\nSecond passage\nThird passage" },
};
const ordinary = { blockIds: ["b2"], agreement: "Check timing", dueDate: "2032-01-31" };
const milestone = { blockIds: ["b3"], agreement: "Review", cadence: "matches-5", dueDate: "", focus: " Review the film. " };
const apply = (state, command) => ({ ...state, ...applyReviewCommand(state, command) });
const activate = (...items) => apply(model, { type: "activate", seasonId: season.id, items });
const visit = (state, overrides = {}) => apply(state, {
  type: "checkin", seasonId: season.id, id: state.followUps[0].id, date: "2032-01-31",
  action: "Compared clips", decision: "keep", nextDate: "", ...overrides,
});

test("Legacy dates stay manual and unrelated client-supplied fields cannot seed history or match totals", () => {
  const saved = activate({ ...ordinary, nextMatch: 15, history: [{}] }, { ...milestone, nextMatch: 999 });
  const [manual, byMatch] = saved.followUps;
  assert.equal(manual.dueDate, ordinary.dueDate);
  assert.deepEqual(manual.history, []);
  for (const key of ["focus", "cadence", "nextMatch"]) assert.equal(key in manual, false);
  assert.equal(suggestedNextDate(manual, manual.dueDate, season), "");
  assert.throws(() => visit(saved), { status: 400 });
  assert.equal(visit(saved, { nextDate: "2032-02-09" }).followUps[0].dueDate, "2032-02-09");
  assert.equal(byMatch.nextMatch, 5);
  assert.equal(byMatch.focus, "Review the film.");
  assert.deepEqual(byMatch.history, []);
  assert.deepEqual(model.followUps, []);
  assert.equal(saved.document, model.document);
  assert.deepEqual(targetSeasons(saved, null, ["b3"]), [after]);
});

test("Only supported cadences with valid source, date and prompt can be activated", () => {
  for (const item of [
    { ...ordinary, cadence: "daily" }, { ...ordinary, cadence: 7 }, { ...ordinary, focus: "Missing cadence" },
    { ...ordinary, cadence: "monthly", dueDate: "2032-02-31" }, { ...ordinary, cadence: "weekly", dueDate: "" },
    { ...ordinary, cadence: "fortnightly", dueDate: after.startsOn },
    { ...milestone, dueDate: ordinary.dueDate }, { ...milestone, blockIds: ["missing"] },
    { ...milestone, focus: "x".repeat(501) }, { ...milestone, focus: { contact: "hidden" } },
  ]) assert.throws(() => activate(item), { status: 400 });
  assert.throws(() => activate(milestone, milestone), { status: 409 });
  const reflection = { id: "note", seasonId: season.id, date: season.startsOn };
  const withNote = { ...model, reflections: [reflection] };
  const plan = { type: "activate", seasonId: season.id,
    items: [{ ...milestone, blockIds: [], reflectionId: reflection.id }] };
  assert.throws(() => apply(withNote, plan), { status: 400 });
  const weekly = { ...ordinary, blockIds: [], reflectionId: reflection.id, cadence: "weekly" };
  assert.equal(apply(withNote, { ...plan, items: [weekly] }).followUps[0].cadence, "weekly");
});

test("Match counts advance only after a real, confirmed check-in in the same season", () => {
  const initial = activate(milestone);
  const [item] = initial.followUps;
  assert.equal(suggestedNextDate(item, ordinary.dueDate, season), "");
  assert.deepEqual(continuationSeasons(initial, item), []);
  for (const invalid of [
    { date: "" }, { date: before.endsOn }, { action: " " }, { decision: "invalid" },
    { nextDate: "2032-02-01" }, { nextSeasonId: after.id },
    { type: "reschedule", nextSeasonId: after.id, nextDate: after.startsOn },
  ]) assert.throws(() => visit(initial, invalid), { status: 400 });
  const kept = visit(initial, { nextMatch: 30, scheduledMatch: 25 });
  const changed = visit(kept, { date: "2032-03-09", decision: "adjust", effect: "Quicker" });
  assert.equal(changed.followUps[0].nextMatch, 15);
  assert.equal(changed.followUps[0].dueDate, "");
  assert.equal(changed.followUps[0].focus, item.focus);
  assert.throws(() => visit(changed, { date: "2032-03-08" }), { status: 400 });
  const closed = visit(changed, { date: "2032-05-08", decision: "close" });
  const [final] = closed.followUps;
  assert.equal(final.status, "closed");
  assert.equal(final.nextMatch, null);
  assert.equal(final.dueDate, "");
  assert.deepEqual(final.history.map(h => [h.scheduledMatch, h.nextMatch, h.scheduledFor, h.nextDate, h.date]), [
    [5, 10, "", "", "2032-01-31"], [10, 15, "", "", "2032-03-09"], [15, null, "", "", "2032-05-08"],
  ]);
  assert.throws(() => visit(closed), { status: 409 });
  assert.equal(item.nextMatch, 5);
  assert.deepEqual(item.history, []);
});

test("Calendar suggestions skip missed periods and never cross the season boundary", () => {
  const dueDate = "2031-12-31";
  const weekly = activate({ ...ordinary, cadence: "weekly", dueDate }).followUps[0];
  const fortnightly = activate({ ...ordinary, cadence: "fortnightly", dueDate }).followUps[0];
  assert.equal(suggestedNextDate(weekly, "2031-12-29", season), "2032-01-07");
  assert.equal(suggestedNextDate(weekly, "2032-01-07", season), "2032-01-14");
  assert.equal(suggestedNextDate(fortnightly, "2032-01-06", season), "2032-01-14");
  assert.equal(suggestedNextDate(fortnightly, "2032-02-11", season), "2032-02-25");
  for (const invalid of ["", null, "2032-02-30", season.endsOn, after.startsOn, before.endsOn]) {
    assert.equal(suggestedNextDate(weekly, invalid, season), "");
  }
  assert.equal(suggestedNextDate(weekly, dueDate, after), "");
  assert.deepEqual(weekly.history, []);
  assert.deepEqual(fortnightly.history, []);
});

test("A monthly review returns to the original day after a short month. The confirmed date remains editable", () => {
  const saved = activate({ ...ordinary, cadence: "monthly" });
  const first = saved.followUps[0];
  const february = suggestedNextDate(first, first.dueDate, season);
  assert.equal(february, "2032-02-29");
  const kept = visit(saved, { nextDate: february });
  assert.equal(suggestedNextDate(kept.followUps[0], february, season), "2032-03-31");
  assert.equal(suggestedNextDate(kept.followUps[0], "2032-04-01", season), "2032-04-30");
  assert.equal(suggestedNextDate(kept.followUps[0], "2032-04-30", season), "2032-05-31");
  assert.equal(suggestedNextDate(kept.followUps[0], "2032-06-30", season), "");
  const edited = visit(kept, { date: february, nextDate: "2032-03-23" });
  assert.equal(edited.followUps[0].dueDate, "2032-03-23");
  assert.equal(suggestedNextDate(edited.followUps[0], "2032-03-23", season), "2032-04-30");
  assert.equal(edited.followUps[0].history.length, 2);
  assert.equal(edited.followUps[0].history[0].scheduledFor, first.dueDate);
  const moved = visit(saved, { type: "reschedule", nextSeasonId: after.id, nextDate: "2033-02-28" });
  assert.equal(suggestedNextDate(moved.followUps[0], "2033-02-28", after), "2033-03-31");
  assert.deepEqual(moved.followUps[0].history, []);
});
