import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrations = [
  "20260825181453_leaderboard_foundation.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261126235940_game_model_team_catalog.sql",
  "20261201203719_game_model_player_position_focus.sql",
];
const service = { role: "service_role", jwt: {} };
const custom = { id: "custom-cb", revision: 1, title: "Defend forward", when: "As the press arrives" };
const seed = { id: "bundled-cb", revision: 0, title: "Cover the inside", when: "When our line shifts" };
const staffRead = (actor = 1, organization = 101, team = 301) =>
  `select public.read_staff_game_model_position_focuses('${id(actor)}', '${id(organization)}', '${id(team)}')`;
const playerRead = (actor = 4, player = "player-one", position = "CB") =>
  `select public.read_player_game_model_position_focus('${id(actor)}', '${player}', '${position}')`;
const save = (revision, items, { actor = 1, organization = 101, team = 301, position = "CB" } = {}) =>
  `select public.save_game_model_position_focus('${id(actor)}', '${id(organization)}', '${id(team)}',
    '${position}', ${revision}, $items$${JSON.stringify(items)}$items$::jsonb)`;

test("Game Model position publication scopes reviewed snapshots and handles stale edits", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const read = async (query, jwt = {}) => JSON.parse(await asActor(db, query, { ...service, jwt }) || "null");
  const write = async (query) => JSON.parse(await sql(`set role service_role; ${query};`));
  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz,
      add column raw_app_meta_data jsonb, add column is_sso_user boolean;
  `);
  for (const migration of migrations) {
    await sql(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  await sql(`
    grant select on public.platform_organizations, public.platform_teams, public.platform_memberships to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
      where id in ('${id(101)}', '${id(102)}');
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
      where id in ('${id(301)}','${id(302)}');
    update public.platform_memberships set role = 'coach' where user_id in ('${id(1)}','${id(2)}');
    update public.platform_memberships set role = 'analyst' where user_id = '${id(3)}';
    insert into auth.users (id, email_confirmed_at, raw_app_meta_data)
    values ('${id(4)}', now(), '{"role":"guest"}'), ('${id(5)}', now(), '{"role":"guest"}'),
      ('${id(6)}', now(), '{"role":"guest"}');
    insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by, demo_until)
    values ('${id(101)}','${id(301)}','player-one','${id(4)}','${id(1)}',null),
      ('${id(102)}','${id(302)}','player-two','${id(5)}','${id(2)}',null),
      ('${id(101)}','${id(301)}','performance-qa-${id(6)}','${id(6)}','${id(1)}',now() + interval '1 day');
    insert into public.game_model_items (organization_id, team_id, id, kind, sub_phase_id, title, when_text, detail, position_ids)
    values ('${id(101)}','${id(301)}','${custom.id}','individual-action','build-up',
      '${custom.title}','${custom.when}','internal detail',array['CB']);
  `);

  await t.test("rejects direct access and invalid membership or selection", async () => {
    for (const role of ["anon", "authenticated"]) {
      const caller = { role, jwt: { sub: id(4) } };
      for (const query of [staffRead(), playerRead(), save(0, [custom]), "select * from public.game_model_position_focuses"]) {
        assert.equal(await statementOutcome(db, query, caller), "42501");
      }
    }
    assert.equal(await statementOutcome(db, staffRead(2), service), "42501");
    assert.equal(await statementOutcome(db, save(0, [seed], { actor: 3 }), service), "42501");
    assert.equal(await statementOutcome(db, save(0, [seed, seed]), service), "22023");
    assert.equal(await statementOutcome(db, save(0, [seed, custom, seed]), service), "22023");
    assert.equal(await statementOutcome(db, save(0, [seed], { position: "GK" }), service), "22023");
    assert.deepEqual(await write(save(0, [{ ...custom, title: "unreviewed" }])), { state: "source-conflict" });
    assert.deepEqual(await write(save(0, [custom], { position: "LB" })), { state: "source-conflict" });
    assert.deepEqual(await read(playerRead()), []);
  });

  await t.test("keeps ordered snapshots bound to the same organization, team and player", async () => {
    const firstPublication = { positionId: "CB", revision: 1, items: [seed, custom] };
    assert.deepEqual(await write(save(0, [seed, custom])), { state: "saved", positionFocus: firstPublication });
    assert.deepEqual(await read(staffRead()), [firstPublication]);
    assert.deepEqual(await read(playerRead()), firstPublication.items);
    assert.deepEqual(await read(playerRead(5, "player-two")), []);
    assert.deepEqual(await read(playerRead(4, "player-one", "LB")), []);
    assert.equal(await read(playerRead(4, "player-two")), null);
    assert.equal(await read(playerRead(6, `performance-qa-${id(6)}`)), null);
    assert.equal(await read(playerRead(), { sub: id(5) }), null);
    assert.deepEqual(await write(save(0, [])), { state: "conflict" });
  });

  await t.test("withholds edited and archived overrides until explicitly republished", async () => {
    await sql(`update public.game_model_items set revision = 2, title = 'Edited but not published'
      where team_id = '${id(301)}' and id = '${custom.id}'`);
    assert.deepEqual(await read(playerRead()), [seed]);
    assert.deepEqual(await write(save(1, [custom, seed])), { state: "source-conflict" });
    const newer = { ...custom, revision: 2, title: "Edited but not published" };
    assert.equal((await write(save(1, [newer, seed]))).positionFocus.revision, 2);
    assert.deepEqual(await read(playerRead()), [newer, seed]);
    await sql(`update public.game_model_items set revision = 3, archived = true
      where team_id = '${id(301)}' and id = '${custom.id}'`);
    assert.deepEqual(await read(playerRead()), [seed]);
    assert.equal((await write(save(2, []))).positionFocus.revision, 3);
    assert.deepEqual(await read(playerRead()), []);
    assert.deepEqual(await write(save(2, [seed])), { state: "conflict" });

    await sql(`update public.performance_player_accounts set revoked_at = now() where user_id = '${id(4)}'`);
    assert.equal(await read(playerRead()), null);
  });
});
