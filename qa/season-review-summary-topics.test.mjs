import assert from "node:assert/strict";
import test from "node:test";
import { renderNoteHistory, renderSeasonSummary } from "../src/modules/season-review/summary.mjs";

const seasons = ["previous", "current", "next"].map((id, i) => ({
  id, label: "Season " + (2031 + i), startsOn: (2031 + i) + "-01-01", endsOn: (2031 + i) + "-12-31",
}));
const season = seasons[1];
const note = { id: "entry", seasonId: season.id, text: "Observed in training", date: "2032-05-25" };
const titles = ["Keep", "Improve", "Stop", "Start", "Lessons learned", "Next season"];
const snapshot = { teamId: "team", clubId: "club", actorId: "author", seasons, reflections: [note], followUps: [] };
const render = (changes = {}, parsed) => renderSeasonSummary({ model: { ...snapshot, ...changes }, season, parsed });
const sections = html => html.split(/(?=<details class="sr-digest-section )/).slice(1);
const find = (html, title) => sections(html).find(s => s.includes("<strong>" + title + "</strong>"));

test("The six questions appear in order. Only the coach's current choices classify a reflection", () => {
  const reflections = titles.filter(title => title !== "Lessons learned").map((direction, i) => ({
    ...note, id: "r" + i, direction, text: "Entry " + i, category: "Improve", decision: "Choice " + i,
    revisions: [{ ...note, text: "Outdated", direction: "Stop" }],
  }));
  reflections[0].lesson = "Leave time to reset between rounds";
  const html = render({ reflections });
  assert.deepEqual(sections(html).map(s => s.match(/<strong>(.*?)<\/strong>/)[1]), titles);
  for (const { direction, text, id, decision } of reflections) {
    const part = find(html, direction);
    assert.ok(part.includes(text) && part.includes(decision));
    assert.deepEqual([...part.matchAll(/data-sr-action="source-note" data-ref="(.*?)"/g)].map(m => m[1]), [id]);
    assert.match(part, /Improve/);
  }
  assert.match(find(html, "Lessons learned"), /Leave time to reset[\s\S]*data-sr-action="search-note" data-ref="r0"/);
  assert.doesNotMatch(html, /Outdated|Other reflections|data-sr-action="(?:activate|checkin|add)"/);
  assert.match(renderNoteHistory(reflections[0]), /Stop[\s\S]*Outdated/);
});

test("Legacy categories remain readable without turning agreement status, a check-in or a past version into a choice", () => {
  const reflection = { ...note, category: "Protect", revisions: [{ direction: "Start" }] };
  const follow = { id: "case", reflectionId: note.id, sourceSeasonId: season.id, seasonId: season.id,
    status: "closed", agreement: "Training review", history: [
      { date: "2032-06-02", decision: "keep", action: "First action", rationale: "Why <now>?", nextFocus: "One & two" },
      { date: "2032-06-03", decision: "close", action: "Second action", effect: "All players attended" },
    ] };
  const html = render({ reflections: [reflection], followUps: [follow] });
  for (const title of titles) {
    assert.match(find(html, title), /sr-digest-hint/);
    assert.doesNotMatch(find(html, title), /Observed in training|Training review|First action|Second action/);
  }
  const other = find(html, "Other reflections");
  assert.match(other, /Protect[\s\S]*Observed in training[\s\S]*First action[\s\S]*Why &lt;now&gt;\?[\s\S]*One &amp; two[\s\S]*Second action/);
  assert.match(other, /data-sr-action="open-follow" data-ref="case"/);
  assert.doesNotMatch(html, /<now>/);
});

test("Next season links only to an outstanding booking explicitly confirmed for the next available season", () => {
  const future = seasons[2];
  const entry = { date: "2032-11-01", action: "Reviewed", seasonId: season.id, decision: "adjust",
    nextSeasonId: future.id, nextDate: "2033-01-04" };
  const follow = { id: "new", sourceSeasonId: season.id, seasonId: future.id, status: "open",
    reflectionId: note.id, agreement: "Review the winter timetable", dueDate: entry.nextDate, history: [entry] };
  const upcoming = (patch, changes) => find(render({ followUps: [{ ...follow, ...patch }], ...changes }), "Next season");
  assert.match(upcoming(), /Booked 4 Jan 2033[\s\S]*data-sr-action="open-follow" data-ref="new"/);
  for (const patch of [{ status: "closed" }, { dueDate: "2033-03-01" }, { history: [] },
    { history: [{ ...entry, nextSeasonId: season.id }] }, { history: [{ ...entry, decision: "close" }] }]) {
    assert.doesNotMatch(upcoming(patch), /winter timetable|open-follow/);
  }
  assert.doesNotMatch(upcoming({}, { seasons: [...seasons, { ...future, id: "overlap" }] }), /winter timetable/);
  const chosen = upcoming({}, { reflections: [{ ...note, direction: "Next season" }] });
  assert.equal((chosen.match(/winter timetable/g) || []).length, 1);
});

test("Confirmed agreements retain their own original and check-in index across multiple documents", () => {
  const documents = seasons.slice(0, 2).map(s => ({ seasonId: s.id, text: "Private passage" }));
  const follow = { id: "review", sourceSeasonId: "previous", seasonId: season.id, blockIds: ["b1"],
    agreement: "Review film", history: [
      { date: "2031-08-28", seasonId: "previous", action: "Earlier action" },
      { date: "2032-05-09", seasonId: "current", action: "Current action", rationale: "Training load", nextFocus: "Transitions" },
    ] };
  const changes = { document: documents[1], reflections: [{ ...note, area: "1" }], followUps: [follow] };
  for (const docs of [{ documents }, { additionalOriginals: [documents[0]] }]) {
    const html = render({ ...changes, ...docs }, { areas: ["Current heading"] });
    assert.match(html, /Current heading/);
    assert.match(find(html, "From season reflection"), /Season 2031[\s\S]*data-ref="review\/1"[\s\S]*Current action[\s\S]*Training load[\s\S]*Transitions/);
    assert.doesNotMatch(html, /Earlier action|Private passage/);
  }
  assert.doesNotMatch(render({ ...changes, documents: [documents[1]] }), /Review film|Current action/);
});
