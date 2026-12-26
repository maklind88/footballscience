import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { reflect, completedDates, personalDates } = require("../api/_lib/session-reflections.js");
const { trainingNotices } = require("../api/_lib/home-training-notices.js");

const date = "2027-01-21";
const coach = "337fe2ea-75de-497e-99a0-05447dbf260f";
const colleague = "526fc858-a9ee-48d5-8dfc-2ffba3dcc4cc";
const owner = { teamId: "cc288be1-053e-4282-aa72-d9766b725575", organizationId: "7f29c218-4a7a-4abf-ac12-db2bfed14993" };
const prefix = "fs-training-reflection-v1:" + owner.teamId + ":";
const personalPrefix = "fs-coach-reflection-v1:" + owner.teamId + ":";
const personalKey = id => personalPrefix + date + ":" + id;
const answers = { worked: "Fast transitions", adjust: "Spacing", next: "Repeat the drill" };
const submission = { ...answers, teamId: owner.teamId, date, revision: 0 };
const thoughts = { observed: "Late press", performance: "I stepped in too often", next: "Give players space" };
const personal = { ...thoughts, teamId: owner.teamId, date, revision: 0, scope: "personal" };

// Exercise the real permission, date, context and reminder logic with an isolated record store.
function fixture() {
  const store = new Map();
  const queries = [];
  const writes = [];
  const schedule = { events: [{ date, title: "Training", type: "training", time: "11:00–12:30" }] };
  const session = {
    date, blocks: [{ title: "Pressing", postSessionNotes: "Closer" }, { title: "Finishing", postSessionNotes: "Earlier" }],
    goalkeeperPlan: { postSessionNotes: "Short passes" },
  };
  const state = {
    "football-workspace-hub-v3": { workspaceAccess: {} },
    "football-schedule-v1": schedule,
    "football-session-planner-v3": { sessions: { [date]: session } },
  };
  function context(id = coach, role = "coach") {
    const actor = { id, role, status: "active" };
    const team = { id: owner.teamId, organizationId: owner.organizationId, status: "active" };
    const member = { ...owner, relationship: "staff", status: "active", role, scope: "team" };
    const platform = { ok: true, actor, scope: { memberships: [member], teams: [team] } };
    const deps = {
      resolveTeam: () => owner, checkCoach: () => ({ ok: false, status: 403 }), delivery: () => ({ ok: false }),
      readRecord(key, organizationId = "global") {
        if (organizationId === "global") {
          expect(Object.hasOwn(state, key)).toBe(true);
          return { ok: true, entry: { key, organizationId, value: JSON.stringify(state[key]) } };
        }
        expect(organizationId).toBe(owner.organizationId);
        return { ok: true, entry: store.get(key) };
      },
    };
    return { actor, role, team, platform, deps, date, now: Date.parse(date + "T14:00:00-05:00") };
  }
  function rows(table, filters) {
    queries.push({ table, filters });
    const [left, right] = filters.state_key.slice("like.".length).split("*");
    const keys = [...store.keys()].filter(key => key.startsWith(left) && key.endsWith(right));
    return { ok: true, rows: keys.map(state_key => ({ state_key })) };
  }
  const api = {
    completed: ctx => completedDates(ctx, { rows }),
    personal: ctx => personalDates(ctx, { rows }),
    write(entry, expectedRevision) {
      writes.push({ entry, expectedRevision });
      if ((store.get(entry.key)?.revision ?? 0) !== expectedRevision) return { ok: false, status: 409 };
      store.set(entry.key, entry);
      return { ok: true, entry };
    },
  };
  const reminders = async ctx => trainingNotices({
    ...ctx, completedDates: await api.completed(ctx), personalDates: await api.personal(ctx),
  }, ctx.deps);
  return { context, store, writes, queries, schedule, api, reminders };
}

test("Legacy team reflections clear only the shared part. Exercise notes never complete a reflection", async () => {
  const { context, api, reminders, writes, schedule } = fixture();
  const first = context(), other = context(colleague);
  const before = await reflect(first, undefined, undefined, api);
  expect(before.payload).toMatchObject({
    date, revision: 0, entries: [], personal: { revision: 0, entries: [] },
    days: [{ date, saved: false, personalSaved: false }],
  });
  expect(before.payload.notes).toEqual([
    { label: "Pressing", note: "Closer" }, { label: "Finishing", note: "Earlier" },
    { label: "Goalkeepers", note: "Short passes" },
  ]);
  expect(await reminders(first)).toMatchObject([{ kind: "training-review", date, teamPending: true, personalPending: true }]);
  const saved = await reflect(first, date, { ...submission, worked: "  Fast transitions  " }, api);
  expect(saved).toMatchObject({ status: 200, payload: { ok: true, userId: coach, teamId: owner.teamId, date, saved: true, scope: "team" } });
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ expectedRevision: 0, entry: {
    key: prefix + date, organizationId: owner.organizationId, moduleId: "session-planner", revision: 1, updatedBy: coach,
  } });
  expect(JSON.parse(writes[0].entry.value)).toEqual({
    teamId: owner.teamId, date, entries: [{ ...answers, author: coach, at: first.now }],
  });
  for (const ctx of [first, other]) {
    expect(await reminders(ctx)).toMatchObject([{ date, teamPending: false, personalPending: true }]);
  }
  expect((await reflect(first, date, undefined, api)).payload.entries[0].mine).toBe(true);
  // Saved days remain accessible even after a training is moved in Schedule.
  const previous = "2027-01-19";
  schedule.events[0].date = previous;
  const history = (await reflect(other, undefined, undefined, api)).payload;
  expect(history.days).toEqual([{ date, saved: true, personalSaved: false }, { date: previous, saved: false, personalSaved: false }]);
  expect(history.entries).toEqual([{ ...answers, mine: false, at: first.now }]);
  expect(history.notes).toEqual(before.payload.notes);
  expect(JSON.stringify(history)).not.toContain(coach);
});

test("Each coach completes their own reflection in either order and sees their own history only", async () => {
  const { context, api, store, writes, reminders } = fixture();
  const me = context(), peer = context(colleague);
  const result = await reflect(me, date, { ...personal, observed: "  Late press  " }, api);
  expect(result).toMatchObject({ status: 200, payload: {
    ok: true, userId: coach, teamId: owner.teamId, date, saved: true, scope: "personal",
  } });
  expect(writes[0]).toMatchObject({ expectedRevision: 0, entry: {
    key: personalKey(coach), organizationId: owner.organizationId, moduleId: "session-planner", revision: 1, updatedBy: coach,
  } });
  expect(await reminders(me)).toMatchObject([{ date, teamPending: true, personalPending: false }]);
  expect(await reminders(peer)).toMatchObject([{ date, teamPending: true, personalPending: true }]);
  const peerView = (await reflect(peer, date, undefined, api)).payload;
  expect(peerView.personal).toEqual({ revision: 0, entries: [] });
  expect(peerView.days).toEqual([{ date, saved: false, personalSaved: false }]);
  expect(JSON.stringify(peerView)).not.toContain(thoughts.performance);
  // A staff role never changes the author behind the normal history endpoint.
  for (const role of ["admin", "team-admin", "club-admin"]) {
    const adminView = await reflect(context(colleague, role), date, undefined, api);
    expect(JSON.stringify(adminView)).not.toContain(thoughts.performance);
    expect(adminView.status).toBe(200);
    expect(adminView.payload.personal).toEqual({ revision: 0, entries: [] });
  }
  expect((await reflect(peer, date, { ...submission, scope: "team" }, api)).status).toBe(200);
  expect(await reminders(me)).toEqual([]);
  expect(await reminders(peer)).toMatchObject([{ date, teamPending: false, personalPending: true }]);
  const peerAnswer = { ...personal, performance: "I should demonstrate more" };
  expect((await reflect(peer, date, peerAnswer, api)).status).toBe(200);
  expect(await reminders(peer)).toEqual([]);
  const history = (await reflect(me, date, undefined, api)).payload;
  expect(history.days).toEqual([{ date, saved: true, personalSaved: true }]);
  expect(history.entries).toEqual([{ ...answers, mine: false, at: peer.now }]);
  expect(history.personal).toEqual({ revision: 1, entries: [{ ...thoughts, at: me.now }] });
  expect(JSON.stringify(history)).not.toContain(peerAnswer.performance);
  expect(store.size).toBe(3);
  expect(store.get(personalKey(colleague)).revision).toBe(1);
  expect(store.get(prefix + date).value).not.toContain(thoughts.performance);
});

test("Personal history survives a rescheduled day and a stale second tab cannot overwrite it", async () => {
  const { context, api, schedule, writes } = fixture();
  const me = context();
  expect((await reflect(me, date, personal, api)).status).toBe(200);
  const newer = { ...personal, next: "Wait for the second touch" };
  expect((await reflect(me, date, newer, api)).status).toBe(409);
  expect(writes).toHaveLength(1);
  expect((await reflect(me, date, { ...newer, revision: 1 }, api)).status).toBe(200);
  schedule.events = [];
  const history = (await reflect(me, undefined, undefined, api)).payload;
  expect(history.days).toEqual([{ date, saved: false, personalSaved: true }]);
  expect(history.personal).toMatchObject({ revision: 2, entries: [
    { ...thoughts, next: newer.next, at: me.now }, { ...thoughts, at: me.now },
  ] });
  expect((await reflect(context(colleague), undefined, undefined, api)).payload.days).toEqual([]);
});

test("Personal notes require two answers and preserve earlier three-answer reflections on the same day", async () => {
  const { context, api, writes } = fixture();
  const me = context();
  const current = { teamId: owner.teamId, date, scope: "personal", revision: 1 };
  const newer = { performance: "I listened", next: "Keep it brief" };
  expect((await reflect(me, date, personal, api)).status).toBe(200);
  for (const invalid of [{ next: newer.next }, { performance: newer.performance }, { ...newer, next: " " },
    { ...newer, observed: "" }, { ...newer, author: colleague }]) {
    expect((await reflect(me, date, { ...current, ...invalid }, api)).status).toBe(400);
  }
  expect((await reflect(me, date, { ...current, ...newer }, api)).status).toBe(200);
  expect(writes).toHaveLength(2);
  const result = await reflect(me, date, undefined, api);
  expect(result.payload.personal).toStrictEqual({
    revision: 2, entries: [{ ...newer, at: me.now }, { ...thoughts, at: me.now }],
  });
});

test("A concurrent save returns 409 and a fresh revision appends the actual second author", async () => {
  const { context, api, writes } = fixture();
  const other = context(colleague);
  const second = { ...submission, next: "Review tomorrow" };
  const conflict = await reflect(other, date, second, {
    ...api, async write(entry, revision) {
      // Another coach commits after the initial read and before the compare-and-swap.
      expect((await reflect(context(), date, submission, api)).status).toBe(200);
      return api.write(entry, revision);
    },
  });
  expect(conflict.status).toBe(409);
  expect((await reflect(other, date, second, api)).status).toBe(409);
  expect(writes).toHaveLength(2);
  expect((await reflect(other, date, { ...second, revision: 1 }, api)).status).toBe(200);
  expect(writes[2]).toMatchObject({ expectedRevision: 1, entry: { revision: 2, updatedBy: colleague } });
  expect((await reflect(other, date, undefined, api)).payload.entries).toEqual([
    { ...answers, next: second.next, mine: true, at: other.now }, { ...answers, mine: false, at: other.now },
  ]);
});

test("Invalid dates, incomplete submissions and forged author or team never consume the reminder", async () => {
  const { context, api, writes, reminders } = fixture();
  const ctx = context();
  for (const day of ["2027-02-30", "2027-01-20", "2027-01-22", "21/01/2027"]) {
    expect((await reflect(ctx, day, undefined, api)).status).toBe(400);
    expect((await reflect(ctx, day, { ...submission, date: day }, api)).status).toBe(400);
    expect((await reflect(ctx, day, { ...personal, date: day }, api)).status).toBe(400);
  }
  const { next, ...partial } = submission;
  for (const body of [null, partial, { ...submission, adjust: "  " }, { ...submission, next: next.repeat(200) },
    { ...submission, worked: false }, { ...submission, teamId: colleague }, { ...submission, author: colleague },
    { ...submission, date: "2027-01-20" }, { ...personal, author: colleague }, { ...personal, teamId: colleague },
    { ...personal, userId: colleague }, { ...personal, scope: "team" }, { ...personal, scope: "other" },
    { ...personal, performance: " " }, { ...personal, observed: false }, { ...personal, next: "a".repeat(1501) },
    { ...submission, scope: "personal" }, { ...submission, scope: "team", performance: "Private" }]) {
    expect((await reflect(ctx, date, body, api)).status).toBe(400);
  }
  expect(writes).toEqual([]);
  expect(await reminders(ctx)).toMatchObject([{ date, teamPending: true, personalPending: true }]);
});

test("Medical, Performance, revoked staff and an unrelated team cannot read history or save", async () => {
  const { context, api, queries, writes } = fixture();
  const revoked = context(), foreign = context();
  revoked.platform.scope.memberships[0].status = "revoked";
  foreign.team.id = colleague;
  for (const ctx of [revoked, foreign, context(coach, "medical"), context(coach, "performance")]) {
    expect((await reflect(ctx, date, undefined, api)).status).toBe(403);
    expect((await reflect(ctx, date, submission, api)).status).toBe(403);
    expect((await reflect(ctx, date, personal, api)).status).toBe(403);
  }
  expect(queries).toEqual([]);
  expect(writes).toEqual([]);
});

test("Completion history pages through scoped date keys only, rejecting malformed or unrelated records", async () => {
  const ctx = fixture().context();
  const days = Array.from({ length: 501 }, (_, i) => new Date(Date.parse(date) - i * 86400000).toISOString().slice(0, 10));
  const rows = (table, filters) => {
    expect(table).toBe("platform_app_state_records");
    expect(filters).toEqual({
      organization_id: "eq." + owner.organizationId, state_key: "like." + prefix + "*", removed: "eq.false",
      module_id: "eq.session-planner", select: "state_key", order: "state_key.desc", limit: "500", offset: expect.any(String),
    });
    const start = Number(filters.offset);
    return { ok: true, rows: days.slice(start, start + 500).map(day => ({ state_key: prefix + day })) };
  };
  expect([...(await completedDates(ctx, { rows }))]).toEqual(days);
  for (const key of [prefix + "2027-02-30", prefix.replace(owner.teamId, colleague) + date]) {
    await expect(completedDates(ctx, { rows: () => ({ ok: true, rows: [{ state_key: key }] }) })).rejects.toThrow();
  }
});

test("Personal completion queries select only the signed-in coach's date keys and reject unrelated results", async () => {
  const ctx = fixture().context();
  const rows = (table, filters) => {
    expect(table).toBe("platform_app_state_records");
    expect(filters).toMatchObject({
      organization_id: "eq." + owner.organizationId, state_key: "like." + personalPrefix + "*:" + coach,
      removed: "eq.false", module_id: "eq.session-planner", select: "state_key",
    });
    return { ok: true, rows: [{ state_key: personalKey(coach) }] };
  };
  expect([...(await personalDates(ctx, { rows }))]).toEqual([date]);
  const key = personalKey(coach);
  for (const invalid of [personalKey(colleague), key.replace(owner.teamId, colleague), key.replace(date, "2027-02-30"),
    key + ":extra", prefix + date]) {
    await expect(personalDates(ctx, { rows: () => ({ ok: true, rows: [{ state_key: invalid }] }) })).rejects.toThrow();
  }
});

test("An incorrect organization, record key or embedded writer cannot expose private content", async () => {
  const { context, api, store } = fixture();
  const me = context(), key = personalKey(coach);
  expect((await reflect(me, date, personal, api)).status).toBe(200);
  const original = store.get(key);
  for (const wrong of [
    { key: personalKey(colleague) }, { organizationId: colleague }, { moduleId: "home" }, { removed: true },
    { value: original.value.replaceAll(coach, colleague) }, { value: original.value.replaceAll(owner.teamId, colleague) },
  ]) {
    store.set(key, { ...original, ...wrong });
    await expect(reflect(me, date, undefined, api)).rejects.toThrow();
  }
});
