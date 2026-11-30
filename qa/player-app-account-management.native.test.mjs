import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrations = [
  "20260825181453_leaderboard_foundation.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261129211251_player_account_requests.sql",
  "20261130032004_player_account_onboarding.sql",
  "20261130173739_player_portal_invitations.sql",
  "20261130181742_player_app_account_management.sql",
];
const actor = { role: "service_role", jwt: {} };
const linkedAt = "2026-11-30T10:30:00.123456+00:00";
const manage = (argumentsSql) => `select public.manage_player_app_accounts(${argumentsSql})`;
const action = (name, playerId, user, at = linkedAt) =>
  manage(`'${id(1)}', '${name}', '${playerId}', '${id(user)}', '${at}'`);

test("Player App account administration is service-only and scoped to an exact active link", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz,
      add column raw_app_meta_data jsonb, add column is_sso_user boolean;
  `);
  for (const migration of migrations) {
    await sql(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  await sql(`
    -- Emulate the hosted service role's existing read access for the portal query.
    grant select on public.platform_organizations to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
    where id = '${id(101)}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
    where id = '${id(301)}';
    insert into public.platform_memberships (organization_id, user_id, role, scope)
    values ('${id(101)}', '${id(1)}', 'admin', 'organization'),
           ('${id(102)}', '${id(2)}', 'admin', 'organization');

    insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, is_sso_user)
    select actor_id, login, now(), metadata, sso from (values
      ('${id(4)}'::uuid, 'former@example.test', '{"role":"guest"}'::jsonb, false),
      ('${id(5)}', 'approved@example.test', '{"role":"player-portal","player_request_id":"${id(15)}"}', false),
      ('${id(6)}', 'staff@example.test', '{"role":"guest"}', false),
      ('${id(7)}', 'sso@example.test', '{"role":"guest"}', true),
      ('${id(8)}', 'outside@example.test', '{"role":"guest"}', false),
      ('${id(9)}', 'demo@example.test', '{"role":"guest"}', false),
      ('${id(10)}', 'pending@example.test', '{"role":"player-portal","player_request_id":"${id(16)}"}', false)
    ) identities(actor_id, login, metadata, sso);
    insert into public.platform_memberships (organization_id, team_id, user_id, role, scope)
    values ('${id(102)}', '${id(302)}', '${id(6)}', 'coach', 'team');
    insert into public.player_account_requests
      (id, organization_id, club_id, team_id, first_name, last_name, email,
       reviewed_at, reviewed_by, approved_player_id, approved_user_id)
    values ('${id(15)}', '${id(101)}', '${id(201)}', '${id(301)}', 'Approved', 'Player',
      'approved@example.test', now(), '${id(1)}', 'approved', '${id(5)}');
    insert into public.performance_player_accounts
      (organization_id, team_id, player_id, user_id, linked_by, linked_at, demo_until)
    values
      ('${id(101)}', '${id(301)}', 'former', '${id(4)}', '${id(1)}', '${linkedAt}', null),
      ('${id(101)}', '${id(301)}', 'approved', '${id(5)}', '${id(1)}', '${linkedAt}', null),
      ('${id(101)}', '${id(301)}', 'staff', '${id(6)}', '${id(1)}', '${linkedAt}', null),
      ('${id(101)}', '${id(301)}', 'sso', '${id(7)}', '${id(1)}', '${linkedAt}', null),
      ('${id(102)}', '${id(302)}', 'outside', '${id(8)}', '${id(2)}', '${linkedAt}', null),
      ('${id(101)}', '${id(301)}', 'performance-qa-${id(9)}', '${id(9)}', '${id(1)}', '${linkedAt}', now() + '1 day'::interval),
      ('${id(101)}', '${id(301)}', 'pending', '${id(10)}', '${id(1)}', '${linkedAt}', null);
    insert into public.performance_rpe_checkins
      (organization_id, team_id, activity_id, activity_date, player_id, issued_by, rating, answered_at, answered_by)
    values ('${id(101)}', '${id(301)}', 'former-session', '2026-11-30', 'former', '${id(1)}', 5, now(), '${id(4)}');
  `);

  await t.test("only the scoped service can list the current team's real bindings", async () => {
    assert.equal(await statementOutcome(db, manage(`'${id(1)}'`), { role: "anon", jwt: {} }), "42501");
    assert.equal(await statementOutcome(db, manage(`'${id(1)}'`)), "42501");
    assert.equal(await asActor(db, manage(`'${id(2)}'`), actor), "");
    assert.equal(await asActor(db, manage(`'${id(3)}'`), actor), "");
    assert.equal(await asActor(db, manage(`'${id(1)}'`), { ...actor, jwt: { sub: id(2) } }), "");
    const accounts = JSON.parse(await asActor(db, manage(`'${id(1)}'`), actor));
    assert.deepEqual(accounts.map(({ playerId, canSetPassword }) => [playerId, canSetPassword]),
      [["approved", true], ["former", true], ["pending", false], ["sso", false], ["staff", false]]);
    assert.deepEqual(accounts[1], {
      playerId: "former", userId: id(4), email: "former@example.test", linkedAt, canSetPassword: true,
    });
  });

  await t.test("password targeting excludes staff, SSO, unapproved and mismatched logins", async () => {
    for (const [name, user] of [["staff", 6], ["sso", 7], ["outside", 8], ["pending", 10], ["former", 5]]) {
      const result = JSON.parse(await asActor(db, action("password-target", name, user), actor));
      assert.deepEqual(result, { status: "stale" });
    }
    const result = JSON.parse(await asActor(db, action("password-target", "approved", 5), actor));
    assert.deepEqual(result, { status: "ready", userId: id(5) });
    const invalid = JSON.parse(await asActor(db, manage(`'${id(1)}', 'revoke'`), actor));
    assert.deepEqual(invalid, { status: "invalid" });
  });

  await t.test("revoke denies stale bindings and blocks portal reads while retaining all existing history", async () => {
    for (const query of [
      action("revoke", "outside", 8), action("revoke", "former", 5),
      action("revoke", "former", 4, "2026-11-30T10:30:00.123+00:00"),
    ]) {
      assert.deepEqual(JSON.parse(await asActor(db, query, actor)), { status: "stale" });
    }
    const portal = `select public.read_performance_player_portal('${id(4)}', '2026-11-30')`;
    assert.equal(JSON.parse(await asActor(db, portal, actor)).playerId, "former");
    const result = await sql(`set role service_role; ${action("revoke", "former", 4)};`);
    assert.deepEqual(JSON.parse(result), { status: "revoked" });
    assert.equal(await asActor(db, portal, actor), "");
    const snapshot = JSON.parse(await sql(`
      select jsonb_build_object(
        'retained', (select count(*) from public.performance_player_accounts where player_id = 'former'),
        'revokedBy', (select revoked_by from public.performance_player_accounts where player_id = 'former'),
        'rating', (select rating from public.performance_rpe_checkins where player_id = 'former'),
        'login', (select email from auth.users where id = '${id(4)}')
      );`));
    assert.deepEqual(snapshot, { retained: 1, revokedBy: id(1), rating: 5, login: "former@example.test" });
    assert.deepEqual(JSON.parse(await asActor(db, action("revoke", "former", 4), actor)), { status: "stale" });

    const relink = `select public.manage_performance_player_account(
      '${id(1)}', '${id(101)}', '${id(301)}', 'former', 'former@example.test')`;
    assert.equal(await sql(`set role service_role; ${relink};`), "linked\n");
    assert.deepEqual(JSON.parse(await asActor(db, action("revoke", "former", 4), actor)), { status: "stale" });
    assert.equal(JSON.parse(await asActor(db, portal, actor)).playerId, "former");
  });
});
