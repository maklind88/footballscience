import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const service = { role: "service_role", jwt: {} };
const migrations = [
  "20260825181453_leaderboard_foundation.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261201203758_player_medical_daily_participation.sql",
];
const localDay = "(statement_timestamp() at time zone 'America/New_York')::date";
const read = (user, player = "player-one") => `select public.read_player_medical_participation('${id(user)}', '${player}')`;
const write = (actor, { player = "player-one", operation = "publish", day = localDay,
  record = "one", version = "2026-11-30T14:05:00.000Z", percent = 50 } = {}) => `
  select public.manage_player_medical_participation('${id(actor)}', '${player}', ${day},
    '${record}', '${operation}', '${version}', ${percent})
`.trim();

test("Medical shares only today's current approved participation to the linked player", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const asService = async (query) => (await sql(`set role service_role; ${query};`)).trim();
  const readResult = async (user, player) => JSON.parse((await asService(read(user, player))) || "null");
  const permissions = () => sql(`
    insert into public.platform_app_state_records
      (organization_id, module_id, state_key, merge_policy, revision, value, removed, updated_by, value_hash)
    select 'global', 'medical-team', 'football-medical-team-v1', 'replace', 1,
      jsonb_build_object('players', jsonb_build_array(jsonb_build_object('id', 'player-one')),
        'records', jsonb_build_array(jsonb_build_object(
          'id', 'one', 'date', ${localDay}, 'playerId', 'player-one', 'participation', 50,
          'createdAt', '2026-11-30T14:00:00.000Z', 'updatedAt', '2026-11-30T14:05:00.000Z',
          'comment', 'excluded private note', 'coachNote', 'excluded coach note')), 'injuryPlans', '[]'::jsonb)::text,
      false, '', repeat('0', 64)
    union all
    select 'global', 'player-profiles', 'football-player-profiles-v1', 'replace', 1,
      '{"players":[{"id":"player-one","status":"available"}]}', false, '', repeat('0', 64)
    on conflict (organization_id, state_key) do update set value = excluded.value;
  `);
  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz, add column raw_app_meta_data jsonb;
    grant select on public.platform_organizations, public.platform_teams, public.platform_memberships to service_role;
  `);
  for (const migration of migrations) {
    await sql(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  await sql(`
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}' where id = '${id(101)}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}' where id = '${id(301)}';
    update public.platform_memberships set role = 'medical' where user_id = '${id(1)}';
    update public.platform_memberships set role = 'medical' where user_id = '${id(2)}';
    update public.platform_memberships set role = 'performance' where user_id = '${id(3)}';
    insert into auth.users (id, email_confirmed_at, raw_app_meta_data)
    values ('${id(4)}', now(), '{"role":"guest"}'), ('${id(5)}', now(), '{"role":"guest"}');
    insert into public.performance_player_accounts
      (organization_id, team_id, player_id, user_id, linked_by)
    values ('${id(101)}', '${id(301)}', 'player-one', '${id(4)}', '${id(1)}'),
      ('${id(102)}', '${id(302)}', 'player-one', '${id(5)}', '${id(2)}');
  `);
  await permissions();
  const today = (await sql(`select ${localDay};`)).trim();
  const expected = { date: today, percent: 50 };

  await t.test("only the authorized Medical scope can publish the exact saved percentage", async () => {
    assert.equal(await readResult(4), null);
    for (const role of ["anon", "authenticated"]) {
      const caller = { role, jwt: { sub: id(4) } };
      assert.equal(await statementOutcome(db, read(4), caller), "42501");
      assert.equal(await statementOutcome(db, write(1), caller), "42501");
    }
    assert.equal(await statementOutcome(db, "select * from public.medical_player_participation_shares", service), "42501");
    assert.equal(await asService(write(2)), "unavailable");
    assert.equal(await asService(write(3)), "unavailable");
    assert.equal(await asService(write(1, { player: "different-player" })), "unavailable");
    assert.equal(await asService(write(1, { version: "2026-11-30T14:00:00.000Z" })), "changed");
    assert.equal(await asService(write(1, { percent: 75 })), "changed");
    assert.equal(await asService(write(1, { day: `${localDay} - 1` })), "day-changed");
    assert.equal(await asService(write(1)), "published");
    assert.equal(await asService(write(1)), "published");
    assert.deepEqual(await readResult(4), expected);
    assert.equal(await readResult(4, "different-player"), null);
    assert.equal(await readResult(5), null);
    assert.equal(await asActor(db, read(4), { ...service, jwt: { sub: id(5) } }), "");
  });

  await t.test("withdraws and rejects a source change, supersession and later archive", async () => {
    assert.equal(await asService(write(1, { operation: "withdraw" })), "withdrawn");
    assert.equal(await asService(write(1, { operation: "withdraw" })), "not-shared");
    assert.equal(await readResult(4), null);
    assert.equal(await asService(write(1)), "published");
    await sql(`update public.platform_app_state_records
      set value = jsonb_set(value::jsonb, '{records,0,participation}', '75')::text
      where state_key = 'football-medical-team-v1';`);
    assert.equal(await readResult(4), null);
    await permissions();
    assert.equal(await asService(write(1)), "published");
    await sql(`update public.platform_app_state_records set value =
      jsonb_set(value::jsonb, '{records,1}', jsonb_build_object('id', 'two',
        'date', ${localDay}, 'playerId', 'player-one', 'participation', 75,
        'createdAt', '2026-11-30T15:00:00.000Z', 'updatedAt', '2026-11-30T15:00:00.000Z'))::text
      where state_key = 'football-medical-team-v1';`);
    assert.equal(await readResult(4), null);
    await sql(`update public.platform_app_state_records
      set value = jsonb_set(value::jsonb, '{records,1,archivedAt}', '"2026-11-30T16:00:00.000Z"')::text
      where state_key = 'football-medical-team-v1';`);
    assert.equal(await readResult(4), null);
    assert.equal(await asService(write(1)), "changed");
  });

  await t.test("suppresses a higher priority plan, Squad block and revoked player account", async () => {
    await permissions();
    assert.equal(await asService(write(1)), "published");
    await sql(`update public.platform_app_state_records set value = jsonb_set(value::jsonb, '{injuryPlans}',
      jsonb_build_array(jsonb_build_object('playerId', 'player-one', 'startDate', ${localDay},
        'endDate', ${localDay}, 'updatedAt', '2026-11-30T16:00:00.000Z', 'participation', 25)))::text
      where state_key = 'football-medical-team-v1';`);
    assert.equal(await readResult(4), null);
    await permissions();
    await sql(`update public.platform_app_state_records
      set value = jsonb_set(value::jsonb, '{players,0,status}', '"suspended"')::text
      where state_key = 'football-player-profiles-v1';`);
    assert.equal(await readResult(4), null);
    await permissions();
    await sql(`update public.performance_player_accounts set revoked_at = now(), revoked_by = '${id(1)}'
      where user_id = '${id(4)}';`);
    assert.equal(await readResult(4), null);
    await sql(`update public.performance_player_accounts set revoked_at = null, revoked_by = null, linked_at = now()
      where user_id = '${id(4)}';`);
    assert.equal(await readResult(4), null);
  });
});
