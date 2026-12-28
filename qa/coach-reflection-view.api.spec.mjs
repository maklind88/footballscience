import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const { readCoaches } = createRequire(import.meta.url)("../api/_lib/coach-reflection-view.js");
const { sendCoachReminder } = createRequire(import.meta.url)("../api/_lib/coach-response-overview.js");
const team = { id: "cc288be1-053e-4282-aa72-d9766b725575", organizationId: "7f29c218-4a7a-4abf-ac12-db2bfed14993", status: "active" };
const owner = "7f647ad1-4d87-412c-8938-29fced662f61";
const reader = "1552a478-c963-4dc5-8400-0d127948b9cc";
const coach = "337fe2ea-75de-497e-99a0-05447dbf260f";
const other = "526fc858-a9ee-48d5-8dfc-2ffba3dcc4cc";
const day = "2027-01-21";
const earlier = "2027-01-19";
const prefix = "fs-coach-reflection-v1:" + team.id + ":";
const key = (date, author) => prefix + date + ":" + author;
const context = (id = owner, role = "admin") => ({
  actor: { id, role, status: "active", canPreviewWorkspaces: id === owner }, team,
});
const answer = { observed: "Compact shape", performance: "I intervened too early", next: "Allow more time", at: 1799220000000 };

function record(author, date = day, fields = {}) {
  return {
    organization_id: team.organizationId, state_key: key(date, author), module_id: "session-planner",
    revision: 1, removed: false, value: JSON.stringify({
      teamId: team.id, date, entries: [{ ...answer, author, notes: "Exercise notes", ...fields }],
    }),
  };
}

// Supply an access decision rather than source credentials. The reader must
// obtain it again on each request before querying even a list of dates.
function fixture(records = [record(coach)]) {
  const grants = new Set([reader]);
  const reads = [], lookups = [];
  const deps = {
    allowed: async ({ actor }) => actor.status === "active" && (actor.canPreviewWorkspaces || grants.has(actor.id)),
    async names(ctx, ids) {
      expect(ctx.team).toEqual(team);
      lookups.push(ids);
      return new Map([[coach, "Zoe"], [other, "Avery"]]);
    },
    async rows(table, filters) {
      expect(table).toBe("platform_app_state_records");
      expect(filters).toMatchObject({
        organization_id: "eq." + team.organizationId, module_id: "eq.session-planner",
        removed: "eq.false", order: "state_key.desc",
      });
      reads.push(filters);
      if (filters.select === "state_key") {
        expect(filters.state_key).toBe("like." + prefix + "*");
        const start = Number(filters.offset);
        return { ok: true, rows: records.slice(start, start + Number(filters.limit)).map(({ state_key }) => ({ state_key })) };
      }
      expect(filters.select).toBe("organization_id,state_key,module_id,removed,value,revision");
      const start = filters.state_key.slice("like.".length, -1);
      return { ok: true, rows: records.filter(row => row.state_key.startsWith(start)) };
    },
  };
  return { grants, reads, lookups, deps };
}

test("The coaches view accepts owner and named reader grants, checking revocation before every history lookup", async () => {
  const { grants, reads, lookups, deps } = fixture();
  const selected = context(reader, "analyst");
  for (const actor of [context(), selected]) {
    const result = await readCoaches(actor, day, deps);
    expect(result.status).toBe(200);
    expect(result.payload.coaches).toEqual([{ name: "Zoe", entries: [answer] }]);
  }
  grants.clear();
  const inactive = context();
  inactive.actor.status = "paused";
  const before = [reads.length, lookups.length];
  for (const denied of [selected, inactive, context(other), context(other, "team-admin"), context(coach, "coach")]) {
    const result = await readCoaches(denied, day, deps);
    expect(result.status).toBe(403);
    expect(result.payload).toEqual({ ok: false, reason: expect.any(String) });
  }
  expect((await readCoaches(context(), null, { ...deps, allowed: () => "true" })).status).toBe(403);
  expect([reads.length, lookups.length]).toEqual(before);
});

test("Only the selected day's named personal answers appear in the reader, with no author IDs, revisions or notes", async () => {
  const past = { performance: "Earlier reflection" };
  const { reads, lookups, deps } = fixture([record(reader, earlier, past), record(coach), record(other)]);
  expect(await readCoaches(context(), null, deps)).toEqual({ status: 200, payload: {
    ok: true, userId: owner, teamId: team.id, view: "coaches", date: day, days: [{ date: day }, { date: earlier }],
    coaches: [{ name: "Avery", entries: [answer] }, { name: "Zoe", entries: [answer] }],
  } });
  expect(reads[1].state_key).toBe("like." + prefix + day + ":*");
  expect(lookups).toEqual([[coach, other]]);
  const history = await readCoaches(context(), earlier, deps);
  expect(history.payload.coaches).toEqual([{ name: "Coach", entries: [{ ...answer, ...past }] }]);
  expect(reads[3].state_key).toBe("like." + prefix + earlier + ":*");
  expect(lookups[1]).toEqual([reader]);
});

test("Season Review indexes names across the selected season but returns only one day's answers", async () => {
  const range = { from: "2026-12-01", to: day };
  const { deps, reads, grants } = fixture([
    record(coach, "2026-11-30"), record(other, range.from, { performance: "December" }),
    record(coach, earlier), record(coach), record(other), record(other, "2027-01-22"),
  ]);
  const actor = context(reader, "analyst");
  const first = await readCoaches(actor, null, { ...deps, range });
  expect(first.payload.days).toEqual([
    { date: day, names: ["Avery", "Zoe"] }, { date: earlier, names: ["Zoe"] }, { date: range.from, names: ["Avery"] },
  ]);
  expect(first.payload.date).toBe(day);
  expect(first.payload.coaches).toHaveLength(2);
  for (const secret of [coach, other, "December", "Exercise notes"]) expect(JSON.stringify(first.payload)).not.toContain(secret);
  expect(reads).toHaveLength(2);
  const december = await readCoaches(actor, range.from, { ...deps, range });
  expect(december.payload.coaches[0].entries[0].performance).toBe("December");
  expect(reads).toHaveLength(3);
  grants.clear();
  expect((await readCoaches(actor, earlier, { ...deps, range })).status).toBe(403);
  expect(reads).toHaveLength(3);
});

test("An invalid or empty season never falls back to the latest private answers", async () => {
  const { deps, reads, lookups } = fixture();
  const range = { from: "2025-01-01", to: "2025-12-31" };
  for (const invalid of [{ from: day }, { from: day, to: earlier }, { ...range, to: "2025-02-29" }]) {
    expect((await readCoaches(context(), null, { ...deps, range: invalid })).status).toBe(400);
  }
  expect((await readCoaches(context(), day, { ...deps, range })).status).toBe(400);
  expect(reads).toHaveLength(0);
  expect((await readCoaches(context(), null, { ...deps, range })).payload).toMatchObject({ days: [], coaches: [] });
  expect(lookups).toHaveLength(0);
  expect(reads).toHaveLength(1);
});

test("Malformed dates never trigger reads and an empty day never falls back to other reflections", async () => {
  const { reads, lookups, deps } = fixture([]);
  for (const invalid of ["2027-02-29", "21/01/2027", day + ":" + other, day + "T13:30:00Z"]) {
    expect((await readCoaches(context(), invalid, deps)).status).toBe(400);
  }
  expect(reads).toHaveLength(0);
  expect((await readCoaches(context(), undefined, deps)).payload).toMatchObject({ view: "coaches", days: [], coaches: [] });
  expect(reads).toHaveLength(1);
  expect(lookups).toEqual([]);
  const existing = fixture();
  const result = await readCoaches(context(), earlier, existing.deps);
  expect(result.payload).toMatchObject({ date: earlier, days: [{ date: day }, { date: earlier }], coaches: [] });
  expect(existing.lookups).toEqual([]);
});

test("Invalid index keys and cross-team, cross-author, duplicate or removed records fail closed before names are fetched", async () => {
  const valid = record(coach);
  const { lookups, deps } = fixture();
  const foreign = valid.state_key.replace(team.id, other);
  for (const state_key of [foreign, key("2027-02-30", coach), key(day, "not-a-coach"), valid.state_key + ":extra"]) {
    await expect(readCoaches(context(), day, {
      ...deps, rows: () => ({ ok: true, rows: [{ state_key }] }),
    })).rejects.toThrow();
  }
  for (const wrong of [
    { state_key: foreign }, { state_key: key(day, other) }, { state_key: key(earlier, coach) },
    { module_id: "home" }, { removed: true }, { revision: 0 }, { organization_id: other },
    { value: valid.value.replace(team.id, other) }, { value: valid.value.replace(coach, other) },
    { value: record(coach, earlier).value }, { value: record(coach, day, { observed: "" }).value },
    null, // Duplicate coach in a single day.
  ]) {
    await expect(readCoaches(context(), day, {
      ...deps, rows: (table, filters) => filters.select === "state_key" ? deps.rows(table, filters)
        : { ok: true, rows: wrong ? [{ ...valid, ...wrong }] : [valid, valid] },
    })).rejects.toThrow();
  }
  expect(lookups).toEqual([]);
});

const seasonOwner = {
  actor: { ...context().actor, appMetadataRole: "admin" },
  team, date: day,
};
const archive = "2027-01-17";
const firstTraining = "2027-01-18";
const future = "2027-01-22";
const season = {
  range: { from: archive, to: future },
  roster: () => [{ id: other, name: "Alex Green", since: earlier }, { id: coach, name: "Alex Green" }],
  training: () => ["2026-12-30", firstTraining, earlier, day, future].map(date => ({ date })),
};

test("Owner season combines unanswered training days, membership dates and historic replies with distinct coach labels", async () => {
  const { deps, lookups, reads } = fixture([
    record(reader, archive), record(other, earlier, { observed: undefined }), record(coach, "2026-12-30"),
  ]);
  const options = { ...deps, ...season };
  const days = [
    { date: day, names: [], pending: ["Alex Green", "Alex Green (2)"], tracked: true },
    { date: earlier, names: ["Alex Green (2)"], pending: ["Alex Green"], tracked: true },
    { date: firstTraining, names: [], pending: ["Alex Green"], tracked: true },
    { date: archive, names: ["Coach"], pending: [], tracked: false },
  ];
  const latest = await readCoaches(seasonOwner, null, options);
  expect(latest.payload).toMatchObject({ overview: true, days, date: day, coaches: [] });
  expect(lookups).toEqual([[reader]]);
  const selected = await readCoaches(seasonOwner, earlier, options);
  expect(selected.payload).toEqual({
    ok: true, teamId: team.id, userId: owner, view: "coaches", overview: true, days, date: earlier,
    coaches: [{ name: "Alex Green (2)", entries: [{ performance: answer.performance, next: answer.next, at: answer.at }] }],
  });
  expect(reads.at(-1).state_key).toBe("like." + prefix + earlier + ":*");
  const historic = await readCoaches(seasonOwner, archive, options);
  expect(historic.payload).toMatchObject({ days, date: archive, coaches: [{ name: "Coach", entries: [answer] }] });
});

test("Responses outside known appointments stay readable but do not count toward season rates", async () => {
  const { deps } = fixture([record(other, firstTraining)]);
  const { payload } = await readCoaches(seasonOwner, firstTraining, { ...deps, ...season });
  expect(payload.days.find(item => item.date === firstTraining)).toMatchObject({
    names: ["Alex Green (2)"], pending: ["Alex Green"], outsideRoster: ["Alex Green (2)"],
  });
  expect(payload.coaches[0].name).toBe("Alex Green (2)");
});

test("Granted readers see saved replies only and cannot query the owner roster or training schedule", async () => {
  const { deps } = fixture([record(coach, earlier)]);
  let sourceCalls = 0;
  const unavailable = () => { sourceCalls++; throw new Error("Private staff information"); };
  const options = { ...deps, range: season.range, roster: unavailable, training: unavailable };
  const granted = await readCoaches(context(reader, "analyst"), null, options);
  expect(granted.payload).toEqual({
    ok: true, teamId: team.id, userId: reader, view: "coaches", days: [{ date: earlier, names: ["Zoe"] }],
    date: earlier, coaches: [{ name: "Zoe", entries: [answer] }],
  });
  expect(sourceCalls).toBe(0);
});

test("Roster or training failures preserve the owner's answer archive without guessing missing responses", async () => {
  const { deps } = fixture();
  const unavailable = () => { throw new Error("Staff service unavailable"); };
  for (const broken of [
    { roster: unavailable }, { training: unavailable }, { roster: () => [...season.roster(), season.roster()[0]] },
    { roster: () => [{ id: coach, name: "Alex", since: "2027-02-30" }] },
  ]) {
    const result = await readCoaches(seasonOwner, day, { ...deps, ...season, ...broken });
    expect(result.payload).toEqual({
      ok: true, teamId: team.id, userId: owner, view: "coaches", overviewUnavailable: true, date: day,
      days: [{ date: day, names: ["Zoe"] }], coaches: [{ name: "Zoe", entries: [answer] }],
    });
  }
});

const reminder = { action: "remind-pending", teamId: team.id, date: day };

test("Owner reminders recheck current appointments and replies, using only keys for the chosen team and day", async () => {
  const { deps } = fixture([]);
  const staff = season.roster();
  const saved = [];
  const deliveries = [];
  const options = {
    ...deps, ...season, roster: () => staff,
    async remind(ctx, date, ids) {
      expect(ctx).toBe(seasonOwner);
      expect(date).toBe(day);
      deliveries.push(ids);
      return { status: 200, payload: { reminded: ids.length } };
    },
  };
  expect((await readCoaches(seasonOwner, day, options)).payload.days[0].pending).toHaveLength(2);
  staff.splice(0, 1, { id: reader, name: "Taylor", since: day });
  saved.push({ state_key: key(day, coach) });
  options.rows = (table, filters) => {
    expect(table).toBe("platform_app_state_records");
    expect(filters).toMatchObject({
      organization_id: "eq." + team.organizationId, module_id: "eq.session-planner", removed: "eq.false",
      select: "state_key", state_key: "like." + prefix + day + ":*",
    });
    return { ok: true, rows: saved };
  };
  expect((await sendCoachReminder(seasonOwner, day, reminder, options)).payload.reminded).toBe(1);
  saved.push({ state_key: key(day, reader) });
  expect((await sendCoachReminder(seasonOwner, day, reminder, options)).payload.reminded).toBe(0);
  expect(deliveries).toEqual([[reader], []]);
});

test("Reminder requests require owner and reader access, a valid day and no client-selected recipients or message", async () => {
  const { deps } = fixture();
  const unexpected = () => { throw new Error("Unexpected access"); };
  const options = { ...deps, roster: unexpected, training: unexpected, rows: unexpected, remind: unexpected };
  for (const ctx of [context(reader, "analyst"), context(), { ...seasonOwner, actor: { ...seasonOwner.actor, status: "paused" } }]) {
    expect((await sendCoachReminder(ctx, day, reminder, { ...options, allowed: () => true })).status).toBe(403);
  }
  for (const permission of [false, "true"]) {
    expect((await sendCoachReminder(seasonOwner, day, reminder, { ...options, allowed: () => permission })).status).toBe(403);
  }
  for (const invalid of [null, { teamId: other }, { date: earlier }, { action: "save" }, { recipientIds: [coach] }, { text: "Hello" }]) {
    const body = invalid && { ...reminder, ...invalid };
    expect((await sendCoachReminder(seasonOwner, day, body, options)).status).toBe(400);
  }
  for (const date of [future, "2027-02-30", day + ":" + coach]) {
    expect((await sendCoachReminder(seasonOwner, date, { ...reminder, date }, options)).status).toBe(400);
  }
  expect((await sendCoachReminder(seasonOwner, day, reminder, { ...options, ...season, training: () => [] })).status).toBe(409);
});

test("Unavailable or out-of-scope reply keys cannot trigger reminders", async () => {
  let sent = false;
  const options = { ...fixture().deps, ...season, remind: () => { sent = true; } };
  for (const result of [
    { ok: false, rows: [] }, { ok: true, rows: null }, { ok: true, rows: Array(201).fill({ state_key: key(day, coach) }) },
    { ok: true, rows: [{ state_key: key(earlier, coach) }] },
    { ok: true, rows: [{ state_key: key(day, coach).replace(team.id, other) }] },
  ]) {
    await expect(sendCoachReminder(seasonOwner, day, reminder, { ...options, rows: () => result })).rejects.toThrow();
  }
  expect(sent).toBe(false);
});
