import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrations = [
  "20260825181453_leaderboard_foundation.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261129211251_player_account_requests.sql",
  "20261130032004_player_account_onboarding.sql",
  "20261201045212_player_daily_wellness.sql",
  "20261201141841_player_scheduled_rpe.sql",
];
const service = { role: "service_role", jwt: {} };
const week = "2026-11-23";
const movedWeek = "2026-11-30";
const day = "2026-11-24";
const movedDay = "2026-11-30";

const read = (user = 4, player = "player-one", monday = `'${week}'`, ids = "'{}'") =>
  `select public.read_performance_scheduled_rpe('${id(user)}', '${player}', ${monday}, ${ids})`;
const write = ({ user = 4, player = "player-one", activity = "session-a", date = `'${day}'`,
  title = "'Morning training'", type = "training", rating = "7" } = {}) =>
  `select public.submit_performance_scheduled_rpe('${id(user)}', '${player}', '${activity}',
    ${date}, ${title}, '${type}', ${rating}::smallint)`;

test("Scheduled RPE saves one scoped answer and keeps its original session details", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const run = (query, jwt = {}) => asActor(db, query, { ...service, jwt });
  const save = async (query) => (await sql(`set role service_role; ${query};`)).trim();
  const rows = async (query) => JSON.parse(await run(query));

  await sql(`alter table auth.users add column email text, add column email_confirmed_at timestamptz,
    add column deleted_at timestamptz, add column banned_until timestamptz,
    add column raw_app_meta_data jsonb, add column is_sso_user boolean;`);
  for (const migration of migrations) {
    await sql(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  await sql(`
    grant select on public.platform_organizations, public.platform_teams, public.platform_memberships to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
    where id = '${id(101)}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
    where id in ('${id(301)}', '${id(302)}', '${id(303)}');
    update public.platform_teams set status = 'paused' where id = '${id(303)}';
    update public.platform_memberships set role = 'performance' where user_id in ('${id(1)}', '${id(2)}');

    insert into auth.users (id, email_confirmed_at, raw_app_meta_data, banned_until)
    select user_id, case when confirmed then now() end, '{"role":"guest"}'::jsonb,
      case when banned then now() + interval '1 day' end
    from (values ('${id(4)}'::uuid, true, false), ('${id(5)}', true, false), ('${id(6)}', true, true),
      ('${id(7)}', true, false), ('${id(8)}', true, false), ('${id(9)}', false, false),
      ('${id(10)}', true, false)) identities(user_id, confirmed, banned);

    insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by, demo_until)
    values ('${id(101)}', '${id(301)}', 'player-one', '${id(4)}', '${id(1)}', null),
      ('${id(102)}', '${id(302)}', 'player-one', '${id(5)}', '${id(2)}', null),
      ('${id(101)}', '${id(301)}', 'banned', '${id(6)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'performance-qa-${id(7)}', '${id(7)}', '${id(1)}', now() + interval '1 day'),
      ('${id(101)}', '${id(303)}', 'inactive', '${id(8)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'unverified', '${id(9)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'player-two', '${id(10)}', '${id(1)}', null);

    insert into public.performance_rpe_checkins
      (organization_id, team_id, activity_id, activity_date, player_id, issued_by, rating, answered_at, answered_by)
    values ('${id(101)}', '${id(301)}', 'legacy-answered', '${day}', 'player-one', '${id(1)}', 0, now(), '${id(4)}'),
      ('${id(101)}', '${id(301)}', 'legacy-pending', '${day}', 'player-one', '${id(1)}', null, null, null),
      ('${id(102)}', '${id(302)}', 'session-a', '${day}', 'player-one', '${id(2)}', 9, now(), '${id(5)}'),
      ('${id(101)}', '${id(301)}', 'session-a', '${day}', 'player-two', '${id(1)}', 8, now(), '${id(10)}');
  `);

  await t.test("only the scoped service can read or submit for the bound eligible player", async () => {
    for (const role of ["anon", "authenticated"]) {
      const actor = { role, jwt: { sub: id(4) } };
      assert.equal(await statementOutcome(db, read(), actor), "42501");
      assert.equal(await statementOutcome(db, write(), actor), "42501");
      assert.equal(await statementOutcome(db, write().replace("public.", "app_private."), actor), "42501");
      assert.equal(await statementOutcome(db, "select * from public.performance_rpe_checkins", actor), "42501");
    }
    for (const [user, player] of [[4, "player-two"], [5, "player-one"], [6, "banned"],
      [7, `performance-qa-${id(7)}`], [8, "inactive"], [9, "unverified"], [1, "player-one"]]) {
      assert.equal(await run(read(user, player)), "");
      assert.equal(await run(write({ user, player })), "unavailable");
    }
    assert.equal(await run(read(), { sub: id(10) }), "");
    assert.equal(await run(write(), { sub: id(10) }), "unavailable");
    assert.deepEqual(await rows(read()), []);
    assert.deepEqual(await rows(read(4, "player-one", `'${week}'`, "array['session-a']")), []);
  });

  await t.test("rejects malformed reads and out-of-range or future responses", async () => {
    for (const invalid of [read(4, "player-one", `'${day}'`), read(4, "player-one", "'infinity'"),
      read(4, "player-one", `'${week}'`, "array_fill('a'::text, array[201])"),
      read(4, "player-one", `'${week}'`, "array[['a','b'] , ['c','d']]"),
      read(4, "player-one", `'${week}'`, "array[null]::text[]")]) {
      assert.equal(await run(invalid), "");
    }
    for (const bad of [{ rating: "0" }, { rating: "11" }, { rating: "null" }, { type: "recovery" },
      { activity: " " }, { title: "repeat('a', 161)" }, { title: "' '" },
      { date: "(now() at time zone 'America/New_York')::date + 1" }]) {
      assert.equal(await run(write(bad)), "invalid");
    }
  });

  await t.test("concurrent identical submissions are idempotent and other activities remain independent", async () => {
    assert.deepEqual(await Promise.all([save(write()), save(write())]), ["saved", "saved"]);
    assert.equal(await save(write({ rating: "8" })), "answered");
    assert.equal(await save(write({ activity: "session-b", type: "match", title: "'Reserve match'", rating: "1" })), "saved");
    assert.deepEqual(await rows(read()), [
      { activityId: "session-a", date: day, rating: 7, title: "Morning training", type: "training" },
      { activityId: "session-b", date: day, rating: 1, title: "Reserve match", type: "match" },
    ]);
    const count = await sql(`select count(*) from public.performance_rpe_checkins
      where organization_id = '${id(101)}' and player_id = 'player-one' and activity_id = 'session-a';`);
    assert.equal(count.trim(), "1");
  });

  await t.test("preserves source snapshots across date moves while a pending assignment follows the new date", async () => {
    assert.equal(await save(write({ date: `'${movedDay}'`, title: "'Renamed'" })), "answered");
    assert.deepEqual(await rows(read(4, "player-one", `'${movedWeek}'`, "array['session-a']")), [
      { activityId: "session-a", date: day, rating: 7, title: "Morning training", type: "training" },
    ]);
    assert.equal((await rows(read())).find((row) => row.activityId === "session-a")?.title, "Morning training");
    assert.deepEqual(await rows(read(4, "player-one", `'${movedWeek}'`, "array['legacy-answered']")), [
      { activityId: "legacy-answered", date: day, rating: 0, title: null, type: null },
    ]);
    const rescheduled = { activity: "legacy-pending", date: `'${movedDay}'`, title: "'Moved match'", type: "match", rating: "10" };
    assert.equal(await save(write(rescheduled)), "saved");
    assert.deepEqual(await rows(read(4, "player-one", `'${movedWeek}'`)), [
      { activityId: "legacy-pending", date: movedDay, rating: 10, title: "Moved match", type: "match" },
    ]);
    assert.equal(await save(write({ ...rescheduled, date: `'${day}'` })), "answered");
  });

  await t.test("revocation serializes with submissions and preserves Staff history", async () => {
    const { promise: locked, resolve: signalLock, reject: rejectLock } = Promise.withResolvers();
    const revoke = db.pg.start("psql", ["-X", "-qAt", "-w", "-v", "ON_ERROR_STOP=1"], {
      env: db.source, timeout: 10_000, onChunk: () => signalLock(),
    });
    revoke.done.catch(rejectLock);
    revoke.child.stdin.write(`begin;
      update public.performance_player_accounts set revoked_at = now() where user_id = '${id(4)}';
      select 'locked';\n`);
    try {
      await locked;
      assert.equal(await statementOutcome(db, write({ activity: "new-session" }), {
        ...service, before: "set local lock_timeout = '150ms';",
      }), "55P03");
      revoke.child.stdin.end("commit;\n");
      await revoke.done;
    } finally {
      if (!revoke.child.stdin.writableEnded) revoke.child.stdin.end("rollback;\n");
      await revoke.done.catch(() => {});
    }
    assert.equal(await run(read()), "");
    assert.equal(await run(write({ activity: "new-session" })), "unavailable");
    const staffRead = (user) => `select public.read_performance_player_checkins('${id(user)}', '${id(101)}',
      '${id(301)}', '${week}', array['player-one'], array['session-a','session-b'])`;
    assert.equal(await statementOutcome(db, staffRead(2), service), "42501");
    const staff = await rows(staffRead(1));
    assert.deepEqual(staff.linkedPlayerIds, []);
    assert.deepEqual(staff.rpe.map(({ activityId, rating }) => [activityId, rating]).sort(), [["session-a", 7], ["session-b", 1]]);
  });
});
