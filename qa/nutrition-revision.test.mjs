import { test } from "node:test";
import assert from "node:assert/strict";
import notices from "../api/_lib/nutrition-notices.js";
import contract from "../api/_lib/nutrition-contract.js";
import { newWeek } from "../src/modules/nutrition/nutrition-state.mjs";
import { mergeDraft } from "../src/modules/nutrition/nutrition-merge.mjs";

const player = "player/77";
const weeks = ["2027-01-11", "2027-01-18", "2027-01-25"];
const keys = weeks.map(week => player + "/" + week);
function sample() {
  const live = newWeek();
  live[0][1] = ["12:30", "Club", "Private meal", "", "", ""];
  return { d: {}, p: {}, plans: Object.fromEntries(keys.map(key => [key, { live: structuredClone(live),
    range: ["2027-01-11", "2027-01-31"] }])), t: {}, b: null, saved: [], foods: [] };
}
function check(after, date, title = "Your plan was updated") {
  const events = notices.noticeLog({ version: 3, data: sample() }, after);
  assert.equal(events.length, 1);
  const [{ publishedAt, ...entry }] = events;
  assert.deepEqual(entry, { id: "3-0", kind: "personal", date, title, player });
  if (after.plans[keys[2]]?.live && date >= weeks[2]) assert.ok(publishedAt);
  else assert.equal(publishedAt, undefined);
}

test("A gap, last-week revision and complete expiry link to the first affected date", () => {
  const data = sample();
  delete data.plans[keys[1]];
  check(data, weeks[1]);
  data.plans = {};
  check(data, weeks[0], "Your plan ended");
  const edited = sample();
  edited.plans[keys[2]].live[0][1][0] = "15:00";
  check(edited, weeks[2]);
  edited.plans[keys[2]].live[0][1][0] = "12:30";
  edited.plans[keys[2]].live[4][7] = ["17:00", "Hotel", "Snack", "", "", ""];
  check(edited, "2027-01-29");
});

test("Shortening a linked plan produces one update, separate plans end separately", () => {
  const data = sample();
  delete data.plans[keys[2]];
  for (const plan of Object.values(data.plans)) plan.range[1] = "2027-01-24";
  check(data, weeks[2]);
  const before = sample();
  delete before.plans[keys[2]].range;
  const after = structuredClone(before);
  delete after.plans[keys[2]];
  const [event] = notices.noticeLog({ version: 8, data: before }, after);
  assert.equal(event.date, weeks[2]);
  assert.equal(event.title, "Your plan ended");
});

test("Only valid adjustment indices can be resolved and archived players stay read-only", () => {
  const before = sample();
  before.plans[keys[0]].chat = ["Adjustment", "Question"].map(type => ({ type, text: "Meal", n: weeks[0] }));
  const after = structuredClone(before);
  const plan = after.plans[keys[0]];
  plan.resolved = [0];
  assert.ok(contract.validDocument(after));
  assert.ok(contract.validChanges(before, after, [{ id: player }]));
  assert.ok(!contract.validChanges(before, after, []));
  for (const invalid of [[0, 0], [1], [3], [-1], ["0"], true]) {
    plan.resolved = invalid;
    assert.ok(!contract.validDocument(after));
  }
});

test("A receipt can coexist with a local private draft without replaying publication or overwriting edits", () => {
  const base = sample(), next = sample(), current = sample();
  next.plans[keys[0]].draft = newWeek();
  current.plans[keys[0]].ack = true;
  current.plans[keys[0]].chat = [{ type: "Question", n: weeks[0], text: "Time?" }];
  current.plans[keys[0]].pending = true;
  const merged = mergeDraft("savePersonal", base, next, current);
  assert.deepEqual(merged.plans[keys[0]], { ...current.plans[keys[0]], draft: newWeek() });
  for (const op of ["publish", "send", "confirmShare", "endYes", "updateOrder"]) {
    assert.equal(mergeDraft(op, base, next, current), undefined);
  }
  current.plans[keys[0]].draft = newWeek();
  assert.equal(mergeDraft("savePersonal", base, next, current), undefined);
});
