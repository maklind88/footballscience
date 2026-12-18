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

test("Week honours the Planner order ahead of time, title and activity priority", () => {
  const html = render([
    { ...match, plannerOrder: 3 },
    { type: "training", title: "Lift", time: "08:00", plannerOrder: 2 },
    { ...training, title: "Training", plannerOrder: 1 },
  ]);
  assert.match(html, /<strong>Training<\/strong>\s*<small>09:00 · Lift 08:00 · Home game 16:00 · Note<\/small>/);
  assert.match(html, /<h3>Training<\/h3>/);
  assert.doesNotMatch(html, /\+2 more/);
});

test("A match with a morning practice follows time order and shows duration only on its session", () => {
  const html = render([training, match], { getSessionSnapshot: session });
  assert.match(html, /<h3>Activation<\/h3>/);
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

test("A planned session without blocks opens on the correct day without a placeholder formation", () => {
  const html = render([training], { getSessionSnapshot: () => null, getMatchDay: () => "Match Day -2" });
  assert.match(html, /Training · MD-2/);
  assert.match(html, /No blocks planned yet/);
  assert.doesNotMatch(html, /schedule-week-picture/);
  assert.match(html, /data-schedule-open-session-date="2027-01-16"/);
});

test("Week navigation keeps the weekday across calendar boundaries and changes of clock", () => {
  assert.equal(shiftScheduleWeek("2026-12-31", 1), "2027-01-07");
  assert.equal(shiftScheduleWeek("2026-03-11", -1), "2026-03-04");
  assert.equal(shiftScheduleWeek("2026-10-28", 1), "2026-11-04");
  assert.equal(shiftScheduleWeek("2028-02-22", 1), "2028-02-29");
});
