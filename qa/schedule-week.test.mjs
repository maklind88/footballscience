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

test("Empty days have no placeholder and a note-only day keeps its heading and text", () => {
  const html = render([]);
  assert.doesNotMatch(html, /No activities/);
  assert.match(html, /<strong>Day note<\/strong>\s*<\/span>/);
  assert.match(html, /<h3>Day note<\/h3>/);
  assert.match(html, /&lt;private &amp; note&gt;/);
});

test("Schedule-only readers see events and notes without the Session link, minutes or drawing", () => {
  const html = render([training], { renderVisual: () => assert.fail("Unexpected drawing") });
  assert.match(html, /Activation/);
  assert.match(html, /&lt;private &amp; note&gt;/);
  assert.doesNotMatch(html, /data-schedule-open-session-date|Session plan|<private/);
});

test("Week omits redundant category badges even when the matching activity comes second", () => {
  const plan = { ...training, title: "Training" };
  const lift = { ...training, title: "Lift", time: "08:00" };
  for (const events of [[plan], [lift, plan], [{ ...plan, title: "  TRAINING  " }]]) {
    const html = render(events);
    assert.doesNotMatch(html, /class="schedule-week-tag/);
    assert.equal(html.replace(/<[^>]+>/g, "").match(/\bTraining\b/gi).length, 2);
  }
  assert.match(render([training]), /class="schedule-week-tag is-training">Training<\/span>/);
});

test("Week retains match-day badges in both panels when Training is already named", () => {
  for (const md of ["MD-2", "MD", "MD+2"]) {
    const html = render([{ ...training, title: "Training" }], {
      getMatchDay: date => date === selectedDate ? md : "",
    });
    for (const panel of html.split('<article id="scheduleWeekDetail"')) {
      assert.ok(panel.includes(`class="schedule-week-tag is-training">${md}</span>`));
      assert.equal(panel.match(/\bTraining\b/g).length, 1);
    }
  }
});

test("Week honours the Planner order ahead of time, title and activity priority", () => {
  const html = render([
    { ...match, plannerOrder: 3 },
    { type: "training", title: "Lift", time: "08:00", plannerOrder: 2 },
    { ...training, title: "Training", note: "Pitch 2", plannerOrder: 1 },
  ], { getMatchDay: () => "Match Day +2" });
  const row = html.split('data-schedule-week-date="2027-01-16"')[1].split("</button>")[0];
  assert.match(row.replace(/<[^>]+>/g, "").replace(/\s+/g, " "), /Training 09:00 Lift 08:00 Home game 16:00 Note/);
  const detail = html.split('<article id="scheduleWeekDetail"')[1];
  assert.match(detail, /MD\+2/);
  assert.match(detail, /<\/header>\s*<ol class="schedule-week-summary">/);
  assert.match(detail, /Training.*09:00.*Pitch 2.*Lift.*08:00.*Home game.*16:00/s);
  for (const value of ["Training", "Lift", "Home game", "09:00", "Pitch 2"]) {
    assert.equal(detail.split(value).length - 1, 1, value);
  }
  assert.doesNotMatch(html, /\+2 more/);
});

test("Week keeps distinct sessions with the same title and different times", () => {
  const html = render([{ ...training, time: "15:00" }, training]);
  const detail = html.split('<article id="scheduleWeekDetail"')[1];
  assert.match(detail, /Activation.*09:00.*Activation.*15:00/s);
  assert.equal(detail.match(/Activation/g).length, 2);
});

test("A match with a morning practice follows time order and shows duration only on its session", () => {
  const html = render([training, match], { getSessionSnapshot: session });
  const agenda = html.split('<ol class="schedule-week-summary">')[1].split("</ol>")[0];
  assert.match(agenda.replace(/<[^>]+>/g, ""), /Activation.*Home game/s);
  assert.doesNotMatch(html, /16:00 · 15 min/);
  assert.match(html, /Session plan · 15 min/);
  assert.match(html, /Rondo &lt;4v2&gt;/);
  assert.match(html, /09:00/);
  assert.match(html, /data-schedule-open-session-date="2027-01-16"/);
});

test("Existing blocks remain accessible without implying a scheduled training", () => {
  const html = render([], { getSessionSnapshot: session });
  assert.match(html, /Unscheduled session/);
  assert.match(html, /Session without scheduled training/);
  assert.doesNotMatch(html, /is-training/);
});

test("A planned session without blocks can still open without showing an empty plan", () => {
  const html = render([training], { getSessionSnapshot: () => null, getMatchDay: () => "Match Day -2" });
  assert.match(html, /Training · MD-2/);
  assert.doesNotMatch(html, /No blocks planned yet|Session plan|schedule-week-blocks|schedule-week-picture/);
  assert.match(html, /data-schedule-open-session-date="2027-01-16"/);
});

test("Week navigation keeps the weekday across calendar boundaries and changes of clock", () => {
  assert.equal(shiftScheduleWeek("2026-12-31", 1), "2027-01-07");
  assert.equal(shiftScheduleWeek("2026-03-11", -1), "2026-03-04");
  assert.equal(shiftScheduleWeek("2026-10-28", 1), "2026-11-04");
  assert.equal(shiftScheduleWeek("2028-02-22", 1), "2028-02-29");
});
