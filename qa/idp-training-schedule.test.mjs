import assert from "node:assert/strict";
import test from "node:test";
import { selectIdpTrainingActivities } from "../src/modules/idp/idp-training-schedule.mjs";
import { readIdpTrainingActivities } from "../api/_lib/idp-training-schedule.js";

const teamId = "53ef40f8-856c-45a8-92ca-eb4519910761";
const organizationId = "c64560e9-7f90-49f1-ba18-5386125d0560";
const date = "2027-01-12";
const timeZone = "America/New_York";
const marker = { id: "morning", date, time: "", type: "training", title: "IDP" };
const opens = Date.parse("2027-01-10T00:00:00-05:00");
const today = Date.parse(date + "T00:00:00-05:00");
const approved = {
  title: "IDP on field", audience: "TEAM", start: date + "T15:00:00.000Z", end: date + "T15:30:00.000Z",
};

function select(events = [marker], now = opens, options = {}) {
  return selectIdpTrainingActivities({ events, teamId, organizationId, now, timeZone, ...options });
}

test("Untimed IDP opens two local calendar days before the session and leaves the board at local midnight", () => {
  assert.deepEqual(select([marker], opens - 1), []);
  assert.deepEqual(select(), [{
    activityId: "morning", date, dueDate: "2027-01-10", reviewDate: date, title: "IDP",
    start: null, end: null, startMs: null, endMs: null, stage: "plan", playerIds: null,
  }]);
  assert.equal(select([marker], today)[0].stage, "train");
  const tomorrow = Date.parse("2027-01-13T05:00:00Z");
  assert.equal(select([marker], tomorrow - 1)[0].stage, "train");
  assert.deepEqual(select([marker], tomorrow), []);
});

test("Current Schedule is authoritative for additions, reschedules, cancellation, deletion and duplicate IDs", () => {
  const current = { ...marker, date: "2027-01-11" };
  assert.deepEqual(select([]), []);
  assert.equal(select([current])[0].dueDate, "2027-01-09");
  assert.deepEqual(select([{ ...current, date: "2027-01-13" }]), []);
  assert.deepEqual(select([current, marker]), []);
  for (const change of [
    { status: "cancelled" }, { status: "canceled" }, { canceledAt: "yesterday" }, { status: "postponed" },
    { archived: true }, { deletedAt: "today" }, { moved: true }, { removed: true }, { hidden: true },
    { draft: true }, { private: true }, { externalId: "outside" }, { visibility: "staff" }, { staffOnly: true },
    { teamId: "other" }, { organizationId: "other" }, { audience: "STAFF" }, { visibleToPlayers: false },
    { type: "meeting" }, { type: "other" }, { status: "completed" }, { title: "IDP review" },
    { title: "Training/IDP + Lift" }, { title: "Training/IDP" }, { title: "Training" }, { title: "Lift" },
    { id: "" }, { id: 42 }, { id: " space" }, { id: "bad\nid" }, { date: "" }, { time: "25:30" },
    { time: "09:00-24:01" }, { time: "09:00-09:00" }, { time: "unknown" },
  ]) assert.deepEqual(select([{ ...marker, ...change }]), [], JSON.stringify(change));
  assert.deepEqual(select([null, undefined, {}, null]), []);
  assert.deepEqual(select([{ ...marker, date: "2027-02-29" }], Date.parse("2027-02-28T13:00Z")), []);
});

test("Preserve player eligibility and distinguish multiple genuine activities on the same day", () => {
  const events = [
    { ...marker, id: "team", teamId, organizationId, time: "14:00" },
    { ...marker, id: "pair", playerIds: ["b", "a", "b"], time: "9:00 - 9:30" },
    { ...marker, id: "one", playerId: "c", time: "9:00–9:30" },
    { ...marker, id: "later", teamId: "team-north-carolina-courage", organizationId: "football-science-live" },
    { ...marker, id: "repeat", title: "  idp  " },
  ];
  assert.deepEqual(select(events).map(a => [a.activityId, a.start, a.playerIds]), [
    ["one", "09:00", ["c"]], ["pair", "09:00", ["a", "b"]], ["team", "14:00", null], ["later", null, null],
  ]);
  for (const fields of [
    { playerId: "" }, { playerIds: [] }, { playerIds: ["a", 123] }, { playerIds: "a" }, { playerIds: null },
    { playerId: "a", playerIds: ["b"] }, { participants: ["a"] }, { player_id: "p" },
  ]) assert.deepEqual(select([{ ...marker, ...fields }]), []);
});

test("Known slots switch at exact boundaries, retain same-day review and never infer duration from another block", () => {
  const slot = { ...marker, time: "9:00—09:20" };
  const start = Date.parse(date + "T14:00Z"), end = Date.parse(date + "T14:20Z");
  const activity = now => select([slot], now)[0];
  assert.equal(activity(start - 1).stage, "plan");
  assert.equal(activity(start).stage, "train");
  assert.equal(activity(end - 1).stage, "train");
  assert.equal(activity(end).stage, "review");
  assert.equal(activity(end).endMs, end);
  assert.equal(select([{ ...marker, time: "9:00" }], end)[0].end, null);
  assert.equal(select([{ ...marker, status: "completed" }], end)[0].stage, "review");
  const overnight = [{ ...marker, time: "23:45-00:10" }];
  const nightEnd = Date.parse("2027-01-13T05:10:00Z");
  assert.equal(select(overnight, nightEnd - 1)[0].stage, "train");
  assert.equal(select(overnight, nightEnd)[0].stage, "review");
  assert.equal(select(overnight, nightEnd)[0].reviewDate, "2027-01-13");
  assert.deepEqual(select(overnight, Date.parse("2027-01-14T05:00:00Z")), []);
});

test("Team zone drives due dates and clock changes, including repeated and skipped wall times", () => {
  const spring = [{ ...marker, date: "2027-03-15", time: "9:00-9:30" }];
  const due = Date.parse("2027-03-13T05:00Z");
  assert.deepEqual(select(spring, due - 1), []);
  assert.equal(select(spring, due)[0].startMs, Date.parse("2027-03-15T13:00Z"));
  assert.deepEqual(select([{ ...marker, date: "2027-03-14", time: "02:30" }], due), []);
  const autumn = [{ ...marker, date: "2027-11-07", time: "01:30" }];
  assert.equal(select(autumn, Date.parse("2027-11-07T05:45Z"))[0].startMs, Date.parse("2027-11-07T06:30Z"));
  assert.deepEqual(select([marker], opens, { timeZone: "America/Los_Angeles" }), []);
  assert.equal(select([marker], opens - 1, { timeZone: "Europe/Stockholm" })[0].stage, "plan");
  assert.deepEqual(select([marker], opens, { timeZone: "Unknown/Invalid" }), []);
});

test("Only a unique approved team clock supplements a Schedule IDP, without creating, overriding or leaking events", () => {
  const withAgenda = (entries, options = {}, events = [marker]) =>
    select(events, Date.parse(approved.end), { agenda: { timeZone, entries, ...options } });
  const [row] = withAgenda([approved, { ...approved, title: "Training" }]);
  assert.deepEqual([row.start, row.end, row.stage, row.title], ["10:00", "10:30", "review", "IDP"]);
  assert.deepEqual(withAgenda([approved], {}, []), []);
  assert.equal(withAgenda([approved, approved])[0].start, null);
  assert.equal(withAgenda([approved], { remainingMs: 0 })[0].start, null);
  assert.equal(withAgenda([approved], { timeZone: "Europe/Paris" })[0].start, null);
  assert.equal(withAgenda([approved], {}, [{ ...marker, time: "10:00" }])[0].end, "10:30");
  assert.equal(withAgenda([approved], {}, [{ ...marker, time: "10:20" }])[0].end, null);
  assert.equal(withAgenda([approved], {}, [{ ...marker, playerId: "a" }])[0].start, null);
  assert.equal(withAgenda([approved], {}, [{ ...marker, time: "10:00-10:15" }])[0].end, "10:15");
  assert.equal(withAgenda([approved], {}, [marker, { ...marker, id: "pm", time: "14:00" }])[1].start, null);
  for (const change of [{ title: "IDP cancelled" }, { title: "IDP Review" }, { audience: "STAFF" },
    { audience: "ORG" }, { start: date, end: "2027-01-13" }]) {
    assert.equal(withAgenda([{ ...approved, ...change }])[0].start, null);
  }
});

function staffContext() {
  const actor = { id: "301a19a9-6dc0-40fc-9d3a-ccc7880595d9", role: "coach", status: "active" };
  const team = { id: teamId, organizationId, status: "active" };
  const membership = { teamId, organizationId, role: actor.role, status: "active", relationship: "staff", scope: "team" };
  const platform = { ok: true, actor, scope: { teams: [team], memberships: [membership] } };
  return {
    actor, role: actor.role, team, platform, now: opens, zone: timeZone, canView: () => true,
    source: { type: "approved", teamId, organizationId, timeZone },
    agenda: { entries: [approved], timeZone, remainingMs: 3000 },
    deps: {
      resolveTeam: async () => ({ actor, teamId, organizationId }),
      readRecord: async key => {
        assert.equal(key, "football-schedule-v1");
        const value = JSON.stringify({ events: [{ ...marker, note: "sensitive" }] });
        return { ok: true, entry: { key, organizationId: "global", value } };
      },
    },
  };
}

test("Server verifies coach, Schedule and IDP access plus the canonical owner before reading the global snapshot", async () => {
  const ctx = staffContext();
  const [row] = await readIdpTrainingActivities(ctx);
  assert.equal(row.end, "10:30");
  assert.ok(!JSON.stringify(row).includes("sensitive"));
  ctx.source.teamId = "other";
  assert.equal((await readIdpTrainingActivities(ctx))[0].end, null);
  for (const alter of [
    c => { c.canView = key => key !== "schedule"; }, c => { c.canView = key => key !== "idp"; },
    c => { c.actor.playerOnly = true; }, c => { c.platform.scope.memberships[0].status = "inactive"; },
    c => { c.platform.scope.memberships[0].relationship = "player"; }, c => { c.team.status = "inactive"; },
    c => { c.deps.resolveTeam = () => ({ teamId: "other", organizationId, actor: c.actor }); },
    c => { c.deps.resolveTeam = () => ({ teamId, organizationId: "other", actor: c.actor }); },
  ]) {
    const input = staffContext();
    input.deps.readRecord = () => assert.fail("Unauthorized Schedule read");
    alter(input);
    assert.deepEqual(await readIdpTrainingActivities(input), []);
  }
});

test("Missing, removed and mismatched central records cannot be replaced by approved agenda or local data", async () => {
  const ctx = staffContext();
  for (const entry of [null, { removed: true }]) {
    ctx.deps.readRecord = () => ({ ok: true, entry });
    assert.deepEqual(await readIdpTrainingActivities(ctx), []);
  }
  for (const failed of [{ ok: false }, { ok: true, entry: { key: "other" } },
    { ok: true, entry: { key: "football-schedule-v1", organizationId: "other" } },
    { ok: true, entry: { key: "football-schedule-v1", organizationId: "global", value: "{}" } }]) {
    ctx.deps.readRecord = () => failed;
    await assert.rejects(readIdpTrainingActivities(ctx), /IDP schedule/);
  }
});

test("One real Schedule, Squad and staff source drives Home, Squad, the board and a coach decision", async t => {
  const { listPendingIdpBoard, handleTraining } = await import("../api/_lib/idp-training.js");
  const ctx = { ...staffContext(), date: "2027-01-10", canEdit: () => true };
  const actor = ctx.actor, playerId = "squad-1";
  const profile = { id: "profile", player_id: playerId, primary_owner_id: actor.id };
  ctx.deps.readIdpRoster = async () => [{ id: playerId, position: "Defender", primaryRole: "CB", status: "available" }];
  const days = { [date]: { mainFocus: "Build Up" }};
  const states = {
    "football-schedule-v1": { events: [marker] },
    "football-medical-team-v1": { records: [] },
    "football-periodization-v2": { days },
    "football-session-exercise-library-v1": [],
  };
  ctx.deps.readRecord = async key => ({ ok: true, entry: { key, organizationId: "global", value: JSON.stringify(states[key]) } });
  const database = {
    idp_profiles: [profile],
    idp_focuses: [{ id: "focus", profile_id: profile.id, player_id: playerId, focus_level: "main", category: "Technical",
      status: "Active", title: "Ball Carrying", row_version: 1 }],
    idp_training_blocks: [],
  };
  const origin = "https://training.invalid";
  for (const [key,value] of Object.entries({ SUPABASE_URL: origin, SUPABASE_SECRET_KEY: "synthetic-test" })) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { origin: host, pathname, searchParams } = new URL(url);
    assert.equal(host, origin);
    const name = pathname.split("/").at(-1);
    if (options.method === "POST") {
      assert.equal(name, "idp_training_blocks");
      database.idp_training_blocks.push({ ...JSON.parse(options.body), row_version: 1 });
    } else {
      assert.equal(options.method, "GET");
      assert.equal(searchParams.get("organization_id"), "eq.club-ncc");
      assert.equal(searchParams.get("team_id"), "eq.team-ncc-first");
    }
    return Response.json(database[name]);
  });
  const pending = () => listPendingIdpBoard(ctx, [playerId]);
  const read = (id,body) => handleTraining({ actor, query: new URLSearchParams({ playerId: id }), body }, { staffContext: async () => ctx });
  ctx.now = opens - 1;
  assert.deepEqual(await pending(), []);
  ctx.now = opens;
  const [alert] = await pending();
  assert.equal(alert.playerId, playerId);
  assert.equal(alert.activityId, marker.id);
  assert.equal((await read("")).payload.rows[0].status, "pending");
  const [card] = (await read(playerId)).payload.rows;
  assert.equal(card.theme, "Build Up");
  assert.equal(card.card.skillId, "drive-release");
  assert.equal(card.canManage, true);
  assert.equal((await read(playerId, { activityId: alert.activityId, version: card.version, decision: "approved",
    confirmed: true, exerciseId: card.card.id, focusId: card.focusId })).status, 200);
  assert.equal(database.idp_training_blocks.length, 1);
  assert.deepEqual(await pending(), []);
  assert.equal((await read("")).payload.rows[0].status, "approved");
  profile.primary_owner_id = "other";
  database.idp_training_blocks.length = 0;
  assert.deepEqual(await pending(), []);
  assert.equal((await read(playerId)).payload.rows[0].canManage, false);

  const { individualTrainingSeed } = await import("../src/modules/idp/training/library-seed.mjs");
  const libraryKey = "football-session-exercise-library-v1";
  const record = individualTrainingSeed().exercises.find(x => x.id === "idp-training-gk-hands-to-line");
  const normalRead = ctx.deps.readRecord;
  let libraryReads = 0;
  ctx.deps.readRecord = async key => {
    if (key === libraryKey) libraryReads++;
    return normalRead(key);
  };
  profile.primary_owner_id = actor.id;
  states[libraryKey] = [record];
  await pending();
  assert.equal(libraryReads, 1);
  database.idp_focuses[0].metadata = { technical_skill_id: "low-catch" };
  ctx.canView = key => key !== "session-planner";
  assert.deepEqual(await pending(), []);
  assert.equal(libraryReads, 1);
  ctx.canView = () => true;
  assert.equal((await pending()).length, 1);
  assert.equal(libraryReads, 2);
  const get = async () => (await read(playerId)).payload.rows[0];
  const approve = suggestion => read(playerId, { activityId: alert.activityId, version: suggestion.version,
    decision: "approved", confirmed: true, exerciseId: suggestion.card.id, focusId: suggestion.focusId });
  const stale = await get();
  assert.equal(stale.card.sourceId, record.id);
  record.title = "Gather & reset";
  assert.equal((await approve(stale)).status, 409);
  const fresh = await get();
  assert.equal(fresh.card.title, record.title);
  assert.equal((await approve(fresh)).status, 200);
  record.reviewNotes = [{ text: "private library notes" }];
  assert.equal((await get()).status, "approved");
  record.organization = "Serve from six metres.";
  assert.equal((await get()).status, "pending");
  assert.equal((await get()).card.setup, record.organization);
  assert.equal(database.idp_training_blocks[0].status, "approved");
  record.archivedAt = "2027-01-10T17:00:00Z";
  assert.deepEqual(await pending(), []);
  assert.equal(await get(), undefined);

  database.idp_training_blocks.length = 0;
  database.idp_focuses[0].metadata = { technical_skill_id: "drive-release" };
  const standard = await get();
  assert.equal(standard.card.title, "Receive, Drive & Release");
  assert.equal((await approve(standard)).status, 200);
  const edited = individualTrainingSeed().exercises.find(x => x.id === "idp-training-middle-gate");
  states[libraryKey].push({ ...edited, id: edited.id + "-copy", title: "Session Planner copy" });
  assert.equal((await get()).status, "approved");
  edited.title = "Attack the gate";
  edited.pitchSize = "19 × 12 m";
  states[libraryKey].push(edited);
  const changed = await get();
  assert.equal(changed.card.title, edited.title);
  assert.equal(changed.card.area, edited.pitchSize);
  assert.equal(changed.status, "pending");
  assert.equal((await pending()).length, 1);
  assert.equal(database.idp_training_blocks[0].status, "approved");
  edited.archivedAt = "2027-01-10T18:00:00Z";
  assert.equal(await get(), undefined);
  delete states[libraryKey];
  assert.equal(await get(), undefined);
});
