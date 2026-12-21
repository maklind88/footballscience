import assert from "node:assert/strict";
import test from "node:test";
import { overviewActivity } from "../src/modules/season-review/overview.mjs";

const prior = { id: "prior", label: "Autumn", startsOn: "2030-07-01", endsOn: "2030-12-31" };
const season = { id: "selected", label: "Spring", startsOn: "2031-01-01", endsOn: "2031-06-30" };
const next = { id: "future", label: "Summer", startsOn: "2031-07-01", endsOn: "2031-09-30" };
const today = "2031-02-01";
const follow = (id, dueDate, extra = {}) => ({
  id, dueDate, seasonId: season.id, agreement: id, status: "open", history: [], blockIds: [], ...extra,
});
const match = follow("match-plan", "", { cadence: "matches-5", nextMatch: 10 });
const state = (followUps = [], reflections = []) => ({
  today, season, model: { seasons: [prior, season, next], followUps, reflections },
});

test("Overview separates due, upcoming and earlier work without opening a form or changing the plan", () => {
  const view = state([
    follow("later", "2031-02-02"), follow("now", today), follow("late", "2031-01-18"),
    follow("earlier", "2030-11-30", { seasonId: prior.id }),
    follow("hidden-plan", "2031-07-02", { seasonId: next.id }), follow("finished", today, { status: "closed" }),
  ]);
  const before = structuredClone(view);
  const html = overviewActivity(view);
  assert.match(html, /Due now[\s\S]*Overdue[\s\S]*18 Jan 2031[\s\S]*Today[\s\S]*1 Feb 2031/);
  assert.match(html, /data-sr-action="checkin" data-ref="now"[\s\S]*Upcoming[\s\S]*data-sr-action="open-follow" data-ref="later"/);
  assert.match(html, /Still open from earlier seasons[\s\S]*Autumn[\s\S]*data-sr-action="reschedule" data-ref="earlier"/);
  assert.doesNotMatch(html, /hidden-plan|finished|<form/);
  assert.deepEqual(view, before);
});

test("Only a reached match milestone prompts confirmation, missing or partial schedules never imply a result", () => {
  const view = state([match]);
  for (const count of [undefined, null, 0, 9]) {
    const html = overviewActivity({ ...view, matchCount: () => count });
    assert.match(html, /Upcoming[\s\S]*After match 10/);
    assert.doesNotMatch(html, /Due now|Overdue|played|data-sr-action="checkin"/);
  }
  const html = overviewActivity({ ...view, matchCount: selected => {
    assert.equal(selected, season);
    return 10;
  } });
  assert.match(html, /Due now[\s\S]*Has match 10 been played\?[\s\S]*data-sr-action="checkin"/);
  assert.doesNotMatch(html, /Overdue|Upcoming/);
  const future = overviewActivity({ ...view, today: prior.endsOn, matchCount: () => 20 });
  assert.doesNotMatch(future, /Due now/);
});

test("A full preview keeps the match shortcut and never repeats visible items", () => {
  const view = state([match, ...[3, 5, 4, 6].map(day => follow("day" + day, "2031-02-0" + day))]);
  const html = overviewActivity(view);
  assert.match(html, /day3[\s\S]*day4[\s\S]*day5/);
  assert.doesNotMatch(html, /day6/);
  assert.match(html, /data-sr-action="open-follow" data-ref="match-plan"[^>]*>After match 10 · View match follow-ups/);
  assert.equal(html.match(/data-ref="match-plan"/g).length, 1);
  assert.match(html, /All follow-ups/);
});

test("Show all expands just the six due items, with no duplicate milestone or change to the plan", () => {
  const view = state([
    follow("old", prior.endsOn, { seasonId: prior.id }),
    follow("first-upcoming", "2031-02-02"), follow("second-upcoming", "2031-02-03"),
    follow("closed", today, { status: "closed" }), follow("today", today), match,
    ...[4, 3, 1, 2].map(day => follow("day" + day, "2031-01-0" + day)),
  ]);
  const before = structuredClone(view);
  const render = showAllDue => overviewActivity({ ...view, showAllDue, matchCount: () => 10 });
  const preview = render(false);
  assert.match(preview, /data-sr-action="toggle-due" aria-expanded="false" aria-controls="sr-due-rows">Show all 6/);
  assert.equal(preview.match(/data-sr-action="checkin"/g).length, 2);
  assert.match(preview, /View match follow-ups/);
  const full = render(true);
  assert.match(full, /aria-expanded="true" aria-controls="sr-due-rows">Show less/);
  assert.deepEqual([...full.matchAll(/data-sr-action="checkin" data-ref="([^"]+)"/g)].map(m => m[1]),
    ["day1", "day2", "day3", "day4", "today", "match-plan"]);
  assert.doesNotMatch(full, /View match follow-ups|second-upcoming|closed/);
  assert.equal(full.slice(full.indexOf("sr-agenda-upcoming")), preview.slice(preview.indexOf("sr-agenda-upcoming")));
  assert.deepEqual(view, before);
});

test("A due-only preview fits three items without a toggle and shrinks after check-in", () => {
  const view = state([1, 2, 3, 4].map(i => follow("day" + i, today)));
  assert.match(overviewActivity(view), /Show all 4/);
  view.showAllDue = true;
  view.model.followUps[0].status = "closed";
  const html = overviewActivity(view);
  assert.doesNotMatch(html, /toggle-due|Show less|day1/);
  assert.equal(html.match(/data-sr-action="checkin"/g).length, 3);
});

test("Latest reflections show three active notes from the selected season with safely escaped titles", () => {
  const note = { seasonId: season.id, date: today, category: "Protect" };
  const view = state([follow("x", today, { agreement: "<svg>", contact: "<ref>" })], [
    { ...note, id: "old", text: "Oldest", date: "2031-01-01" },
    { ...note, id: "middle", text: "Middle", date: "2031-01-20" },
    { ...note, id: "first", text: "First", createdAt: "2031-02-01T09:00Z" },
    { ...note, id: "second", text: "<Second>", createdAt: "2031-02-01T11:00Z" },
    { ...note, id: "archived", text: "Archived", archivedAt: today },
    { ...note, id: "other", text: "Elsewhere", seasonId: next.id },
  ]);
  const html = overviewActivity(view, "<aside>Previous</aside>");
  assert.match(html, /&lt;svg&gt;[\s\S]*&lt;ref&gt;[\s\S]*Previous[\s\S]*Latest reflections[\s\S]*&lt;Second&gt;[\s\S]*First[\s\S]*Middle/);
  assert.doesNotMatch(html, /<svg>|<ref>|<Second>|Oldest|Archived|Elsewhere/);
  assert.equal(html.match(/data-sr-action="note"/g).length, 3);
});

test("First use explains how to start without an import and puts no empty panels over a saved original", () => {
  const view = state();
  const html = overviewActivity(view);
  assert.match(html, /Add Reflection/);
  assert.doesNotMatch(html, /Due now|Upcoming|Latest reflections|Import/);
  view.model.document = { seasonId: season.id, text: "Original" };
  assert.equal(overviewActivity(view), "");
});
