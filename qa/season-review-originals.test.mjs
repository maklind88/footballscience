import assert from "node:assert/strict";
import test from "node:test";
import { applyReviewCommand, continuationSeasons, originalsOf, targetSeasons } from "../src/modules/season-review/domain.mjs";
import { extractSeasonOriginal, parseDocument, validateSeasonOriginal } from "../src/modules/season-review/document.mjs";
import { reflectionList } from "../src/modules/season-review/search.mjs";

const seasons = [2030,2031,2032,2033].map(y => ({
  id: String(y), label: "Season " + y, startsOn: y + "-07-01", endsOn: (y+1) + "-06-30",
}));
const document = { seasonId: "2030", text: "# First 2030–31\n## Plan\nHigh press" };
const second = { seasonId: "2031", text: "# Second 2031–32\n## Plan\nLow press" };
const model = {
  teamId: "club-xi", clubId: "club", actorId: "coach", seasons,
  document, additionalOriginals: [second], followUps: [], reflections: [],
};

test("Cross-year Markdown and combined files retain only the fully previewed text", () => {
  const body = "# Part B – 2030/31\r\n\r\n## Match plan\r\n- [ ] Play through pressure";
  const selected = extractSeasonOriginal("# Part A\nPrivate notes outside Part B\n" + body);
  assert.equal(selected, body);
  assert.equal(extractSeasonOriginal("# Part A\nIntro\n  " + body), body);
  assert.throws(() => validateSeasonOriginal("# 2020\nText", seasons[0]), RangeError);
  assert.throws(() => extractSeasonOriginal("# 2030\n  ## Part A\nInstructions"));
  assert.equal(validateSeasonOriginal(selected, seasons[0]).checklist.length, 1);
  assert.equal(validateSeasonOriginal("# Coaching notes\nA single paragraph", seasons[1]).blocks.length, 2);
  for (const text of ["# Missing text", "# Unrelated 2019–20\nParagraph", "# Del A\nPrivate",
    "# Header\nNotes\n# Another", body + "\n# Part B\nDuplicated", "# Test\n\0", "No heading"]) {
    assert.throws(() => validateSeasonOriginal(text, seasons[0]));
  }
});

test("Matching line numbers in separate originals are independently traceable, including after a season move", () => {
  const plan = (s, sourceSeasonId, seasonId = "2032") => ({ ...s, ...applyReviewCommand(s, {
    type: "activate", seasonId, sourceSeasonId,
    items: [{ blockIds: ["b3"], agreement: "Review press", dueDate: seasonId + "-10-01" }],
  }) });
  const one = plan(model, "2030");
  assert.throws(() => plan(one, "2030"));
  assert.throws(() => plan(one, "unavailable"));
  const both = plan(one, "2031");
  assert.deepEqual(both.followUps.map(i => i.sourceSeasonId), ["2030", "2031"]);
  const later = plan(both, "2030", "2033");
  assert.deepEqual(continuationSeasons(later, later.followUps[0]), []);
  assert.deepEqual(continuationSeasons(later, later.followUps[1]), [seasons[3]]);
  const documents = originalsOf(model);
  assert.deepEqual(targetSeasons({ ...one, documents, document: second }, null, ["b3"]), seasons.slice(2));
  const parsedBySeason = new Map(documents.map(d => [d.seasonId, parseDocument(d.text)]));
  const html = reflectionList({ model: { ...both, documents }, parsedBySeason, season: seasons[2],
    filters: { allSeasons: true, search: "press" } });
  assert.match(html, /data-ref="2030\/b3"/);
  assert.match(html, /data-ref="2031\/b3"/);
});

test("Only the coach chooses a summary direction, preserved across edits and indexed with reasons and next observations", () => {
  const note = { type: "reflection", seasonId: "2032", date: "2032-08-01", text: "Short briefing", direction: "Keep" };
  const s = { ...model, ...applyReviewCommand(model, note) };
  const id = s.reflections[0].id;
  assert.throws(() => applyReviewCommand(model, { ...note, direction: "Auto" }));
  const revised = applyReviewCommand(s, { ...note, id, direction: "Improve" });
  assert.equal(revised.reflections[0].revisions[0].direction, "Keep");
  const current = { ...s, ...revised, ...applyReviewCommand(s, { type: "activate", seasonId: "2032",
    items: [{ reflectionId: id, blockIds: [], dueDate: "2032-08-05", agreement: "Review briefing" }] }) };
  const history = applyReviewCommand(current, { type: "checkin", id: current.followUps[0].id, decision: "close",
    date: "2032-08-05", action: "Changed structure", rationale: "Quiet players", nextFocus: "Ask a question" });
  for (const search of ["Quiet players", "Ask a question", "Improve"]) {
    const html = reflectionList({ model: { ...current, ...history }, season: seasons[2], filters: { search } });
    assert.ok(html.includes("<mark>" + search + "</mark>"));
  }
});
