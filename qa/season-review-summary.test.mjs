import assert from "node:assert/strict";
import test from "node:test";
import { applyReviewCommand } from "../src/modules/season-review/domain.mjs";
import { renderSeasonSummary } from "../src/modules/season-review/summary.mjs";

const current = { id: "one", label: "Autumn to spring", startsOn: "2030-09-01", endsOn: "2031-05-31" };
const later = { id: "two", label: "Following season", startsOn: "2031-09-01", endsOn: "2032-05-31" };
const note = { id: "first", seasonId: current.id, date: "2030-09-10", text: "First observation" };

function review(reflections = []) {
  return {
    actorId: "coach", clubId: "club", teamId: "squad", seasons: [current, later], idpEnabled: true,
    reflections, followUps: [], document: null,
  };
}

const render = (model, season = current, parsed = null) => renderSeasonSummary({ model, season, parsed });

test("Season Summary works without a document and only renders a season in the current workspace", () => {
  const model = review();
  const html = render(model);
  assert.match(html, /Season Summary/);
  assert.match(html, /Autumn to spring/);
  assert.match(html, /Add Reflection/);
  assert.doesNotMatch(html, /<details|import|20(26|27)/i);
  for (const key of ["actorId", "clubId", "teamId"]) assert.equal(render({ ...model, [key]: "" }), "");
  assert.equal(render(model, null), "");
  assert.equal(render(model, { ...current, id: "missing" }), "");
});

test("The summary groups original observations, reasons, decisions and lessons without ranking the coach", () => {
  const model = review([
    { ...note, category: "Improve", source: "Captain", decision: "Ask each group first", rationale: "Give everyone time", lesson: "Early idea" },
    { ...note, id: "second", date: "2031-04-10", category: "Improve", lesson: "Final insight" },
    { ...note, id: "third", category: "Protect", decision: "Keep the small groups" },
    { ...note, id: "fourth", category: "Develop", source: "Staff Member" },
    { ...note, id: "quick", text: "A quick observation" },
  ]);
  const before = structuredClone(model);
  const html = render(model);
  assert.match(html, /5 reflections/);
  assert.match(html, /Protect[\s\S]*Improve[\s\S]*Develop[\s\S]*Uncategorised/);
  assert.match(html, /Latest lesson<\/span> Final insight/);
  assert.match(html, /Latest decision<\/span> Keep the small groups/);
  assert.match(html, /Staff Member<\/span> First observation/);
  assert.match(html, /10 Sept? 2030[\s\S]*Captain[\s\S]*Ask each group first[\s\S]*Give everyone time[\s\S]*Early idea/);
  assert.match(html, /A quick observation/);
  assert.equal((html.match(/data-sr-action="source-note"/g) || []).length, 5);
  assert.deepEqual(model, before);
});

test("A later check-in stays with its original decision and closure does not imply a positive outcome", () => {
  const model = review([note]);
  const apply = cmd => Object.assign(model, applyReviewCommand(model, cmd));
  apply({ type: "activate", seasonId: current.id, items: [{
    reflectionId: note.id, blockIds: [], agreement: "Try a rotation", contact: "Assistant", dueDate: "2031-03-01",
  }] });
  const id = model.followUps[0].id;
  apply({ type: "checkin", id, date: "2031-03-01", action: "Rotated pairs", effect: "Fewer pauses",
    decision: "adjust", nextDate: "2031-09-12", nextSeasonId: later.id });
  assert.match(render(model), /Following season · 1 check-in · Next check-in 12 Sept? 2031/);
  apply({ type: "checkin", id, date: "2031-09-12", action: "Repeated exercise", effect: "", decision: "close",
    link: { focusId: "10101010-1234-1234-1234-111111111111", playerId: "synthetic" } });
  const html = render(model);
  assert.match(html, /2 check-ins · Closed/);
  assert.match(html, /Try a rotation[\s\S]*Assistant/);
  assert.match(html, /1 Mar 2031 · Autumn to spring · Adjust[\s\S]*Rotated pairs[\s\S]*Fewer pauses/);
  assert.match(html, /12 Sept? 2031 · Following season · Close[\s\S]*Repeated exercise[\s\S]*Unknown/);
  assert.ok(html.includes(`data-sr-action="evidence" data-ref="${id}/1"`));
  assert.doesNotMatch(html, /synthetic|10101010/);
  assert.doesNotMatch(render({ ...model, idpEnabled: false }), /data-sr-action="evidence"/);
  assert.doesNotMatch(render(model, later), /First observation|Repeated exercise|Try a rotation/);
  apply({ type: "archive", id: note.id });
  assert.doesNotMatch(render(model), /First observation|Repeated exercise|Try a rotation/);
});

test("Archived, unrelated and imported material never becomes a summary or crosses snapshots", () => {
  const model = review([
    { ...note, area: "1" },
    { ...note, id: "different", seasonId: later.id, text: "Hidden note" },
    { ...note, id: "archived", archivedAt: "2030-10-01", lesson: "Hidden lesson" },
  ]);
  model.document = { seasonId: later.id, text: "Hidden original" };
  const follow = { sourceSeasonId: current.id, seasonId: current.id, reflectionId: note.id, history: [], agreement: "Hidden agreement" };
  model.followUps.push({ ...follow, reflectionId: "archived" }, { ...follow, sourceSeasonId: later.id },
    { ...follow, seasonId: "missing" }, { ...follow, reflectionId: "", blockIds: ["b1"] });
  const html = render(model, current, { areas: ["Hidden heading"] });
  assert.doesNotMatch(html, /Hidden/);
  assert.match(html, /1 reflection/);
  const second = { ...review([{ ...note, text: "Other account" }]), actorId: "other", teamId: "other-squad" };
  assert.doesNotMatch(render(second), /First observation/);
  assert.doesNotMatch(render(model), /Other account/);
});

test("User text, season labels and references remain escaped, including in legacy follow-ups", () => {
  const payload = '<img src="test" onerror="bad">';
  const model = review([{ ...note, id: payload, text: payload, lesson: payload, rationale: payload }]);
  model.seasons = [{ ...current, label: payload }];
  model.followUps = [{
    reflectionId: payload, sourceSeasonId: current.id, seasonId: current.id, status: "closed", agreement: payload,
    history: [{ date: "2030-10-02", decision: "close", action: payload, effect: "Legacy result" }],
  }];
  const html = render(model);
  assert.doesNotMatch(html, /<img|onerror="bad"/);
  assert.match(html, /data-ref="&lt;img/);
  assert.match(html, /2 Oct 2030[\s\S]*Legacy result/);
});
