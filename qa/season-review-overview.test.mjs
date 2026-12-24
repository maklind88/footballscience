import assert from "node:assert/strict";
import test from "node:test";
import { splitAgenda } from "../src/modules/season-review/overview.mjs";
import { follow as render } from "../src/modules/season-review/follow-list.mjs";

const prior = { id: "prior", label: "Autumn", startsOn: "2030-07-01", endsOn: "2030-12-31" };
const season = { id: "selected", label: "Spring", startsOn: "2031-01-01", endsOn: "2031-06-30" };
const next = { id: "future", label: "Summer", startsOn: "2031-07-01", endsOn: "2031-09-30" };
const today = "2031-02-01";
const follow = (id, dueDate, extra = {}) => ({
  id, dueDate, seasonId: season.id, agreement: id, status: "open", history: [], blockIds: [],
  sourceSeasonId: extra.seasonId || season.id, updatedAt: today, ...extra,
});
const match = follow("match-plan", "", { cadence: "matches-5", nextMatch: 10 });
const state = (followUps = [], reflections = []) => ({
  today, season, model: { actorId: "owner", teamId: "team", clubId: "club", seasons: [prior, season, next], followUps, reflections },
});
const rowIds = html => Array.from(html.matchAll(/data-sr-item="([^"]+)"/g), m => m[1]);

test("Follow-up separates open, earlier and finished work without changing the plan", () => {
  const view = state([
    follow("later", "2031-02-02"), follow("now", today), follow("late", "2031-01-18"),
    follow("earlier", "2030-11-30", { seasonId: prior.id }),
    follow("hidden-plan", "2031-07-02", { seasonId: next.id }), follow("finished", today, { status: "closed" }),
  ]);
  const before = structuredClone(view);
  const { due, upcoming } = splitAgenda(view);
  assert.deepEqual(due.map(f => f.id), ["late", "now"]);
  assert.deepEqual(upcoming.map(f => f.id), ["later"]);
  const html = render(view);
  assert.deepEqual(rowIds(html), ["late", "now", "later", "earlier", "finished"]);
  assert.match(html, /Due now[\s\S]*Overdue · 18 Jan 2031[\s\S]*Today · 1 Feb 2031/);
  assert.match(html, /Upcoming[\s\S]*Still open from earlier seasons[\s\S]*data-sr-action="reschedule" data-ref="earlier"[\s\S]*Closed/);
  assert.doesNotMatch(html, /hidden-plan|<form|data-sr-action="checkin" data-ref="finished"/);
  assert.deepEqual(view, before);
});

test("An earlier open item linked to this season appears once and previous references remain navigable", () => {
  const html = render(state([
    follow("earlier", prior.endsOn, { seasonId: prior.id, sourceSeasonId: season.id }),
    follow("continued", next.startsOn, { seasonId: next.id, sourceSeasonId: season.id, previousFollowId: "earlier" }),
  ]));
  assert.deepEqual(rowIds(html), ["earlier", "continued"]);
  assert.match(html, /Still open from earlier seasons[\s\S]*Continued in later seasons[\s\S]*data-sr-action="open-follow" data-ref="earlier"[^>]*>Previous follow-up · Autumn/);
});

test("Only a reached match milestone prompts confirmation, missing or partial schedules never imply a result", () => {
  const view = state([match]);
  for (const count of [undefined, null, 0, 9]) {
    const html = render({ ...view, matchCount: () => count });
    assert.match(html, /Match follow-ups[\s\S]*After match 10/);
    assert.doesNotMatch(html, /Due now|Overdue|played|Upcoming/);
  }
  const html = render({ ...view, matchCount: selected => {
    assert.equal(selected, season);
    return 10;
  } });
  assert.match(html, /Due now[\s\S]*Has match 10 been played\?[\s\S]*data-sr-action="checkin"/);
  assert.doesNotMatch(html, /Overdue|Upcoming|Match follow-ups/);
  assert.doesNotMatch(render({ ...view, today: prior.endsOn, matchCount: () => 20 }), /Due now/);
});

test("Upcoming calendar rows and separate match milestones stay accessible in order", () => {
  const view = state([match, ...[3, 5, 4, 6].map(day => follow("day" + day, "2031-02-0" + day))]);
  const html = render(view);
  assert.deepEqual(rowIds(html), ["day3", "day4", "day5", "day6", "match-plan"]);
  assert.match(html, /Upcoming[\s\S]*day6[\s\S]*Match follow-ups[\s\S]*After match 10/);
});

test("Show all expands just the six due items with no duplicate milestone or change to the plan", () => {
  const view = state([
    follow("old", prior.endsOn, { seasonId: prior.id }),
    follow("first-upcoming", "2031-02-02"), follow("second-upcoming", "2031-02-03"),
    follow("closed", today, { status: "closed" }), follow("today", today), match,
    ...[4, 3, 1, 2].map(day => follow("day" + day, "2031-01-0" + day)),
  ]);
  const before = structuredClone(view);
  const preview = render({ ...view, matchCount: () => 10 });
  const remaining = ["first-upcoming", "second-upcoming", "old", "closed"];
  assert.match(preview, /data-sr-action="toggle-due"\s+aria-expanded="false" aria-controls="sr-due-rows">Show all 6/);
  assert.deepEqual(rowIds(preview), ["day1", "day2", "day3", ...remaining]);
  const full = render({ ...view, showAllDue: true, matchCount: () => 10 });
  assert.match(full, /aria-expanded="true" aria-controls="sr-due-rows">Show less/);
  assert.deepEqual(rowIds(full), ["day1", "day2", "day3", "day4", "today", "match-plan", ...remaining]);
  assert.equal(full.slice(full.indexOf("sr-agenda-upcoming")), preview.slice(preview.indexOf("sr-agenda-upcoming")));
  assert.deepEqual(view, before);
});

test("A due-only preview fits three items without a toggle after a check-in", () => {
  const view = state([1, 2, 3, 4].map(i => follow("day" + i, today)));
  assert.match(render(view), /Show all 4/);
  view.showAllDue = true;
  view.model.followUps[0].status = "closed";
  const html = render(view);
  assert.doesNotMatch(html, /toggle-due|Show less/);
  assert.equal(html.match(/data-sr-action="checkin"/g).length, 3);
  assert.match(html, /Closed[\s\S]*data-sr-item="day1"/);
});

test("One disclosure protects the compact row, escapes details and preserves check-in anchors", () => {
  const view = state([follow("x", today, {
    agreement: "<svg>", contact: "<ref>", focus: "<goal>", reflectionId: "note",
    history: [
      { id: "a", date: today, action: "<first>", link: {}, summary: { actorId: "other", topic: "Next season", text: "Foreign" } },
      { id: "b", date: today, action: "<last>", summary: { topic: "Next season", text: "<draft>" } },
    ],
  })], [{ id: "note", seasonId: season.id, text: "Private note" }]);
  view.model.idpEnabled = true;
  const html = render(view);
  assert.doesNotMatch(html, /<svg>|<ref>|<goal>|<first>|<last>|<draft>|Foreign|Private note/);
  const [row, details] = html.split("</summary>");
  assert.match(row, /<details class="sr-follow-detail">\s*<summary>[\s\S]*&lt;svg&gt;/);
  assert.doesNotMatch(row, /&lt;ref&gt;|&lt;goal&gt;|source-note|Check-in history/);
  assert.match(details, /&lt;ref&gt;[\s\S]*&lt;goal&gt;[\s\S]*data-sr-action="source-note" data-ref="note"/);
  assert.match(details, /Check-in history \(2\)[\s\S]*data-sr-entry="1"[\s\S]*&lt;last&gt;[\s\S]*&lt;draft&gt;[\s\S]*data-ref="x\/b"[\s\S]*data-sr-entry="0"[\s\S]*&lt;first&gt;[\s\S]*data-sr-action="evidence" data-ref="x\/0"/);
  assert.doesNotMatch(details, /data-ref="x\/a"/);
});

test("First use points to reflections without requiring an import or displaying a saved original", () => {
  const view = state();
  const html = render(view);
  assert.match(html, /No follow-ups yet[\s\S]*View reflections/);
  assert.doesNotMatch(html, /Due now|Upcoming|Import/);
  view.model.document = { seasonId: season.id, text: "Original" };
  assert.equal(render(view), html);
});
