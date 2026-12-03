import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const service = { role: "service_role", jwt: {} };
const access = (actor = 3, organization = 101, team = 301, extra = "") =>
  `select public.access_medical_wellness_policy('${id(actor)}','${id(organization)}','${id(team)}'${extra})`;
const rules = '{"alerts":{"new":true,"increasingBy":2},"context":{"left-knee":["deceleration","jumping-landing"]}}';
const sqlContext = (user = 117) => `select public.read_player_wellness_policy_context('${id(user)}','test-athlete')`;

test("Medical policy writes are scoped, idempotent, audited and project only prompts to a linked player", async () => {
  const db = await syntheticPostgres();
  try {
    await db.pg.sql(db.source, `
      alter table auth.users add column email_confirmed_at timestamptz, add column deleted_at timestamptz,
        add column banned_until timestamptz, add column raw_app_meta_data jsonb, add column email text, add column is_sso_user boolean;
    `);
    for (const migration of ["20260825181453_leaderboard_foundation.sql", "20261126224301_performance_player_checkins.sql",
      "20261129211251_player_account_requests.sql", "20261130032004_player_account_onboarding.sql",
      "20261201045212_player_daily_wellness.sql", "20261201201601_player_daily_wellness_pain_areas.sql",
      "20261203153015_player_wellness_body_report.sql", "20261203154820_medical_wellness_policy.sql",
      "20261203155000_medical_wellness_body_review.sql", "20261203160040_medical_wellness_alert_inbox.sql"]) {
      await db.pg.sql(db.source, readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
    }
    await db.pg.sql(db.source, `
      update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
        where id = '${id(101)}';
      update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
        where id in ('${id(301)}', '${id(303)}');
      insert into public.platform_tenant_links
        (organization_id,club_id,team_id,module_id,module_table,module_record_id,scope,status)
        values ('${id(101)}','${id(201)}','${id(301)}','player-profiles','squad_teams','${id(301)}','team','active');
      insert into auth.users (id, email_confirmed_at, raw_app_meta_data)
        values ('${id(117)}', now(), '{"role":"guest"}');
      insert into public.performance_player_accounts (organization_id,team_id,player_id,user_id,linked_by)
        values ('${id(101)}','${id(301)}','test-athlete','${id(117)}','${id(3)}');
    `);
    assert.equal(await statementOutcome(db, access(), { role: "authenticated" }), "42501");
    assert.equal(await statementOutcome(db, access(1), service), "42501");
    assert.equal(await statementOutcome(db, access(3, 101, 303), service), "42501");
    assert.deepEqual(JSON.parse(await asActor(db, access(), service)), { revision: 0, alerts: {}, context: {} });

    const write = access(3, 101, 301, `,0,'${rules}'::jsonb`);
    const output = await db.pg.sql(db.source, `set role service_role; ${write};`);
    assert.match(output, /"revision": 1/);
    assert.equal(JSON.parse(await asActor(db, write, service)).revision, 1);
    assert.equal(JSON.parse(await asActor(db, access(3,101,301, `,0,'{"alerts":{},"context":{}}'::jsonb`), service)).state, "conflict");
    assert.equal((await db.pg.sql(db.source, "select count(*) from public.medical_audit_events where action = 'wellness-policy-updated'")).trim(), "1");
    assert.deepEqual(JSON.parse(await asActor(db, sqlContext(), service)), { "left-knee": ["deceleration", "jumping-landing"] });
    assert.equal(await asActor(db, sqlContext(1), service), "");
    assert.equal(await statementOutcome(db, sqlContext(), { role: "authenticated" }), "42501");
    await db.pg.sql(db.source, `update public.performance_player_accounts
      set revoked_at = now() where user_id = '${id(117)}'`);
    assert.equal(await asActor(db, sqlContext(), service), "");

    await db.pg.sql(db.source, `
      update public.squad_players set metadata = '{"legacyId":"test-athlete","projectionSource":"football-player-profiles-v1"}'
        where id = '${id(501)}';
      update public.squad_roster_memberships
        set metadata = '{"legacyId":"test-athlete","projectionSource":"football-player-profiles-v1"}'
        where id = '${id(601)}';
      insert into public.performance_player_daily_wellness
        (organization_id,team_id,player_id,day,sleep_quality,fatigue,soreness,stress,submitted_at,body_report)
        values ('${id(101)}','${id(301)}','test-athlete',(now() at time zone 'America/New_York')::date,4,4,4,4,now(),
        '{"version":1,"mapVersion":"athlete-v1","mode":"reported","sensations":[{
          "id":"013e53e1-28cf-4208-a8db-3a5131597773","region":"left-knee","view":"front","type":"soreness","intensity":3,
          "note":"Synthetic private note","point":{"view":"front","x":0.5,"y":0.5}}]}');
    `);
    const inbox = (actor) => `select public.read_medical_wellness_alert_groups('${id(actor)}','${id(101)}','${id(301)}',0)`;
    assert.equal(await statementOutcome(db, inbox(1), service), "42501");
    assert.equal(await statementOutcome(db, inbox(3), { role: "authenticated" }), "42501");
    const result = JSON.parse(await asActor(db, inbox(3), service));
    assert.equal(result.groups.length, 1);
    assert.equal(result.groups[0].playerId, "test-athlete");
    assert.equal(result.groups[0].reports[0].bodyReport.sensations[0].intensity, 3);
    assert.doesNotMatch(JSON.stringify(result), /Synthetic private note|"point"/);
  } finally {
    await db.close();
  }
});
