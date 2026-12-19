import assert from "node:assert/strict";
import test from "node:test";
import { createSeasonReviewHandler } from "../api/season-review.js";
import { applyReviewCommand, continuationSeasons, targetSeasons, wasInSeason } from "../src/modules/season-review/domain.mjs";

const uuid = n => "70000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [actorId, clubId, teamId, first, next, third, overlap] = [1, 2, 3, 4, 5, 6, 7].map(uuid);
const original = { id: first, startsOn: "2031-08-01", endsOn: "2032-05-31" };
const current = { id: next, startsOn: "2032-08-01", endsOn: "2033-05-31" };
const last = { id: third, startsOn: "2033-08-01", endsOn: "2034-05-31" };
const seasons = [original, current, last, { id: overlap, startsOn: original.endsOn, endsOn: current.endsOn }];
const model = { actorId, clubId, teamId, version: 3, seasons, reflections: [], followUps: [], idpEnabled: true };
const link = { playerId: "test", focusId: uuid(8) };
const createdAt = "2032-04-01T12:30:00.000Z";
const editedAt = "2032-04-03T13:30:00.000Z";
const movedAt = "2032-08-05T14:30:00.000Z";
const run = (state, command, now) => ({ ...state, ...applyReviewCommand(state, command, now) });
const content = {
  date: "2032-04-01", text: "Too many interruptions", decision: "Shorter meetings",
  rationale: "More time for practice", lesson: "", area: "3", category: "Improve", source: "Captain",
};
const create = { type: "reflection", seasonId: first, ...content, idp: link };
const saved = run(model, create, createdAt);
const [note] = saved.reflections;
const edit = { type: "reflection", id: note.id, seasonId: first, date: note.date, text: note.text };
const plan = {
  type: "activate", seasonId: first,
  items: [{ reflectionId: note.id, blockIds: [], agreement: "Review timing", dueDate: "2032-05-01" }],
};
const planned = run(saved, plan, editedAt);
const [item] = planned.followUps;
const move = { type: "reschedule", id: item.id, seasonId: first, nextSeasonId: next, nextDate: "2032-08-08" };

test("Only real edits save a flat snapshot of the previous version. Archive retains every version and link", () => {
  const fake = { revisions: [{ text: "forged" }], archivedAt: "invalid", updatedAt: "invalid" };
  assert.equal(run(model, { ...create, ...fake }).reflections[0].revisions, undefined);
  const same = run(saved, { ...edit, ...fake, text: "  " + content.text + "  " }, editedAt);
  assert.deepEqual(same.reflections, saved.reflections);
  const changed = run(same, { ...edit, ...fake, decision: "Use video", rationale: "", lesson: "Ask first" }, editedAt);
  const prior = { ...content, createdAt, updatedAt: createdAt, replacedAt: editedAt };
  assert.deepEqual(changed.reflections[0].revisions, [prior]);
  const again = run(changed, { ...edit, ...fake, text: "New observation" }, movedAt);
  assert.deepEqual(again.reflections[0].revisions, [prior, {
    ...content, decision: "Use video", rationale: "", lesson: "Ask first",
    createdAt, updatedAt: editedAt, replacedAt: movedAt,
  }]);
  const archived = run(again, { type: "archive", id: note.id, revisions: [] });
  assert.deepEqual(archived.reflections[0].revisions, again.reflections[0].revisions);
  assert.deepEqual(archived.reflections[0].idp, link);
  assert.throws(() => run(archived, edit), { status: 409 });
  assert.throws(() => run(again, { ...edit, seasonId: next, date: current.startsOn }), { status: 400 });
  assert.equal(note.revisions, undefined);
  assert.equal(changed.reflections[0].revisions.length, 1);
});

test("A single field change counts. Legacy notes gain no phantom versions for missing optional fields", () => {
  for (const field of [{ date: "2032-04-02" }, { text: "Different" }, { area: "2" }, { category: "" },
    { source: "Player" }, { decision: "" }, { rationale: "" }, { lesson: "Try this again" }]) {
    const state = run(saved, { ...edit, ...field });
    assert.equal(state.reflections[0].revisions.length, 1);
    assert.deepEqual(run(state, { ...edit, ...field }).reflections, state.reflections);
  }
  const legacy = { ...saved, reflections: [{ id: note.id, createdAt, seasonId: first, date: note.date, text: note.text }] };
  assert.deepEqual(run(legacy, edit).reflections, legacy.reflections);
  const [updated] = run(legacy, { ...edit, lesson: "Learned" }, editedAt).reflections;
  assert.equal(updated.revisions[0].updatedAt, createdAt);
  assert.equal(updated.revisions[0].lesson, "");
});

test("Rescheduling preserves identity and original dates without inventing a check-in or effect", () => {
  const moved = run(planned, { ...move, history: [{ effect: "forged" }], reschedules: [{}], link }, movedAt);
  const [active] = moved.followUps;
  assert.deepEqual(active, {
    ...item, updatedAt: movedAt, dueDate: move.nextDate, seasonId: next,
    reschedules: [{ seasonId: first, nextSeasonId: next, scheduledFor: item.dueDate, nextDate: move.nextDate, createdAt: movedAt }],
  });
  assert.equal(item.reschedules, undefined);
  assert.throws(() => run(moved, { ...edit, date: "2032-05-02" }), { status: 400 });
  const close = { type: "checkin", id: item.id, seasonId: next, date: "2032-08-13", action: "Discussed", decision: "close" };
  assert.throws(() => run(moved, { ...close, date: original.endsOn }), { status: 400 });
  const done = run(moved, close);
  const [closed] = done.followUps;
  assert.equal(closed.status, "closed");
  assert.deepEqual(closed.reschedules, active.reschedules);
  assert.equal(closed.history.length, 1);
  assert.equal(closed.history[0].scheduledFor, move.nextDate);
  assert.equal(closed.history[0].date, close.date);
  assert.equal(closed.history[0].effect, "");
  assert.throws(() => run(done, { ...edit, date: "2032-05-02" }), { status: 400 });
  assert.throws(() => run(done, { ...move, seasonId: next, nextSeasonId: third, nextDate: last.startsOn }), { status: 409 });
});

test("Every occupied season stays reserved, including moves before a check-in and legacy IDP evidence", () => {
  const prior = { date: "2032-04-29", scheduledFor: "2032-04-30", decision: "keep",
    action: "Met", effect: "", link, nextDate: item.dueDate };
  const legacy = { ...planned, followUps: [{ ...item, history: [prior] }] };
  const moved = run(legacy, move);
  const advanced = run(moved, { ...move, seasonId: next, nextSeasonId: third, nextDate: last.startsOn });
  const [active] = advanced.followUps;
  assert.deepEqual(active.history, [{ ...prior, seasonId: first, nextSeasonId: first }]);
  assert.equal(active.reschedules.length, 2);
  for (const id of [first, next, third]) assert.ok(wasInSeason(active, id));
  assert.equal(wasInSeason(active, overlap), false);
  assert.deepEqual(targetSeasons(advanced, note), []);
  assert.throws(() => run(advanced, plan), { status: 409 });
  assert.throws(() => run(moved, move), { status: 409 });
  assert.equal(prior.seasonId, undefined);
});

test("Explicit origin, a free later season and an in-season date are required", () => {
  for (const patch of [{ nextSeasonId: undefined }, { nextSeasonId: first, nextDate: original.endsOn },
    { nextSeasonId: overlap }, { nextSeasonId: "unavailable" }, { nextDate: "2033-02-29" },
    { nextDate: "2032-07-31" }, { nextDate: "2033-06-01" }, { nextDate: undefined }]) {
    assert.throws(() => run(planned, { ...move, ...patch }), { status: 400 });
  }
  for (const patch of [{ id: "other" }, { seasonId: next }, { seasonId: undefined }]) {
    assert.throws(() => run(planned, { ...move, ...patch }), { status: 409 });
  }
  const booked = run(planned, { ...plan, seasonId: next, items: [{ ...plan.items[0], dueDate: current.startsOn }] });
  assert.deepEqual(continuationSeasons(booked, item), [last]);
  assert.throws(() => run(booked, move), { status: 409 });
  assert.equal(booked.followUps[0].seasonId, first);
});

test("API rejects stale or wrongly scoped moves and sends both server-verified season guards to the RPC", async () => {
  const writes = [];
  const handler = createSeasonReviewHandler({
    readActor: async () => ({ id: actorId, teamId, organizationId: uuid(9), status: "active",
      appMetadataRole: "admin", role: "admin", canPreviewWorkspaces: true }),
    call: async (id, input) => {
      assert.equal(id, actorId);
      if (!input) return planned;
      writes.push(input);
      return { ...planned, version: planned.version + 1, followUps: input.followUps };
    },
  });
  const send = async (override = {}) => {
    const command = { ...move, seasonChecks: [], link, history: [{ effect: "forged" }], action: "import" };
    const body = { actorId, clubId, teamId, version: planned.version, command, ...override };
    const response = { setHeader() {}, end() {} };
    await handler({ method: "POST", headers: { "content-type": "application/json" }, body }, response);
    return response.statusCode;
  };
  assert.equal(await send({ version: 1 }), 409);
  assert.equal(await send({ teamId: uuid(10) }), 403);
  assert.equal(await send({ clubId: uuid(10) }), 403);
  assert.equal(await send({ actorId: uuid(10) }), 403);
  assert.equal(writes.length, 0);
  assert.equal(await send(), 200);
  const [{ followUps, ...guard }] = writes;
  assert.deepEqual(guard, {
    action: "checkin", teamId, clubId, version: planned.version,
    seasonId: first, startsOn: original.startsOn, endsOn: original.endsOn,
    seasonChecks: [{ seasonId: next, startsOn: current.startsOn, endsOn: current.endsOn }],
  });
  assert.deepEqual(followUps[0].history, []);
  assert.equal(followUps[0].reschedules.length, 1);
});
