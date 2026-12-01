import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrations = [
  "20260825181453_leaderboard_foundation.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261129211251_player_account_requests.sql",
  "20261130032004_player_account_onboarding.sql",
  "20261201144444_player_idp_feedback.sql",
];
const service = { role: "service_role", jwt: {} };
const feedbackRead = (user, player = "player-one") =>
  `select public.read_player_idp_feedback('${id(user)}', '${player}')`;
const feedbackSave = (user, player = "player-one", entry = id(700), message = "'Video helped my scanning.'") =>
  `select public.submit_player_idp_feedback('${id(user)}', '${player}', '${entry}', ${message})`;
const staffRead = (actor = 1, organization = 101, team = 301, player = "player-one") =>
  `select public.read_staff_player_idp_feedback('${id(actor)}', '${id(organization)}', '${id(team)}', '${player}')`;

function staffUnread({ actor = 1, organization = 101, team = 301, player = "player-one", seenIds = null } = {}) {
  const seen = seenIds === null ? "null" : `array[${seenIds.map((feedbackId) => `'${feedbackId}'`).join(", ")}]::uuid[]`;
  return `select public.staff_player_idp_feedback_has_unread(
    '${id(actor)}', '${id(organization)}', '${id(team)}', '${player}', ${seen})::text`;
}

test("IDP feedback keeps a scoped, idempotent player and staff history", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const serviceRead = async (query, jwt = {}) => JSON.parse(await asActor(db, query, { ...service, jwt }) || "null");
  const save = async (query) => JSON.parse(await sql(`set role service_role; ${query};`));

  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz,
      add column raw_app_meta_data jsonb, add column is_sso_user boolean;
  `);
  const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
  const receiptMigrations = readdirSync(migrationDirectory).filter((name) => name.endsWith("_staff_idp_feedback_read_receipts.sql"));
  assert.equal(receiptMigrations.length, 1, "expected one IDP feedback read receipt migration");
  for (const migration of [...migrations, receiptMigrations[0]]) {
    await sql(readFileSync(new URL(migration, migrationDirectory), "utf8"));
  }
  await sql(`
    grant select on public.platform_organizations, public.platform_teams, public.platform_memberships to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
    where id in ('${id(101)}', '${id(102)}');
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
    where id in ('${id(301)}', '${id(302)}');
    insert into auth.users (id, email_confirmed_at, raw_app_meta_data)
    select user_id, case when confirmed then now() end, '{"role":"guest"}'::jsonb
    from (values ('${id(4)}'::uuid, true), ('${id(5)}', true), ('${id(6)}', true),
      ('${id(7)}', true), ('${id(8)}', true), ('${id(9)}', false), ('${id(10)}', true)) identities(user_id, confirmed);
    insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by, demo_until)
    values ('${id(101)}', '${id(301)}', 'player-one', '${id(4)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'player-two', '${id(5)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'performance-qa-${id(6)}', '${id(6)}', '${id(1)}', now() + interval '1 day'),
      ('${id(101)}', '${id(303)}', 'other-team', '${id(8)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'unverified', '${id(9)}', '${id(1)}', null),
      ('${id(102)}', '${id(302)}', 'player-one', '${id(10)}', '${id(2)}', null);
  `);

  await t.test("only the authorized service can access an eligible player or staff scope", async () => {
    const table = "app_private.player_idp_feedback";
    for (const role of ["anon", "authenticated"]) {
      const options = { role, jwt: { sub: id(4) } };
      for (const query of [feedbackRead(4), feedbackSave(4), staffRead(), `select * from ${table}`]) {
        assert.equal(await statementOutcome(db, query, options), "42501");
      }
    }
    for (const query of [`update ${table} set message = 'Edit'`, `delete from ${table}`,
      `insert into ${table} (message) values ('Direct write')`]) {
      assert.equal(await statementOutcome(db, query, service), "42501");
    }
    assert.equal((await sql(`select relrowsecurity from pg_class where oid = '${table}'::regclass;`)).trim(), "t");
    for (const [user, player] of [[4, "player-two"], [6, `performance-qa-${id(6)}`],
      [8, "other-team"], [9, "unverified"], [1, "player-one"]]) {
      assert.equal(await serviceRead(feedbackRead(user, player)), null);
      assert.deepEqual(await save(feedbackSave(user, player)), { state: "unavailable" });
    }
    assert.equal(await serviceRead(feedbackRead(4), { sub: id(5) }), null);
    assert.deepEqual(await serviceRead(feedbackSave(4), { sub: id(5) }), { state: "unavailable" });
    for (const query of [staffRead(2, 101, 301), staffRead(3, 101, 301),
      staffRead(1, 102, 302), staffRead(1, 101, 303), staffRead(1, 102, 301)]) {
      assert.equal(await statementOutcome(db, query, service), "42501");
    }
    assert.equal(await statementOutcome(db, staffRead(), { ...service, jwt: { sub: id(2) } }), "42501");
    assert.deepEqual(await serviceRead(feedbackRead(4)), []);
    assert.deepEqual(await serviceRead(staffRead()), []);
  });

  await t.test("concurrent retries return the exact receipt and cross-tenant or changed payloads stay separate", async () => {
    for (const message of ["null", "''", "E' \\t\\n'", "repeat('a', 1201)"]) {
      assert.deepEqual(await save(feedbackSave(4, "player-one", id(700), message)), { state: "invalid" });
    }
    const reply = feedbackSave(4);
    const [first, retry] = await Promise.all([save(reply), save(reply)]);
    assert.equal(first.state, "saved");
    assert.deepEqual(retry, first);
    assert.deepEqual(first.entry, { id: id(700), message: "Video helped my scanning.", createdAt: first.entry.createdAt });
    assert.equal(Number.isFinite(Date.parse(first.entry.createdAt)), true);
    assert.deepEqual(await save(feedbackSave(4, "player-one", id(700), "'Changed'")), { state: "conflict" });
    assert.deepEqual(await serviceRead(feedbackRead(4)), [first.entry]);
    assert.deepEqual(await serviceRead(staffRead()), [first.entry]);
    assert.deepEqual(await serviceRead(staffRead(1, 101, 301, "player-two")), []);
    const foreign = await save(feedbackSave(10, "player-one", id(700), "'Foreign history'"));
    assert.equal(foreign.state, "saved");
    assert.deepEqual(await serviceRead(staffRead(2, 102, 302)), [foreign.entry]);
    assert.deepEqual(await serviceRead(staffRead()), [first.entry]);
    assert.deepEqual(await serviceRead(feedbackRead(10)), [foreign.entry]);
    const exactLimit = await save(feedbackSave(5, "player-two", id(701), "repeat('a', 1200)"));
    assert.equal(exactLimit.entry.message.length, 1200);
  });

  await t.test("history returns the newest 50 messages with only projected fields", async () => {
    await sql(`insert into app_private.player_idp_feedback
      (organization_id, team_id, player_id, feedback_id, author_user_id, message, created_at)
      select '${id(101)}', '${id(301)}', 'player-two',
        ('00000000-0000-4000-8000-' || lpad((1000 + n)::text,12,'0'))::uuid,
        '${id(5)}', 'Entry ' || n, statement_timestamp() + n * interval '1 day'
      from generate_series(1, 52) n;`);
    const list = await serviceRead(feedbackRead(5, "player-two"));
    assert.equal(list.length, 50);
    assert.equal(list[0].id, id(1052));
    assert.equal(list[49].id, id(1003));
    assert.deepEqual(Object.keys(list[0]).sort(), ["createdAt", "id", "message"]);
    assert.deepEqual(await serviceRead(staffRead(1, 101, 301, "player-two")), list);
  });

  await t.test("revocation serializes with writes and relinking never exposes a prior author's feedback", async () => {
    const { promise: locked, resolve: announceLock, reject: rejectLock } = Promise.withResolvers();
    const revoke = db.pg.start("psql", ["-X", "-qAt", "-w", "-v", "ON_ERROR_STOP=1"], {
      env: db.source, timeout: 10_000, onChunk: () => announceLock(),
    });
    revoke.done.catch(rejectLock);
    revoke.child.stdin.write(`begin;
      update public.performance_player_accounts set revoked_at = now() where user_id = '${id(4)}';
      select 'locked';\n`);
    const late = feedbackSave(4, "player-one", id(702));
    try {
      await locked;
      assert.equal(await statementOutcome(db, late, { ...service, before: "set local lock_timeout = '150ms';" }), "55P03");
      revoke.child.stdin.end("commit;\n");
      await revoke.done;
    } finally {
      if (!revoke.child.stdin.writableEnded) revoke.child.stdin.end("rollback;\n");
      await revoke.done.catch(() => {});
    }
    assert.deepEqual(await save(late), { state: "unavailable" });
    assert.equal(await serviceRead(feedbackRead(4)), null);
    const previous = await serviceRead(staffRead());
    assert.equal(previous.length, 1);
    await sql(`insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by)
      values ('${id(101)}', '${id(301)}', 'player-one', '${id(7)}', '${id(1)}');`);
    assert.deepEqual(await serviceRead(feedbackRead(7)), []);
    assert.deepEqual(await save(feedbackSave(7)), { state: "conflict" });
    const next = await save(feedbackSave(7, "player-one", id(703), "'New feedback'"));
    assert.equal(next.state, "saved");
    assert.deepEqual(await serviceRead(feedbackRead(7)), [next.entry]);
    assert.deepEqual(await serviceRead(staffRead()), [next.entry, ...previous]);
  });

  await t.test("unread receipts acknowledge only displayed feedback for the requesting coach", async () => {
    await sql(`insert into auth.users (id) values ('${id(11)}');
      insert into public.platform_user_profiles
        (user_id, primary_organization_id, primary_team_id, display_name)
      values ('${id(11)}', '${id(101)}', '${id(301)}', 'Second coach');
      insert into public.platform_memberships (organization_id, team_id, user_id, role, scope)
      values ('${id(101)}', '${id(301)}', '${id(11)}', 'coach', 'team');`);

    const displayedIds = (await serviceRead(staffRead())).map(({ id: feedbackId }) => feedbackId);
    assert.deepEqual(displayedIds, [id(703), id(700)]);
    assert.equal(await serviceRead(staffUnread()), true);
    assert.equal(await serviceRead(staffUnread({ actor: 11 })), true);

    const foreignId = id(704);
    const lateId = id(705);
    assert.equal((await save(feedbackSave(10, "player-one", foreignId, "'Foreign tenant feedback'"))).state, "saved");
    assert.equal(await save(staffUnread({ seenIds: [foreignId, id(701), lateId] })), true);
    assert.equal((await save(feedbackSave(7, "player-one", lateId, "'Submitted after the dialog loaded'"))).state, "saved");
    const delayedId = id(706);
    await sql(`insert into app_private.player_idp_feedback
      (organization_id, team_id, player_id, feedback_id, author_user_id, message, created_at)
      select organization_id, team_id, player_id, '${delayedId}', author_user_id,
        'Earlier timestamp, later commit', created_at - interval '1 second'
      from app_private.player_idp_feedback
      where player_id = 'player-one' and feedback_id = '${id(703)}';`);
    const markDisplayed = staffUnread({ seenIds: displayedIds });
    assert.equal(await save(markDisplayed), true);
    assert.equal(await save(markDisplayed), true);
    assert.equal(await serviceRead(staffUnread()), true);

    assert.equal(await save(staffUnread({ seenIds: [lateId] })), true);
    const markDelayed = staffUnread({ seenIds: [delayedId] });
    assert.deepEqual(await Promise.all([save(markDelayed), save(markDelayed)]), [false, false]);
    assert.equal(await serviceRead(staffUnread()), false);
    assert.equal(await serviceRead(staffUnread({ actor: 11 })), true);
    assert.equal(await serviceRead(staffUnread({ actor: 2, organization: 102, team: 302 })), true);
    assert.equal(await serviceRead(staffUnread({ player: "player-two" })), true);
  });

  await t.test("unread status only covers the newest 50 feedback entries in staff history", async () => {
    const player = "player-two";
    const displayed = await serviceRead(staffRead(1, 101, 301, player));
    assert.equal(displayed.length, 50);
    assert.equal(displayed.at(-1).id, id(1003));
    assert.equal(await serviceRead(staffUnread({ player })), true);
    assert.equal(await save(staffUnread({ player, seenIds: displayed.map(({ id: feedbackId }) => feedbackId) })), false);
    assert.equal(await serviceRead(staffUnread({ player })), false);
  });

  await t.test("feedback status and acknowledgements retain staff and tenant permission boundaries", async () => {
    for (const operation of [staffUnread(), staffUnread({ seenIds: [id(700)] })]) {
      for (const role of ["anon", "authenticated"]) {
        assert.equal(await statementOutcome(db, operation, { role, jwt: { sub: id(1) } }), "42501");
      }
      assert.equal(await statementOutcome(db, operation, { ...service, jwt: { sub: id(2) } }), "42501");
    }
    for (const actor of [2, 3, 4]) {
      assert.equal(await statementOutcome(db, staffUnread({ actor }), service), "42501");
      assert.equal(await statementOutcome(db, staffUnread({ actor, seenIds: [id(700)] }), service), "42501");
    }
    assert.equal(await statementOutcome(db, staffUnread({ organization: 102, team: 302 }), service), "42501");
  });
});
