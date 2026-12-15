import assert from "node:assert/strict";
import test from "node:test";
import { applyCommand } from "../src/modules/sdp/domain.mjs";
import { renderPage } from "../src/modules/sdp/pages.mjs";
import { selectStaff } from "../src/modules/sdp/selectors.mjs";

const start = "2026-12-15", reviewDay = "2026-12-22", due = "2027-01-08";
const original = "The coach answered before the winger replied.";
const followUp = "The winger suggested switching play before the coach replied.";
const apply = (document, command, day) => applyCommand({ document, command, actorId: "lead", now: day + "T12:00:00Z" });
const view = (plan, day) => selectStaff({
  actorId: "lead", staff: [{ id: "coach", name: "QA Assistant", canManage: true }],
  plans: { coach: plan }, privateNotes: {},
}, day);
const reminders = (plan, day) => view(plan, day).attention.filter(item => item.kind === "retention");

function trial() {
  let plan = apply({}, { type: "area", slot: "primary", name: "Coach interventions", startDate: start,
    reviewDate: "2027-04-01", status: "Working on it" }, start);
  const areaId = plan.areas[0].id;
  plan = apply(plan, { type: "experiment", areaId, title: "Give players time", activity: "any",
    behaviour: "Wait after asking a question.", evidence: "The player responds.", startDate: start, reviewDate: reviewDay }, start);
  const experimentId = plan.experiments[0].id;
  plan = apply(plan, { type: "observation", areaId, experimentId, date: start, observation: original }, start);
  const review = { type: "reviewExperiment", id: experimentId, happened: "Players spoke up.", learned: "Give them time." };
  const observation = { type: "observation", areaId, experimentId, retention: true, date: due,
    observation: followUp, context: "Match" };
  return { plan, review, observation, areaId, experimentId };
}

test("Retention is optional and a completed experiment can only schedule a valid future check", () => {
  const { plan, review, observation } = trial();
  for (const retentionDate of [start, reviewDay, "2027-02-29"]) {
    assert.throws(() => apply(plan, { ...review, retentionDate }, reviewDay), { status: 400 });
  }
  const withoutDate = apply(plan, review, reviewDay);
  assert.equal(withoutDate.experiments[0].status, "completed");
  assert.deepEqual(reminders(withoutDate, due), []);
  assert.throws(() => apply(withoutDate, observation, due), { status: 400 });
});

test("The seven-day reminder window includes the deadline and overdue checks, and excludes archived focuses", () => {
  const { plan, review, experimentId, areaId } = trial();
  const reviewed = apply(plan, { ...review, retentionDate: due }, reviewDay);
  assert.equal(reviewed.experiments[0].retentionDate, due);
  assert.deepEqual(reminders(reviewed, "2026-12-31"), []);
  for (const day of ["2027-01-01", due, "2027-01-09"]) {
    const items = reminders(reviewed, day);
    assert.equal(items.length, 1);
    assert.equal(items[0].ref, experimentId);
    assert.equal(items[0].date, due);
    assert.equal(items[0].overdue, day > due);
  }
  const archived = apply(reviewed, { type: "archive", id: areaId }, due);
  assert.deepEqual(reminders(archived, due), []);
});

test("Retention evidence is dated, linked once and compared with the original observation in the profile", () => {
  const { plan, review, observation, experimentId, areaId } = trial();
  const reviewed = apply(plan, { ...review, retentionDate: due }, reviewDay);
  for (const date of ["2027-01-07", "2027-01-09"]) {
    assert.throws(() => apply(reviewed, { ...observation, date }, due), { status: 400 });
  }
  assert.throws(() => apply(reviewed, { ...observation, retention: false }, due), { status: 400 });
  const result = apply(reviewed, observation, due);
  assert.equal(result.observations.length, 2);
  const linked = result.observations.filter(o => o.experimentId === experimentId && o.retention);
  assert.equal(linked.length, 1);
  assert.equal(linked[0].areaId, areaId);
  assert.equal(linked[0].context, "Match");
  assert.equal(linked[0].observation, followUp);
  assert.equal(result.areas[0].status, "Working on it");
  assert.deepEqual(reminders(result, "2027-01-09"), []);
  assert.throws(() => apply(result, observation, "2027-01-09"), { status: 400 });
  const html = renderPage(view(result, due), { page: "staff", person: "coach", filters: {} });
  const comparison = html.split('class="sd-comparison"')[1]?.split("</section>")[0];
  assert.ok(comparison?.includes(original));
  assert.ok(comparison.includes(followUp));
});

test("Moving or removing a reminder preserves the completed experiment and its observations", () => {
  const { plan, review, experimentId } = trial();
  const reviewed = apply(plan, { ...review, retentionDate: due }, reviewDay);
  const move = { type: "reminder", id: experimentId, retentionDate: "2027-01-22" };
  const moved = apply(reviewed, move, due);
  assert.deepEqual(reminders(moved, due), []);
  assert.equal(reminders(moved, move.retentionDate).length, 1);
  const skipped = apply(moved, { ...move, retentionDate: "" }, due);
  assert.deepEqual(reminders(skipped, move.retentionDate), []);
  assert.equal(skipped.experiments[0].status, "completed");
  assert.deepEqual(skipped.observations, plan.observations);
  assert.throws(() => apply(skipped, move, due), { status: 400 });
});
