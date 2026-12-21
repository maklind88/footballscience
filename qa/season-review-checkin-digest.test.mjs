import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/modules/season-review/document.mjs";
import { reflectionList } from "../src/modules/season-review/search.mjs";
import { renderSeasonSummary } from "../src/modules/season-review/summary.mjs";

const seasons = ["2030", "2031", "2032"].map(id => ({
  id, label: "Season " + id, startsOn: id + "-01-01", endsOn: id + "-12-31",
}));
const [past, current, future] = seasons;
const original = { seasonId: past.id, text: "# Original\nResets" };
const note = { id: "idea", seasonId: past.id, text: "Initial observation", date: "2030-06-01" };
const follow = {
  id: "case", seasonId: current.id, sourceSeasonId: past.id, status: "open", agreement: "Review warm-up",
  dueDate: "2031-11-19", blockIds: ["b2"], history: [],
};
const check = { seasonId: current.id, date: "2031-10-02", action: "Review", decision: "adjust",
  summary: { topic: "Improve", text: "Use pairs for the first round" } };
const snapshot = (history, item = {}) => ({
  seasons, actorId: "author", teamId: "team", clubId: "club", document: original, reflections: [note],
  followUps: [{ ...follow, history, ...item }],
});
const render = (model, season = current) => renderSeasonSummary({ model, season });
const find = (html, topic) => html.split(/(?=<details class="sr-digest-section )/).slice(1)
  .find(part => part.includes("<strong>" + topic + "</strong>"));
const search = (model, term, allSeasons = false, season = current) => reflectionList({
  model, season, filters: { search: term, allSeasons }, parsed: parseDocument(original.text),
});

test("Each of six explicit topics links to its own check-in, without repeating a document entry", () => {
  const topics = ["Keep", "Improve", "Stop", "Start", "Lessons learned", "Next season"];
  const history = topics.map((topic, i) => ({
    ...check, effect: "Result " + i, summary: { topic, text: "Result " + i },
  }));
  const model = snapshot(history);
  const before = structuredClone(model);
  const html = renderSeasonSummary({ model, season: current }, '<button>Carry forward</button>');
  assert.match(html, /<h2>Season Summary<\/h2>[\s\S]*<button>Carry forward<\/button>/);
  assert.doesNotMatch(html, /From season reflection|Initial observation|Resets/);
  for (const [i, topic] of topics.entries()) {
    const part = find(html, topic);
    assert.ok(part.includes('data-sr-action="open-follow" data-ref="case/' + i + '"'));
    assert.ok(part.includes('<p class="sr-digest-takeaway">Result ' + i + "</p>"));
    assert.equal((part.match(/View check-in/g) || []).length, 1);
    assert.match(search(model, "Result " + i), /1 match</);
  }
  assert.deepEqual(before, model);
});

test("The recorded season owns the saved text and index even after a follow-up moves again", () => {
  for (const source of [{}, { reflectionId: note.id, blockIds: [] }]) {
    const prior = { ...check, seasonId: past.id, date: "2030-11-01", summary: { topic: "Stop", text: "Earlier choice" } };
    const later = { ...check, seasonId: future.id, date: "2032-01-28", summary: { topic: "Start", text: "Later choice" } };
    const model = snapshot([prior, check, later], { ...source, seasonId: future.id, dueDate: "2032-02-02" });
    const html = render(model);
    assert.match(find(html, "Improve"), /data-ref="case\/1"[\s\S]*Use pairs/);
    assert.doesNotMatch(html, /Earlier choice|Later choice|Initial observation/);
    assert.doesNotMatch(render(model, past), /Use pairs|Later choice/);
    assert.match(find(render(model, future), "Start"), /data-ref="case\/2"[\s\S]*Later choice/);
    assert.match(search(model, "use pairs"), /<mark>Use pairs<\/mark>[\s\S]*data-ref="case\/1"/);
    assert.doesNotMatch(search(model, "Later choice"), /<article/);
    assert.match(search(model, "Later choice", true), /Season 2032[\s\S]*data-ref="case\/2"/);
    assert.match(search(model, "Improve"), /<mark>Improve<\/mark>[\s\S]*data-ref="case\/1"/);
  }
});

test("Only scoped records with active, verified sources contribute to topics and search", () => {
  const omitted = model => {
    assert.doesNotMatch(render(model), /Use pairs/);
    assert.doesNotMatch(search(model, "use pairs", true), /<article/);
  };
  for (const key of ["actorId", "teamId", "clubId"]) {
    const outside = { [key]: "foreign" };
    omitted(snapshot([check], outside));
    omitted(snapshot([{ ...check, ...outside }]));
    omitted(snapshot([{ ...check, summary: { ...check.summary, ...outside } }]));
    omitted({ ...snapshot([check]), document: { ...original, ...outside } });
    omitted({ ...snapshot([check]), seasons: [{ ...past, ...outside }, current, future] });
    omitted({ ...snapshot([check], { reflectionId: note.id }), reflections: [{ ...note, ...outside }] });
  }
  omitted({ ...snapshot([check], { reflectionId: note.id }), reflections: [{ ...note, archivedAt: "2031-11-01" }] });
  omitted(snapshot([check], { reflectionId: "missing" }));
  omitted(snapshot([check], { archivedAt: "2031-11-01" }));
  omitted(snapshot([{ ...check, summary: { ...check.summary, topic: "adjust" } }]));
  omitted({ ...snapshot([check]), document: null });
});

test("Lessons mix notes and check-ins in date order, escaping text and preserving unselected agreements", () => {
  const selected = { ...check, summary: { topic: "Lessons learned", text: "Try <div> & repeat" } };
  const untagged = { ...check, date: "2031-10-03", summary: undefined, action: "Held a discussion" };
  const model = snapshot([selected, untagged]);
  model.reflections = [{ ...note, seasonId: current.id, date: "2031-01-20", lesson: "Winter lesson" }];
  const html = render(model);
  assert.match(find(html, "Lessons learned"), /2 lessons[\s\S]*case\/0[\s\S]*Try &lt;div&gt; &amp; repeat[\s\S]*Winter lesson/);
  assert.match(find(html, "From season reflection"), /case\/1[\s\S]*Held a discussion/);
  assert.doesNotMatch(find(html, "From season reflection"), /case\/0/);
  assert.match(search(model, "<div>"), /<mark>&lt;div&gt;<\/mark>/);
});

test("A takeaway and its confirmed appointment appear once and keep the exact history link", () => {
  const tagged = { ...check, summary: { topic: "Next season", text: "Repeat the session" },
    nextSeasonId: future.id, nextDate: "2032-01-14" };
  const model = snapshot([tagged], { seasonId: future.id, dueDate: tagged.nextDate });
  const next = find(render(model), "Next season");
  assert.match(next, /Booked 14 Jan 2032[\s\S]*data-ref="case\/0"/);
  assert.doesNotMatch(next, /data-ref="case"/);
  const closed = snapshot([{ ...tagged, decision: "close", nextSeasonId: "", nextDate: "" }], { status: "closed" });
  closed.followUps.push({ ...follow, id: "copy", previousFollowId: follow.id, seasonId: future.id,
    carriedFromSeasonId: current.id, cadence: "matches-5", dueDate: "", nextMatch: 5 });
  const copied = find(render(closed), "Next season");
  assert.match(copied, /Booked Match 5[\s\S]*data-ref="case\/0"/);
  assert.doesNotMatch(copied, /data-ref="copy"/);
});

test("Confirmed carry dates and milestones can stand alone, never creating a check-in", () => {
  const carry = { carriedFromSeasonId: current.id, seasonId: future.id, dueDate: "2032-01-14" };
  const model = snapshot([], carry);
  const matched = { ...follow, ...carry, id: "match", cadence: "matches-5", dueDate: "", nextMatch: 10 };
  model.followUps.push(matched);
  const next = find(render(model), "Next season");
  assert.match(next, /2 follow-ups[\s\S]*14 Jan 2032[\s\S]*data-ref="case"[\s\S]*Match 10[\s\S]*data-ref="match"/);
  assert.doesNotMatch(next, /View check-in|Unknown/);
  for (const change of [{ carriedFromSeasonId: past.id }, { status: "closed" }, { dueDate: "2031-10-01" },
    { cadence: "matches-5", nextMatch: 7 }, { teamId: "unrelated" }]) {
    assert.equal(render(snapshot([], { ...carry, ...change })), "");
  }
  const moved = snapshot([], { ...matched, reflectionId: note.id, reschedules: [{ carried: true,
    seasonId: current.id, nextSeasonId: future.id, scheduledMatch: 30, nextMatch: 10, createdAt: "2031-11-28" }] });
  assert.match(render(moved, past), /Carried forward · Match 30 → Match 10/);
  assert.match(find(render(moved), "Next season"), /Match 10/);
});
