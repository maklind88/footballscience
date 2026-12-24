import assert from "node:assert/strict";
import test from "node:test";
import { applyReviewCommand, continuationSeasons, targetSeasons, wasInSeason } from "../src/modules/season-review/domain.mjs";
import { checkin, reflection, viewNote } from "../src/modules/season-review/forms.mjs";
import { areas } from "../src/modules/season-review/ui.mjs";

const previous = { id: "prior", label: "First", startsOn: "2028-09-01", endsOn: "2029-03-31" };
const current = { id: "current", label: "Winter", startsOn: "2029-08-15", endsOn: "2030-03-15" };
const overlap = { id: "overlap", label: "Overlap", startsOn: "2030-03-15", endsOn: "2030-08-01" };
const next = { id: "next", label: "Spring", startsOn: "2030-03-16", endsOn: "2030-05-15" };
const last = { id: "last", label: "Cup", startsOn: "2030-08-12", endsOn: "2030-11-01" };
const model = { seasons: [last, overlap, current, previous, next], reflections: [], followUps: [] };
const day = "2029-12-05";
const note = { type: "reflection", seasonId: current.id, date: day, text: "Fewer interruptions." };
const run = (m, cmd) => ({ ...m, ...applyReviewCommand(m, cmd) });
const source = run(model, note);
const origin = source.reflections[0];
const plan = {
  type: "activate", seasonId: current.id,
  items: [{ blockIds: [], reflectionId: origin.id, agreement: "Review the session", dueDate: "2029-12-12" }],
};
const planned = run(source, plan);
const item = planned.followUps[0];
const move = { type: "checkin", id: item.id, seasonId: current.id, date: current.endsOn,
  action: "Debriefed", decision: "keep", nextSeasonId: next.id, nextDate: next.startsOn };
const ids = choices => choices.map(s => s.id);
const link = { playerId: "sample", focusId: "00000000-0000-4000-8000-000000000001" };

test("Quick capture works before import and reasoning can be added or cleared later", () => {
  assert.equal(origin.decision, "");
  assert.deepEqual(model.reflections, []);
  const details = { ...note, id: origin.id, decision: " Try a different route ", rationale: "<tag>", lesson: "Less noise" };
  const changed = run(source, details);
  const [updated] = run(changed, { ...note, id: origin.id, text: "Edited" }).reflections;
  assert.equal(updated.decision, "Try a different route");
  assert.equal(updated.rationale, "<tag>");
  assert.equal(updated.lesson, "Less noise");
  assert.doesNotMatch(viewNote(updated), /<tag>/);
  assert.equal(run(changed, { ...details, lesson: "" }).reflections[0].lesson, "");
  for (const invalid of [{ date: "2029-08-14" }, { date: "2030-03-16" }, { date: "2030-02-29" },
    { rationale: "a".repeat(2001) }, { lesson: ["bad"] }, { decision: "invalid\u0000" }]) {
    assert.throws(() => run(model, { ...note, ...invalid }), { status: 400 });
  }
});

test("Quick capture defaults to local today without changing the season or adopting an imported outline", () => {
  const state = { model, season: current, today: day, parsed: { areas: ["1. Sample"] } };
  assert.match(reflection(state), /name="date" required value="2029-12-05"/);
  const past = reflection({ ...state, season: previous });
  assert.match(past, /<label>Date<input[^>]*><\/label>[\s\S]*<label for="sr-observation">Reflection<\/label>[\s\S]*<textarea name="observation"[^>]*required>/);
  assert.match(past, /<details\s*><summary>More options<\/summary>[\s\S]*name="direction"/);
  assert.match(past, /name="date" required value="2029-12-05" min="2028-09-01" max="2029-03-31"/);
  assert.equal(new Set(areas().map(([, title]) => title)).size, 6);
  assert.doesNotMatch(reflection(state), /name="(?:area|category|source)"|1\. Sample/);
  assert.deepEqual(areas(state.parsed), areas());
  const edit = reflection({ ...state, model: source }, { ...origin, area: "1" });
  assert.match(edit, /name="area"[\s\S]*value="1" selected>Leadership/);
  assert.doesNotMatch(edit, /1\. Sample|name="(?:category|source)"/);
  const form = checkin({ model: planned, today: next.endsOn }, item);
  assert.match(form, /name="date" required value="" min="2029-12-05" max="2030-03-15"/);
  assert.match(form, /name="nextSeasonId"/);
  assert.doesNotMatch(form, /Overlap/);
});

test("Planning allows a same-season reflection and strictly later non-overlapping seasons", () => {
  assert.deepEqual(ids(targetSeasons(source, origin)), ["current", "next", "last"]);
  assert.deepEqual(ids(targetSeasons(planned, origin)), ["next", "last"]);
  assert.deepEqual(ids(continuationSeasons(planned, item)), ["next", "last"]);
  assert.deepEqual(ids(targetSeasons(planned, { ...origin, archivedAt: day })), []);
  for (const season of [overlap, previous]) {
    assert.throws(() => run(source, { ...plan, seasonId: season.id,
      items: [{ ...plan.items[0], dueDate: season.startsOn }] }), { status: 400 });
  }
  for (const dueDate of ["2029-12-04", "2030-03-16"]) {
    assert.throws(() => run(source, { ...plan, items: [{ ...plan.items[0], dueDate }] }), { status: 400 });
  }
  assert.throws(() => run(planned, { ...note, id: origin.id, date: "2030-01-01" }), { status: 400 });
});

test("Cross-season continuation is explicit and preserves source, history, unknown effects and identity", () => {
  const moved = run(planned, move);
  const [active] = moved.followUps;
  assert.equal(active.id, item.id);
  assert.equal(active.sourceSeasonId, current.id);
  assert.equal(active.reflectionId, origin.id);
  assert.equal(active.seasonId, next.id);
  assert.equal(active.dueDate, next.startsOn);
  assert.ok(wasInSeason(active, current.id) && wasInSeason(active, next.id));
  assert.equal(active.history[0].scheduledFor, item.dueDate);
  assert.equal(active.history[0].effect, "");
  assert.equal(item.history.length, 0);
  assert.deepEqual(ids(targetSeasons(moved, origin)), ["last"]);
  assert.throws(() => run(moved, plan), { status: 409 });
  const again = run(moved, { ...move, seasonId: next.id, date: next.endsOn, nextSeasonId: last.id, nextDate: last.startsOn });
  const done = run(again, { ...move, seasonId: last.id, date: last.endsOn, decision: "close",
    effect: "Easier transitions", nextSeasonId: "", nextDate: "" });
  const [closed] = done.followUps;
  assert.equal(closed.status, "closed");
  assert.deepEqual(closed.history.map(h => h.seasonId), ["current", "next", "last"]);
  assert.deepEqual(closed.history.map(h => h.nextSeasonId), ["next", "last", ""]);
  assert.equal(closed.history.at(-1).effect, "Easier transitions");
  assert.deepEqual(continuationSeasons(done, closed), []);
  assert.throws(() => run(done, move), { status: 409 });
});

test("Unsupported targets, ambiguous automatic moves and duplicate bookings are rejected before mutation", () => {
  for (const invalid of [{ nextSeasonId: undefined }, { nextSeasonId: previous.id, nextDate: previous.startsOn },
    { nextSeasonId: overlap.id }, { nextSeasonId: "unrelated" }, { nextDate: "2030-05-16" },
    { date: next.startsOn }, { date: "2029-12-04" }, { decision: "close" }]) {
    assert.throws(() => run(planned, { ...move, ...invalid }), { status: 400 });
  }
  assert.throws(() => run(planned, { ...move, seasonId: next.id }), { status: 409 });
  const booked = run(planned, { ...plan, seasonId: next.id, items: [{ ...plan.items[0], dueDate: next.startsOn }] });
  assert.deepEqual(ids(continuationSeasons(booked, item)), ["last"]);
  assert.throws(() => run(booked, move), { status: 409 });
  assert.equal(booked.followUps[0].history.length, 0);
});

test("Legacy histories gain their original season before a move and cannot be backdated", () => {
  const prior = { date: "2030-01-18", action: "Reviewed", effect: "Unknown", scheduledFor: item.dueDate,
    decision: "adjust", nextDate: current.endsOn, link };
  const legacy = { ...planned, followUps: [{ ...item, dueDate: prior.nextDate, history: [prior] }] };
  assert.throws(() => run(legacy, { ...move, date: "2030-01-17" }), { status: 400 });
  assert.throws(() => run(legacy, { ...move, nextSeasonId: "", nextDate: current.endsOn }), { status: 400 });
  const moved = run(legacy, move);
  assert.deepEqual(moved.followUps[0].history[0], { ...prior, seasonId: current.id, nextSeasonId: current.id });
  assert.equal(prior.seasonId, undefined);
});

test("IDP links require the enabled team mapping on new notes and check-ins", () => {
  assert.throws(() => run(model, { ...note, idp: link }), { status: 422 });
  assert.throws(() => run(planned, { ...move, link }), { status: 422 });
  const [linked] = run({ ...model, idpEnabled: true }, { ...note, idp: link }).reflections;
  assert.deepEqual(linked.idp, link);
  assert.doesNotMatch(viewNote(linked, false, false), /Open IDP focus/);
  assert.match(viewNote(linked, false, true), /Open IDP focus/);
});

test("Only a confirmed, provisioned original can seed future non-overlapping seasons", () => {
  const year = { id: "original", startsOn: "2026-01-01", endsOn: "2026-12-31" };
  const state = { ...model, seasons: [year, current, next, last] };
  const text = ["# Del B – Sample 2026", ...Array.from({ length: 6 }, (_, n) => "## " + (n + 1) + ". Example"),
    ...Array(78).fill("### Example"), ...Array(20).fill("| A | B |\n|---|---|\n| X | Y |\n"), ...Array(22).fill("- [ ] Example")].join("\n");
  const cmd = { type: "import", seasonId: year.id, confirmed: true, text };
  assert.throws(() => run(state, cmd), { status: 400 });
  const provisioned = { ...state, importSeasonId: year.id };
  assert.throws(() => run(provisioned, { ...cmd, confirmed: 1 }), { status: 400 });
  const imported = run(provisioned, cmd);
  assert.deepEqual(ids(targetSeasons(imported)), ["current", "next", "last"]);
  const target = { ...plan, items: [{ blockIds: ["b2", "b3"], agreement: "Discuss", dueDate: current.startsOn }] };
  assert.throws(() => run(imported, { ...target, seasonId: year.id }), { status: 400 });
  const seeded = run(imported, target);
  const moved = run(seeded, { ...move, id: seeded.followUps[0].id });
  assert.deepEqual(moved.followUps[0].blockIds, ["b2", "b3"]);
  assert.deepEqual(ids(targetSeasons(moved, null, ["b1", "b2"])), ["last"]);
  assert.equal(moved.document, imported.document);
});
