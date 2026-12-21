import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/modules/season-review/document.mjs";
import { reflectionList, reflections } from "../src/modules/season-review/search.mjs";

const seasons = ["2030", "2031"].map(id => ({
  id, label: "Season " + id, startsOn: id + "-01-01", endsOn: id + "-12-31",
}));
const markdown = [
  "# Del B – Example 2030", "## 1. Turnovers", "Look for **narrow** gaps", "- [ ] Check spacing",
  "| Area | Timing |", "|---|---|", "| Zone | Before kickoff |",
].join("\n");
const parsed = parseDocument(markdown);
const document = { seasonId: "2030", text: markdown };
const prior = {
  id: "old", seasonId: "2030", date: "2030-05-01", text: "More balls",
  source: "Captain", area: "1", category: "Protect", rationale: "Shorter queues",
};
const current = {
  id: "new", seasonId: "2031", date: "2031-01-14", text: "Säkra uppspel",
  decision: "Add cones", rationale: "New pitch", lesson: "Double the width",
  category: "Develop", source: "Player", area: "4", revisions: [
    { text: "Initial design", rationale: "Wind direction", updatedAt: "2031-01-15T12:00:00Z" },
    { text: "Revised design", decision: "Add cones", updatedAt: "2031-01-17T12:00:00Z" },
  ],
};
const follow = {
  id: "follow", reflectionId: "old", sourceSeasonId: "2030", seasonId: "2031",
  agreement: "Confirm numbers", dueDate: "2031-04-01", contact: "Kit manager", history: [
    { seasonId: "2030", date: "2030-10-10", action: "Arrived early", effect: "Quicker starts", decision: "adjust" },
    { seasonId: "2031", date: "2031-02-01", action: "Set up pens", effect: "No delays", decision: "keep" },
  ],
};
const model = {
  actorId: "coach", clubId: "club", teamId: "first", seasons, document,
  reflections: [prior, current], followUps: [follow],
};
function results(search = "", filters = {}, extra = {}) {
  return reflectionList({ model, parsed, filters: { search, ...filters }, season: seasons[1], ...extra });
}

test("Reflections opens on this season's notes with optional filters and no full-document dump", () => {
  const parsedBySeason = { get() { assert.fail("Opening the journal must not parse a document"); } };
  const html = reflections({ model, season: seasons[1], filters: {}, parsedBySeason });
  assert.match(html, /type="search"/);
  assert.match(html, /<summary>Filters<\/summary>/);
  assert.match(html, /Search across seasons/);
  assert.match(html, /Säkra uppspel/);
  assert.doesNotMatch(html, /More balls|Turnovers|Confirm numbers|Initial design|checked/);
  assert.match(results(" ", { allSeasons: true }), /Open Season 2030/);
  assert.doesNotMatch(results(" ", { allSeasons: true }), /kickoff|Check spacing|Quicker starts/);
  assert.match(results("SA\u0308KRA"), /<mark>Säkra<\/mark>/);
  assert.match(results("double"), /<strong>Lesson<\/strong>/);
  assert.doesNotMatch(results("pitch", { source: "Captain" }), /<article/);
  const active = results("pitch", { category: "Develop", area: "4", source: "Player" });
  for (const action of ["search-note", "note", "archive", "from-note"]) {
    assert.ok(active.includes('data-sr-action="' + action + '" data-ref="new"'));
  }
  assert.doesNotMatch(results("queues"), /<article/);
  const older = results("queues", { allSeasons: true });
  assert.match(older, /Season 2030/);
  assert.match(older, /data-sr-action="search-note" data-ref="old"/);
  assert.doesNotMatch(older, />Edit<|>Archive</);
});

test("Version matches preserve their saved date and index without repeating unchanged text", () => {
  assert.match(results("wind direction"), /Earlier version · 15 Jan 2031/);
  assert.match(results("wind direction"), /data-revision="0"/);
  assert.match(results("revised design"), /data-revision="1"/);
  assert.doesNotMatch(results("wind direction"), />Edit<|>Archive</);
  assert.match(results("add cones"), /1 match</);
  assert.doesNotMatch(results("add cones"), /data-revision=/);
});

test("Each original match opens the precise immutable block and honours season and area", () => {
  for (const [term, ref] of [["turnovers", "b2"], ["narrow gaps", "b3"], ["spacing", "b4"], ["kickoff", "b5"]]) {
    assert.doesNotMatch(results(term), /data-sr-action="search-block"/);
    assert.ok(results(term, { allSeasons: true, area: "1" }).includes('data-sr-action="search-block" data-ref="' + ref + '"'));
    assert.doesNotMatch(results(term, { allSeasons: true, area: "2" }), /data-sr-action="search-block"/);
  }
  assert.doesNotMatch(results("narrow", { allSeasons: true }, { model: { ...model, document: null } }), /<article/);
});

test("An agreement follows its season while an action or effect stays with its own dated check-in", () => {
  assert.match(results("numbers"), /data-sr-action="search-follow" data-ref="follow"/);
  assert.match(results("kit manager"), /<strong>With<\/strong>/);
  assert.match(results("set up pens"), /data-ref="follow\/1"/);
  assert.match(results("delays"), /1 Feb 2031/);
  assert.doesNotMatch(results("Quicker starts"), /<article/);
  const past = results("Quicker starts", { allSeasons: true });
  assert.match(past, /Season 2030 · Follow-up · 10 Oct 2030/);
  assert.match(past, /<strong>Effect<\/strong>/);
  assert.match(past, /data-ref="follow\/0"/);
  assert.match(results("numbers", {}, { season: seasons[0] }), /data-ref="follow\/0"/);
  const move = { ...follow, history: [], reschedules: [{ seasonId: "2030", scheduledFor: "2030-12-11" }] };
  const earlier = results("numbers", {}, { season: seasons[0], model: { ...model, followUps: [move] } });
  assert.match(earlier, /11 Dec 2030/);
  assert.match(earlier, /data-ref="follow"/);
  assert.doesNotMatch(results("arrived", { allSeasons: true }, { model: { ...model, followUps: [move] } }), /<article/);
});

test("Only the verified snapshot can contribute results, archives require a deliberate filter", () => {
  const all = { allSeasons: true };
  for (const key of ["actorId", "clubId", "teamId"]) {
    assert.equal(results("cones", all, { model: { ...model, [key]: "" } }), "");
    const foreign = {
      ...model, reflections: [{ ...current, [key]: "other" }, prior],
      followUps: [{ ...follow, [key]: "other" }], document: { ...document, [key]: "other" },
    };
    for (const word of ["cones", "kickoff", "numbers"]) assert.doesNotMatch(results(word, all, { model: foreign }), /<article/);
  }
  assert.equal(results("cones", all, { season: { id: "unknown" } }), "");
  const limited = { model: { ...model, seasons: [seasons[1]] } };
  for (const word of ["queues", "kickoff", "numbers"]) assert.doesNotMatch(results(word, all, limited), /<article/);
  const archived = { model: { ...model, reflections: [{ ...prior, archivedAt: "2030-12-01" }] } };
  assert.doesNotMatch(results("numbers", all, archived), /<article/);
  assert.doesNotMatch(results("queues", all, archived), /<article/);
  const selected = results("queues", { ...all, archive: "archived" }, archived);
  assert.match(selected, /data-sr-action="search-note"/);
  assert.doesNotMatch(selected, />Edit<|>Archive</);
});

test("Long matches are shown in context, escaped as text, and paged without changing the source", () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({
    ...current, id: "id-" + i, text: "word ".repeat(500) + '<img src="x"> Late match ' + i,
    date: "2031-01-" + String(i + 1).padStart(2, "0"),
  }));
  const extra = { model: { ...model, reflections: rows, followUps: [] } };
  const first = results("late match", {}, extra);
  assert.match(first, /&lt;img src=&quot;x&quot;&gt; <mark>Late match<\/mark> 20/);
  assert.doesNotMatch(first, /<img|word.{200}word/);
  assert.match(first, /data-sr-action="search-page" data-ref="2"/);
  assert.equal(first.match(/<article/g).length, 10);
  const last = results("<img", { page: 5 }, extra);
  assert.match(last, /<mark>&lt;img<\/mark>/);
  assert.match(last, /Page 3 of 3/);
  assert.match(last, /data-ref="id-0"/);
  assert.equal(last.match(/<article/g).length, 1);
  assert.equal(rows[0].id, "id-0");
  const blank = results("", {}, extra);
  assert.equal(blank.match(/<article/g).length, 10);
  assert.match(blank, /<details>[\s\S]*sr-entry-text[^>]*>[^<]*&lt;img src=&quot;x&quot;&gt; Late match 20<\/span><\/summary>/);
  assert.doesNotMatch(blank, /<img|Read reflection/);
});
