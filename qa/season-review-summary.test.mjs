import assert from "node:assert/strict";
import test from "node:test";
import { applyReviewCommand } from "../src/modules/season-review/domain.mjs";
import { renderNoteHistory, renderSeasonSummary } from "../src/modules/season-review/summary.mjs";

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

test("Season Summary waits for the first entry and only renders a season in the current workspace", () => {
  assert.equal(render(review()), "");
  const model = review([note]);
  const html = render(model);
  assert.match(html, /Season Summary/);
  assert.match(html, /Autumn to spring/);
  assert.match(html, /1 reflection/);
  assert.equal(html.match(/1 reflection/g).length, 1);
  assert.doesNotMatch(html, /<span>Reflection<\/span>/);
  assert.match(html, /<strong>Reflections<\/strong>[\s\S]*data-sr-action="source-note" data-ref="first"/);
  assert.doesNotMatch(html, /sr-digest-topic|sr-digest-category|Uncategorised|Other reflections/);
  assert.doesNotMatch(html, /Add Reflection|import|20(26|27)/i);
  for (const key of ["actorId", "clubId", "teamId"]) assert.equal(render({ ...model, [key]: "" }), "");
  assert.equal(render(model, null), "");
  assert.equal(render(model, { ...current, id: "missing" }), "");
});

test("A lesson and its originating reflection have distinct previews", () => {
  const html = render(review([{ ...note, lesson: "Give them time to reflect" }]));
  const previews = [...html.matchAll(/<summary>([\s\S]*?)<\/summary>/g)].map(match => match[1]);
  assert.equal(previews.length, 2);
  assert.match(previews[0], /Give them time to reflect/);
  assert.match(previews[1], /First observation/);
  assert.doesNotMatch(previews[1], /Give them time to reflect/);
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
  assert.deepEqual([...html.matchAll(/<h3>(.*?)<\/h3>/g)].map(match => match[1]),
    ["Protect", "Improve", "Develop", "Notes"]);
  assert.doesNotMatch(html, /Uncategorised/);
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
  assert.match(html, /Recorded effect<\/span> Fewer pauses/);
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
    { ...follow, seasonId: "missing" }, { ...follow, reflectionId: "", blockIds: ["b1"] },
    { ...follow, archivedAt: "2030-09-12" });
  const html = render(model, current, { areas: ["Hidden heading"] });
  assert.doesNotMatch(html, /Hidden/);
  assert.match(html, /1 reflection/);
  const second = { ...review([{ ...note, text: "Other account" }]), actorId: "other", teamId: "other-squad" };
  assert.doesNotMatch(render(second), /First observation/);
  assert.doesNotMatch(render(model), /Other account/);
});

test("Separate agreements for one reflection follow season order without changing their stored order", () => {
  const model = review([note]);
  const follow = { reflectionId: note.id, sourceSeasonId: current.id, status: "closed", history: [] };
  model.followUps.push({ ...follow, seasonId: later.id, agreement: "Next agreement" },
    { ...follow, seasonId: current.id, agreement: "Original agreement" });
  const before = structuredClone(model);
  assert.match(render(model), /Original agreement[\s\S]*Next agreement/);
  assert.deepEqual(model, before);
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

test("The decision, schedule changes, action, effect and lesson stay in order", () => {
  const model = review([{ ...note, decision: "Build two groups", rationale: "Players need more time on the ball", lesson: "Repeat in pairs" }]);
  const apply = (cmd, now) => Object.assign(model, applyReviewCommand(model, cmd, now));
  apply({ type: "activate", seasonId: current.id, items: [{
    reflectionId: note.id, blockIds: [], agreement: "Follow up in training", dueDate: "2031-05-01",
  }] }, "2031-04-30T12:00:00Z");
  const id = model.followUps[0].id;
  apply({ type: "reschedule", id, seasonId: current.id, nextDate: "2031-09-10", nextSeasonId: later.id }, "2031-05-02T12:00:00Z");
  assert.match(render(model), /0 check-ins · Next check-in/);
  assert.doesNotMatch(render(model), /<dt>(Action|Effect)<\/dt>|Unknown/);
  apply({ type: "checkin", id, date: "2031-09-10", action: "Switched after five minutes",
    effect: "Players received more passes", decision: "close" }, "2031-09-10T12:00:00Z");
  const html = render(model);
  assert.match(html, /Latest lesson<\/span> Repeat in pairs/);
  assert.match(html, /Thinking[\s\S]*First observation[\s\S]*Build two groups[\s\S]*Players need more time/);
  assert.match(html, /1 check-in · Closed[\s\S]*Rescheduled · 1 May 2031 → 10 Sept? 2031[\s\S]*Switched after five minutes[\s\S]*Players received more passes[\s\S]*Repeat in pairs/);
  assert.equal(render(model, later), "");
});

test("Confirmed document agreements show only check-ins recorded this season, without copying original passages", () => {
  const model = review();
  const next = { id: "three", label: "Another season", startsOn: "2032-09-01", endsOn: "2033-05-31" };
  model.seasons.push(next);
  model.document = { seasonId: current.id, text: "Private draft" };
  const follow = { id: "extra", sourceSeasonId: current.id, seasonId: next.id, reflectionId: "", blockIds: ["b1", "b2"],
    category: "Improve", agreement: "Invite the captain", history: [] };
  model.followUps.push(follow);
  assert.equal(render(model, later), "");
  follow.history.push(
    { seasonId: later.id, date: "2031-09-12", action: "Joined the meeting", effect: "Agreed on restarts", decision: "keep" },
    { seasonId: next.id, date: "2032-09-12", action: "Separate discussion", effect: "", decision: "close", link: { playerId: "internal" } },
  );
  const html = render(model, later, { areas: ["Private heading"], blocks: [{ id: "b1", text: "Private passage" }] });
  assert.match(html, /From season reflection[\s\S]*1 agreement[\s\S]*Invite the captain[\s\S]*Joined the meeting/);
  assert.match(html, /Recorded effect<\/span> Agreed on restarts/);
  assert.doesNotMatch(html, /Private|Separate discussion|internal|evidence|source-note/);
  assert.equal(render(model, current), "");
  assert.match(render(model, next), /data-sr-action="evidence" data-ref="extra\/1"/);
  assert.doesNotMatch(render(model, next), /Joined the meeting|Agreed on restarts/);
  assert.equal(render({ ...model, document: null }, later), "");
});

test("Previous versions are private, escaped and addressable by their original index, newest first", () => {
  assert.equal(renderNoteHistory(), "");
  assert.equal(renderNoteHistory(note), "");
  const revised = { ...note, revisions: [
    { ...note, text: "Early thinking", category: "Improve", area: "1", source: "Captain", createdAt: "2030-09-10T12:00:00Z" },
    { ...note, text: "Revised <meaning>", decision: "Rotate pairs", rationale: "Fewer queues", lesson: "Ask again",
      updatedAt: "2030-11-10T12:00:00Z", idp: { playerId: "Hidden" } },
  ] };
  const before = structuredClone(revised);
  const history = renderNoteHistory(revised);
  assert.match(history, /Previous versions \(2\)/);
  assert.match(history, /tabindex="-1" data-sr-revision="1"[\s\S]*Saved [^<]*Nov 2030[\s\S]*Revised &lt;meaning&gt;/);
  assert.match(history, /Rotate pairs[\s\S]*Fewer queues[\s\S]*Ask again[\s\S]*data-sr-revision="0"[\s\S]*Leadership · Captain[\s\S]*Early thinking/);
  assert.doesNotMatch(history, /<meaning>|Hidden|<button|<input/);
  assert.doesNotMatch(render(review([revised])), /Early thinking|Revised|Rotate pairs|Fewer queues|Ask again/);
  assert.deepEqual(revised, before);
});
