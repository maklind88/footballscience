import assert from "node:assert/strict";
import test from "node:test";
import { gameModelActionMetadata } from "../api/_lib/idp-game-model-action.js";
import { normalizeIdpFocus } from "../src/modules/idp/domain/idp.models.mjs";
import { handleTraining } from "../api/_lib/idp-training.js";
import { selectIdpTrainingActivities } from "../src/modules/idp/idp-training-schedule.mjs";

const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const date = "2027-01-12";
const playerId = "player-a";
const owner = { id: uuid(1), role: "coach", status: "active" };
const colleague = { ...owner, id: uuid(2) };
const admin = { ...colleague, role: "team-admin" };
const session = { id: "am", date, type: "training", title: "IDP", time: "10:00-10:15" };
const start = Date.parse(date + "T10:00:00-05:00");
const end = start + 15 * 60000;

function activities(now = start - 1, event = session) {
  return selectIdpTrainingActivities({
    events: [event], teamId: uuid(91), organizationId: uuid(92), now, timeZone: "America/New_York",
  });
}

// Real card and Schedule selectors, with all permissions, reads and writes
// confined to the injected request and the test's own in-memory rows.
function fixture() {
  const profile = { id: uuid(5), player_id: playerId, primary_owner_id: owner.id, privateNote: "test-only" };
  const main = {
    id: uuid(6), player_id: playerId, profile_id: profile.id, status: "Active", category: "Technical",
    title: "Ball Carrying", focus_level: "main", row_version: 4, metadata: { privateNote: "test-only" },
  };
  const support = { ...main, id: uuid(7), focus_level: "secondary", title: "Directional First Touch", metadata: {} };
  const source = {
    people: [profile], focuses: [support, main], activities: activities(), actions: new Map(), blocks: [],
    squad: new Map([[playerId, { id: playerId, position: "CB", medicalPlayerId: "medical-a" }]]),
    participation: new Map([[date + "/" + playerId, "full"]]),
    days: { [date]: { mainFocus: "Build Up", subPhases: ["Build Up"], miniGamePrinciples: ["FT3"] } },
  };
  const writes = [];
  const io = {
    staffContext: async (actor, teamId) => teamId === "team-ncc-first"
      ? { actor, date, canView: () => true, canEdit: () => true } : null,
    readTrainingSource: async () => source,
    scopedRows: async () => [],
    insertRow: async (table, patch) => {
      writes.push({ table, patch });
      if (source.blocks.some(b => b.player_id === patch.player_id && b.activity_id === patch.activity_id)) {
        return { ok: false, status: 409 };
      }
      const saved = { ...patch, id: uuid(50 + writes.length), row_version: 1 };
      source.blocks.unshift(saved);
      return { ok: true, payload: [saved] };
    },
    patchRows: async (table, params, patch) => {
      const where = Object.fromEntries(params);
      writes.push({ table, patch, where });
      const saved = source.blocks.find(b => Object.entries(where).every(([k, v]) => v === "eq." + b[k]));
      if (!saved) return { ok: true, payload: [] };
      Object.assign(saved, patch, { row_version: saved.row_version + 1 });
      return { ok: true, payload: [saved] };
    },
  };
  const request = (body, actor = owner, player = playerId) =>
    handleTraining({ actor, query: new URLSearchParams(player ? { playerId: player } : {}), body }, io);
  const rows = async (actor, player) => {
    const response = await request(undefined, actor, player);
    assert.equal(response.status, 200);
    return response.payload.rows;
  };
  const first = async actor => (await rows(actor))[0];
  const save = (row, decision, extra = {}, actor = owner) => request({
    activityId: row.activityId, version: row.version, exerciseId: row.card.id, focusId: row.focusId,
    decision, confirmed: true, ...extra,
  }, actor);
  return { source, io, writes, main, support, profile, request, first, save, rows };
}

test("The coach sees the real primary exercise ahead of supporting work, with no private fields on the squad board", async () => {
  const { source, first, rows, main, support, writes } = fixture();
  source.blocks.push({
    activity_id: "previous", training_on: "2027-01-09", player_id: playerId, skill_id: "drive-release",
    status: "completed", coaching_note: "staff-only note", rating: "Improving", actual_minutes: 6, clip_id: uuid(18),
  });
  const row = await first();
  assert.equal(row.level, "main");
  assert.equal(row.focusId, main.id);
  assert.equal(row.card.title, "Receive, Drive & Release");
  assert.equal(row.card.skillId, "drive-release");
  assert.equal(row.card.minutes, 8);
  assert.equal(row.theme, "Build Up · FT3");
  assert.equal(row.previous.note, "staff-only note");
  assert.ok(row.alternatives.some(item => item.focusId === support.id));
  assert.equal(new Set(row.alternatives.map(item => item.focusId + "/" + item.id)).size, row.alternatives.length);
  assert.doesNotMatch(JSON.stringify(row), /test-only|_save|primary_owner_id/);
  const all = await rows(owner, "");
  assert.deepEqual(JSON.parse(JSON.stringify(all)), [
    { playerId, date, time: "10:00", minutes: 8, available: true, status: "pending" },
  ]);
  assert.deepEqual(await rows(owner, "other"), []);
  assert.equal(writes.length, 0);
});

test("Supporting work is offered when the main focus has no technical task, never by guessing from position", async () => {
  const { source, main, support, first, rows } = fixture();
  main.title = "Positioning";
  assert.equal((await first()).focusId, support.id);
  support.status = "Archived";
  assert.deepEqual(await rows(), []);
  main.metadata = { game_model_action: { actionId: "action-a", positionId: "CB" } };
  const action = { title: "Drive Past Press", positionIds: ["CB"], directIds: ["drive-release"],
    technicalSkillIds: ["drive-release", "directional-first-touch"] };
  source.actions.set("action-a", action);
  assert.ok((await first()).alternatives.every(item => item.id.startsWith("middle-gate-drive-release")));
  main.metadata.technical_skill_id = "directional-first-touch";
  assert.equal((await first()).card.skillId, "directional-first-touch");
  action.technicalSkillIds = [];
  assert.deepEqual(await rows(), []);
  source.actions.clear();
  assert.deepEqual(await rows(), []);
});

test("An explicit change can select the supporting task, with one durable row through approval, removal and restoration", async () => {
  const { source, first, save, writes, profile, support } = fixture();
  const initial = await first();
  const alternative = initial.alternatives.find(item => item.focusId === support.id);
  const choice = { focusId: support.id, exerciseId: alternative.id };
  assert.equal((await save(initial, "approved", choice)).status, 409);
  assert.equal((await save(initial, "changed", choice)).status, 200);
  const changed = await first();
  assert.equal(changed.level, "secondary");
  assert.equal(changed.card.skillId, "directional-first-touch");
  assert.equal((await save(changed, "approved")).status, 200);
  assert.equal((await save(changed, "approved")).status, 409);
  const block = source.blocks[0];
  assert.deepEqual(writes[1].where, {
    organization_id: "eq.club-ncc", team_id: "eq.team-ncc-first", player_id: "eq." + playerId,
    profile_id: "eq." + profile.id, activity_id: "eq.am", id: "eq." + block.id, row_version: "eq.1",
  });
  assert.equal((await save(await first(), "removed")).status, 200);
  assert.equal((await save(await first(), "approved")).status, 409);
  assert.equal((await save(await first(), "changed")).status, 200);
  assert.equal(source.blocks.length, 1);
  assert.equal(block.row_version, 4);
  assert.equal(writes.filter(w => !w.where).length, 1);
  assert.ok(writes.every(w => w.table === "idp_training_blocks"));
});

test("Only the assigned coach or an authorized administrator can act, regardless of client-supplied claims", async () => {
  const { first, save, request, writes, profile, io } = fixture();
  const row = await first();
  assert.equal(row.canManage, true);
  assert.equal((await first(colleague)).canManage, false);
  const claims = { actor: owner, role: "admin", primaryOwnerId: colleague.id, canManage: true };
  assert.equal((await save(row, "approved", claims, colleague)).status, 403);
  assert.equal((await request({}, owner, "")).status, 400);
  assert.equal((await request(undefined, { role: "guest" })).status, 403);
  profile.primary_owner_id = null;
  assert.equal((await save(row, "approved")).status, 403);
  assert.equal(writes.length, 0);
  const current = await first(admin);
  assert.equal(current.canManage, true);
  assert.equal((await save(current, "approved", {
    playerId: "wrong", teamId: "other", createdBy: owner.id, skillId: "invalid", plannedMinutes: 120,
  }, admin)).status, 200);
  assert.deepEqual([writes[0].patch.created_by, writes[0].patch.player_id, writes[0].patch.skill_id,
    writes[0].patch.planned_minutes], [admin.id, playerId, "drive-release", 8]);
  for (const key of ["schedule", "idp", "player-profiles"]) {
    io.staffContext = async () => ({ canView: module => module !== key });
    assert.equal((await request()).status, 403);
    assert.equal((await save(row, "approved")).status, 403);
  }
  io.staffContext = async () => null;
  assert.equal((await request()).status, 403);
  assert.equal(writes.length, 1);
});

test("A hold or changed availability blocks approval, and unverified participation requires staff confirmation", async () => {
  const { source, first, save, writes } = fixture();
  const draft = await first();
  source.participation.set(date + "/medical-a", "hold");
  assert.equal((await save(draft, "approved")).status, 409);
  const held = await first();
  assert.equal(held.availability, "hold");
  assert.equal((await save(held, "approved", { availability: "full" })).status, 400);
  source.participation = null;
  assert.equal((await save(await first(), "approved")).status, 400);
  source.participation = new Map();
  const check = await first();
  assert.equal(check.availability, "check");
  assert.equal((await save(check, "approved", { confirmed: false })).status, 400);
  assert.equal(writes.length, 0);
  assert.equal((await save(check, "approved")).status, 200);
});

test("An IDP coach with read-only workspace access cannot save a decision", async () => {
  const { io, first, save, writes } = fixture();
  io.staffContext = async () => ({ canView: () => true, canEdit: () => false });
  const row = await first();
  assert.equal(row.canManage, false);
  assert.equal((await save(row, "approved")).status, 403);
  assert.deepEqual(writes, []);
});

test("Stale claims and disappeared participants fail, while rescheduling updates the same pending decision", async () => {
  const { main, source, first, save, rows, writes } = fixture();
  const initial = await first();
  for (const change of [{ version: "old" }, { activityId: "stale" }, { exerciseId: "archived" }, { focusId: "foreign" }]) {
    assert.equal((await save(initial, "approved", change)).status, 409);
  }
  main.row_version++;
  assert.equal((await save(initial, "approved")).status, 409);
  assert.equal(writes.length, 0);
  assert.equal((await save(await first(), "approved")).status, 200);
  const beforeMove = await first();
  source.activities = activities(start, { ...session, date: "2027-01-13" });
  assert.equal((await save(beforeMove, "removed")).status, 409);
  const moved = await first();
  assert.equal(moved.status, "pending");
  assert.equal((await save(moved, "approved")).status, 200);
  assert.equal(source.blocks.length, 1);
  assert.equal(source.blocks[0].training_on, "2027-01-13");
  source.activities = activities(start, { ...session, playerIds: ["player-b"] });
  assert.deepEqual(await rows(), []);
  assert.equal((await save(moved, "approved")).status, 409);
  source.activities = [];
  assert.equal((await save(moved, "approved")).status, 409);
  assert.equal(writes.length, 2);
});

test("An upcoming approval belongs to the actual individual practice, including its drawing", async () => {
  const { source, first, main, save, writes } = fixture();
  main.metadata.technical_skill_id = "drive-release";
  const initial = await first();
  assert.equal((await save(initial, "approved")).status, 200);
  assert.equal((await first()).status, "approved");
  source.squad.get(playerId).position = "RW";
  const mirrored = await first();
  assert.equal(initial.card.id, mirrored.card.id);
  assert.notDeepEqual(initial.card.diagram, mirrored.card.diagram);
  assert.equal(mirrored.status, "pending");
  assert.equal(source.blocks[0].status, "approved");
  assert.equal(writes.length, 1);
});

test("Concurrent inserts and version mismatches return conflicts without retrying or overwriting", async () => {
  const { io, first, save, writes } = fixture();
  const insert = io.insertRow;
  let attempts = 0;
  io.insertRow = async () => { attempts++; return { ok: false, status: 409 }; };
  const draft = await first();
  assert.equal((await save(draft, "approved")).status, 409);
  assert.equal(attempts, 1);
  io.insertRow = insert;
  assert.equal((await save(draft, "approved")).status, 200);
  io.patchRows = async () => { attempts++; return { ok: true, payload: [] }; };
  assert.equal((await save(await first(), "removed")).status, 409);
  assert.equal(attempts, 2);
  assert.equal(writes.length, 1);
  assert.equal((await first()).status, "approved");
});

test("Delivery is gated by start, review can be immediate and a coach can add optional evidence later", async () => {
  const { source, io, first, rows, save, writes, profile } = fixture();
  assert.equal((await save(await first(), "approved")).status, 200);
  const approved = await first();
  assert.equal((await save(approved, "completed", { stage: "train" })).status, 409);
  assert.equal((await save(approved, "missed")).status, 409);
  source.activities = activities(start);
  assert.equal((await first()).stage, "train");
  source.activities = activities(end);
  const review = await first();
  assert.equal(review.stage, "review");
  assert.equal((await save(review, "removed")).status, 409);
  for (const invalid of [{ actualMinutes: 0 }, { actualMinutes: 9 }, { actualMinutes: 1.5 }, { rating: "Elite" }]) {
    assert.equal((await save(review, "completed", invalid)).status, 400);
  }
  let clipQuery;
  io.scopedRows = async (table, fields, filter) => { clipQuery = { table, filter }; return []; };
  assert.equal((await save(review, "completed", { clipId: uuid(12) })).status, 400);
  assert.equal(clipQuery.table, "idp_clip_bank_items");
  assert.equal(clipQuery.filter.player_id, "eq." + playerId);
  assert.equal(clipQuery.filter.profile_id, "eq." + profile.id);
  assert.equal(writes.length, 1);
  assert.equal((await save(review, "completed", { actualMinutes: 6 })).status, 200);
  const done = await first();
  assert.equal(done.review.minutes, 6);
  assert.equal(done.review.rating, null);
  assert.equal((await save(done, "completed", {
    actualMinutes: 6, rating: "Improving", note: "  Drive straight.  ", measurement: "4/6",
  })).status, 200);
  const rated = await first();
  assert.equal(rated.review.rating, "Improving");
  assert.equal(rated.review.note, "Drive straight.");
  assert.equal(rated.review.measurement, "4/6");
  const broad = await rows(owner, "");
  assert.equal(broad[0].actualMinutes, 6);
  assert.doesNotMatch(JSON.stringify(broad), /Improving|Drive straight|4\/6|focusId|skillId|clipId|version/);
  assert.equal(source.blocks.length, 1);
  source.activities = activities(end, { ...session, date: "2027-01-13" });
  assert.deepEqual(await rows(), []);
  assert.equal(source.blocks[0].training_on, date);
});

test("Keep completed and missed work between sessions for this profile, off the Squad feed", async () => {
  const { source, first, save, request, profile, main } = fixture();
  source.activities = activities(start);
  await save(await first(), "approved");
  await save(await first(), "completed", { actualMinutes: 6, note: "Play in stride", rating: "Improving" });
  source.blocks.push({ ...source.blocks[0], profile_id: uuid(222), coaching_note: "Other player" });
  source.blocks.push({ ...source.blocks[0], activity_id: "pm", status: "missed", actual_minutes: null, rating: null, coaching_note: null });
  main.status = "Archived";
  source.activities = [];
  const board = (await request()).payload;
  assert.equal(board.rows.length, 0);
  assert.equal(board.recent.length, 2);
  assert.equal(board.recent[0].minutes, 6);
  assert.equal(board.recent[0].skill, "Drive & Release");
  assert.equal(board.recent[1].minutes, null);
  assert.doesNotMatch(JSON.stringify(board), /Other player/);
  assert.deepEqual((await request(undefined, owner, "other")).payload.recent, []);
  assert.equal((await request(undefined, owner, "")).payload.recent, undefined);
  profile.id = uuid(99);
  assert.deepEqual((await request()).payload.recent, []);
});

test("Coach-selected skills round-trip and clear without changing the existing action or notes", async () => {
  const metadata = { game_model_action: { actionId: "existing" }, evidence: { notes: "unchanged" } };
  const added = await gameModelActionMetadata({ technicalSkillId: "drive-release" }, metadata);
  assert.equal(normalizeIdpFocus({ metadata: added.metadata }).technicalSkillId, "drive-release");
  assert.deepEqual(added.metadata, { ...metadata, technical_skill_id: "drive-release" });
  assert.equal((await gameModelActionMetadata({ technicalSkillId: "foreign" }, metadata)).status, 400);
  const cleared = await gameModelActionMetadata({ technicalSkillId: "" }, added.metadata);
  assert.deepEqual(cleared.metadata, metadata);
  assert.equal(metadata.technical_skill_id, undefined);
});

test("A missed session records no technical exposure and no unsolicited review is created after training", async () => {
  const { source, rows, first, save } = fixture();
  source.activities = activities(end);
  assert.deepEqual(await rows(), []);
  source.activities = activities(start, { ...session, time: "10:00-10:04" });
  const short = await first();
  assert.ok(short.alternatives.every(item => item.minutes <= 4));
  assert.equal(short.card.variant, "lighter");
  assert.equal((await save(short, "approved")).status, 200);
  assert.equal((await save(await first(), "missed", { actualMinutes: 3, rating: "Consistent" })).status, 200);
  assert.equal(source.blocks[0].status, "missed");
  assert.equal(source.blocks[0].actual_minutes, undefined);
  assert.equal(source.blocks[0].rating, undefined);
  assert.equal((await first()).review, null);
});
