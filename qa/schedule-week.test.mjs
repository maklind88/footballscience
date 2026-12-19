import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml } from "../src/core/runtime-ui-helpers.mjs";
import { renderScheduleWeek, shiftScheduleWeek } from "../src/modules/schedule/schedule-week.mjs";

const selectedDate = "2027-01-16";
const state = { selectedDate, dayNotes: { [selectedDate]: "<private & note>" } };
const match = { type: "match", title: "Home game", time: "16:00" };
const training = { type: "training", title: "Activation", time: "09:00" };
const session = date => date === selectedDate ? {
  minutes: 15, blocks: [{ title: "Rondo <4v2>", minutes: 15, tacticalElements: [{ type: "ball" }] }],
} : null;

function render(events, sources = {}) {
  return renderScheduleWeek(state, {
    getEventsForDate: date => date === selectedDate ? events : [],
    ...sources,
  }, escapeHtml).html;
}

function detailOf(html) {
  return html.split('<article id="scheduleWeekDetail"')[1];
}

test("Empty days have no placeholder and a note-only day keeps its indicator on the left", () => {
  const html = render([]);
  assert.doesNotMatch(html, /No activities|private &amp; note|<private/);
  assert.match(html, /data-week-note="2027-01-16"/);
  assert.equal(html.match(/data-week-note=/g).length, 1);
  assert.doesNotMatch(html, />(Day )?[Nn]ote</);
  assert.doesNotMatch(detailOf(html), /data-week-note/);
});

test("The selected day only supplies its date and agenda slot, independent of planner access or content", () => {
  const detail = detailOf(render([]));
  assert.match(detail, /<time datetime="2027-01-16">Saturday 16 January<\/time>/);
  assert.match(detail, /data-schedule-agenda="2027-01-16" aria-label="Team agenda" hidden><\/section>/);
  for (const events of [[training], [match, training], [{ ...match, note: "Local note" }]]) {
    const html = render(events, { getSessionSnapshot: session, renderVisual: () => assert.fail("Unexpected drawing") });
    assert.equal(detailOf(html), detail);
    assert.equal(detailOf(render(events)), detail);
    assert.doesNotMatch(html, /data-schedule-open-session-date|Session plan|Rondo|Local note/);
  }
});

test("Week omits redundant category badges even when the matching activity comes second", () => {
  const plan = { ...training, title: "Training" };
  const lift = { ...training, title: "Lift", time: "08:00" };
  for (const events of [[plan], [lift, plan], [{ ...plan, title: "  TRAINING  " }]]) {
    const html = render(events);
    assert.doesNotMatch(html, /class="schedule-week-tag/);
    assert.equal(html.replace(/<[^>]+>/g, "").match(/\bTraining\b/gi).length, 1);
  }
  assert.match(render([training]), /class="schedule-week-tag is-training">Training<\/span>/);
});

test("Week retains match-day badges only on the left when Training is already named", () => {
  for (const md of ["MD-2", "MD", "MD+2"]) {
    const html = render([{ ...training, title: "Training" }], {
      getMatchDay: date => date === selectedDate ? md : "",
    });
    assert.ok(html.includes(`class="schedule-week-tag is-training">${md}</span>`));
    assert.equal(html.match(/\bTraining\b/g).length, 1);
    assert.doesNotMatch(detailOf(html), /schedule-week-tag|Training|MD/);
  }
});

test("Week honours the Planner order ahead of time, title and activity priority", () => {
  const html = render([
    { ...match, plannerOrder: 3 },
    { type: "training", title: "Lift", time: "08:00", plannerOrder: 2 },
    { ...training, title: "Training", note: "Pitch 2", plannerOrder: 1 },
  ], { getMatchDay: () => "Match Day +2" });
  const row = html.split('data-schedule-week-date="2027-01-16"')[1].split("</button>")[0];
  assert.match(row.replace(/<[^>]+>/g, "").replace(/\s+/g, " "), /Training Lift Home game/);
  assert.equal(html.match(/data-week-note=/g).length, 1);
  assert.match(row, /MD\+2/);
  assert.doesNotMatch(detailOf(html), /Training|Lift|Home game|09:00|Pitch 2|MD\+2/);
  assert.doesNotMatch(html, /\+2 more/);
});

test("Week keeps distinct sessions with the same title and different times", () => {
  const html = render([{ ...training, time: "15:00" }, training]);
  assert.doesNotMatch(html, /09:00|15:00/);
  assert.equal(html.match(/Activation/g).length, 2);
});

test("A match with morning practice follows time order without adding session details", () => {
  const html = render([training, match], { getSessionSnapshot: session });
  assert.match(html, /Activation.*Home game/s);
  assert.doesNotMatch(html, /09:00|16:00|15 min|Rondo|data-schedule-open-session-date/);
});

test("Existing blocks never populate the team agenda on an unscheduled day", () => {
  const html = render([], { getSessionSnapshot: session });
  assert.match(html, /Unscheduled session/);
  assert.equal(detailOf(html), detailOf(render([])));
  assert.doesNotMatch(html, /is-training|Session without scheduled training|Rondo/);
});

test("A training keeps its name, day note and MD badge without showing session minutes", () => {
  for (const getSessionSnapshot of [session, () => null]) {
    const html = render([training], { getSessionSnapshot, getMatchDay: () => "Match Day -2" });
    assert.match(html, /is-training">Activation<\/span>/);
    assert.match(html, /data-week-note="2027-01-16"/);
    assert.match(html, /is-training">MD-2<\/span>/);
    assert.doesNotMatch(html, /15 min|No blocks planned yet|Session plan|schedule-week-blocks|schedule-week-picture|data-schedule-open-session-date/);
  }
});

test("Week navigation keeps the weekday across calendar boundaries and changes of clock", () => {
  assert.equal(shiftScheduleWeek("2026-12-31", 1), "2027-01-07");
  assert.equal(shiftScheduleWeek("2026-03-11", -1), "2026-03-04");
  assert.equal(shiftScheduleWeek("2026-10-28", 1), "2026-11-04");
  assert.equal(shiftScheduleWeek("2028-02-22", 1), "2028-02-29");
});
