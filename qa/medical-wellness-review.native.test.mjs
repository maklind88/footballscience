import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrations = [
  "20260825181453_leaderboard_foundation.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261129211251_player_account_requests.sql",
  "20261130032004_player_account_onboarding.sql",
  "20261201045212_player_daily_wellness.sql",
  "20261201201601_player_daily_wellness_pain_areas.sql",
  "20261203153015_player_wellness_body_report.sql",
  "20261203155000_medical_wellness_body_review.sql",
];
const service = { role: "service_role", jwt: {} };
const today = "(statement_timestamp() at time zone 'America/New_York')::date";
const at = ({ user = 3, org = 101, team = 301, player = "wellness-player", action = "" } = {}) =>
  `select public.access_medical_wellness_body_review('${id(user)}', '${id(org)}', '${id(team)}', '${player}', ${today}${action})`;

test("Medical Wellness review uses the existing normalized bridge, writes audit atomically and withholds private data", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const read = async (query) => JSON.parse(await asActor(db, query, service));
  const save = async (query) => JSON.parse(await sql(`set role service_role; ${query};`));
  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz,
      add column raw_app_meta_data jsonb, add column is_sso_user boolean;
  `);
  for (const file of migrations) await sql(readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
  await sql(`
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
      where id = '${id(101)}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}' where id = '${id(301)}';
    insert into public.performance_player_daily_wellness
      (organization_id, team_id, player_id, day, sleep_quality, fatigue, soreness, stress, submitted_at, body_report)
      values ('${id(101)}', '${id(301)}', 'wellness-player', ${today}, 4, 3, 1, 5, now(),
        '{"version":1,"mapVersion":"athlete-v1","mode":"none","sensations":[]}');
  `);

  await t.test("rejects unauthorized reads and missing or incorrectly mapped normalized rows", async () => {
    assert.equal(await statementOutcome(db, at({ user: 1 }), service), "42501");
    assert.equal(await statementOutcome(db, at({ org: 102, team: 302 }), service), "42501");
    assert.equal(await statementOutcome(db, at(), service), "42501");
    await sql(`
      insert into public.platform_tenant_links (organization_id, team_id, module_id, module_table, module_record_id, scope)
        values ('${id(101)}', '${id(301)}', 'player-profiles', 'squad_teams', '${id(301)}', 'team');
    `);
    assert.deepEqual(await read(at()), { state: "unavailable" });
    await sql(`
      update public.squad_players set metadata = '{"legacyId":"wellness-player","projectionSource":"football-player-profiles-v1"}'
        where id = '${id(501)}';
      update public.squad_roster_memberships
        set metadata = '{"legacyId":"wellness-player","projectionSource":"football-player-profiles-v1"}'
        where id = '${id(601)}';
    `);
    assert.deepEqual(await read(at()), { state: "ready", review: null, caseOptions: [], planOptions: [] });
    assert.deepEqual(await read(at({ player: "absent-player" })), { state: "unavailable" });
    assert.equal(await statementOutcome(db, at(), { ...service, jwt: { sub: id(1) } }), "42501");
    for (const role of ["anon", "authenticated"]) {
      const direct = { role, jwt: { sub: id(3) } };
      assert.equal(await statementOutcome(db, at(), direct), "42501");
      assert.equal(await statementOutcome(db, "select internal_note from public.medical_review_tasks", direct), "42501");
      assert.equal(await statementOutcome(db, "select details from public.medical_audit_events", direct), "42501");
    }
  });

  await t.test("serializes concurrent updates, preserves notes and records no note in audit", async () => {
    const acknowledge = at({ action: ", 'acknowledge', 0, 'Private synthetic note'" });
    const [left, right] = await Promise.all([save(acknowledge), save(acknowledge)]);
    assert.equal([left.state, right.state].filter((state) => state === "ready").length, 1);
    assert.equal([left.state, right.state].filter((state) => state === "conflict").length, 1);
    const follow = await save(at({ action: `, 'follow-up', 1, null, ${today} + 2` }));
    assert.equal(follow.review.status, "follow-up");
    assert.equal(follow.review.note, "Private synthetic note");
    assert.equal(follow.review.revision, 2);
    assert.match(follow.review.followUpOn, /^\d{4}-\d\d-\d\d$/);
    assert.deepEqual(await read(at()), follow);
    const audit = JSON.parse(await sql(`select json_agg(jsonb_build_object('actor', actor_id, 'details', details) order by created_at)
      from public.medical_audit_events where action like 'wellness.body-review.%';`));
    assert.equal(audit.length, 2);
    assert.ok(audit.every((event) => event.actor === id(3)));
    assert.deepEqual(audit.map(({ details }) => details.status), ["acknowledged", "follow-up"]);
    assert.doesNotMatch(JSON.stringify(audit), /Private synthetic note/);
  });

  await t.test("rolls the review upsert back if the Medical audit insert fails", async () => {
    await sql(`
      create function public.reject_synthetic_review_audit() returns trigger language plpgsql as $reject$
      begin raise exception 'Synthetic audit failure' using errcode = 'P0001'; end;
      $reject$;
      create trigger reject_synthetic_review_audit before insert on public.medical_audit_events
        for each row execute function public.reject_synthetic_review_audit();
    `);
    const review = at({ action: ", 'review', 2, 'Not persisted'" });
    assert.equal(await statementOutcome(db, review, service), "P0001");
    const after = await read(at());
    assert.equal(after.review.status, "follow-up");
    assert.equal(after.review.revision, 2);
    assert.equal(after.review.note, "Private synthetic note");
    await sql("drop trigger reject_synthetic_review_audit on public.medical_audit_events;");
    const complete = await save(review);
    assert.equal(complete.review.status, "reviewed");
    assert.equal(complete.review.followUpOn, undefined);
    assert.equal(complete.review.revision, 3);
    assert.equal((await sql("select count(*) from public.medical_cases;")).trim(), "0");
    assert.equal((await sql("select count(*) from public.medical_availability_recommendations where recommended_participation = 50;")).trim(), "2");
  });

  await t.test("only an explicit active Medical case on this exact player and team can be linked", async () => {
    await sql(`
      insert into public.squad_players (id, organization_id, display_name, sort_name)
        values ('${id(503)}', '${id(101)}', 'Another fixture player', 'Another fixture player');
      insert into public.medical_cases (id, organization_id, team_id, player_id, status, diagnosis_summary)
        values ('${id(901)}', '${id(101)}', '${id(301)}', '${id(501)}', 'open', 'Private fixture diagnosis'),
          ('${id(902)}', '${id(101)}', '${id(301)}', '${id(503)}', 'open', 'Other player private diagnosis'),
          ('${id(903)}', '${id(102)}', '${id(302)}', '${id(502)}', 'open', 'Other tenant private diagnosis'),
          ('${id(904)}', '${id(101)}', '${id(301)}', '${id(501)}', 'closed', 'Closed case diagnosis'),
          ('${id(909)}', '${id(101)}', '${id(303)}', '${id(501)}', 'open', 'Other team private diagnosis');
    `);
    const load = await read(at());
    assert.deepEqual(load.caseOptions.map(({ id: key }) => key), [id(901)]);
    assert.doesNotMatch(JSON.stringify(load), /diagnosis/);
    const linkCase = (caseId) => at({ action: `, 'review', 3, null, null, true, '${id(caseId)}'` });
    for (const caseId of [902, 903, 904, 909]) assert.deepEqual(await save(linkCase(caseId)), { state: "case-unavailable" });
    const saved = await save(linkCase(901));
    assert.equal(saved.review.revision, 4);
    assert.equal(saved.review.medicalCase.id, id(901));
    assert.equal(saved.review.medicalCase.caseType, "injury");
    assert.doesNotMatch(JSON.stringify(saved), /diagnosis/);
    assert.equal((await sql(`select count(*) from public.medical_audit_events
      where medical_case_id = '${id(901)}' and (details ->> 'caseLinkChanged')::boolean;`)).trim(), "1");
    const removed = await save(at({ action: ", 'review', 4, null, null, true, null" }));
    assert.equal(removed.review.revision, 5);
    assert.equal(removed.review.medicalCase, undefined);
    assert.equal((await sql(`select diagnosis_summary from public.medical_cases where id = '${id(901)}';`)).trim(), "Private fixture diagnosis");
  });

  await t.test("an existing Medical plan cannot cross player, tenant or archive boundaries", async () => {
    await sql(`
      insert into public.medical_availability_plans (
        id, organization_id, team_id, player_id, starts_on, ends_on, status, recommended_participation,
        rtp_phase, internal_note, archived_at
      ) values
        ('${id(905)}', '${id(101)}', '${id(301)}', '${id(501)}', ${today}, ${today} + 2,
          'rehab', 25, 'rehab', 'Private fixture plan', null),
        ('${id(906)}', '${id(101)}', '${id(301)}', '${id(503)}', ${today}, ${today} + 2,
          'rehab', 25, 'rehab', 'Other player plan', null),
        ('${id(907)}', '${id(102)}', '${id(302)}', '${id(502)}', ${today}, ${today} + 2,
          'rehab', 25, 'rehab', 'Other tenant plan', null),
        ('${id(908)}', '${id(101)}', '${id(301)}', '${id(501)}', ${today}, ${today} + 2,
          'rehab', 25, 'rehab', 'Archived plan', now()),
        ('${id(910)}', '${id(101)}', '${id(303)}', '${id(501)}', ${today}, ${today} + 2,
          'rehab', 25, 'rehab', 'Other team plan', null);
    `);
    const load = await read(at());
    assert.deepEqual(load.planOptions.map(({ id: key }) => key), [id(905)]);
    assert.doesNotMatch(JSON.stringify(load), /Private fixture plan/);
    const linkPlan = (planId) => at({ action: `, 'review', 5, null, null, true, '${id(901)}', true, '${id(planId)}'` });
    for (const planId of [906, 907, 908, 910]) assert.deepEqual(await save(linkPlan(planId)), { state: "plan-unavailable" });
    assert.equal((await read(at())).review.medicalCase, undefined);
    const saved = await save(linkPlan(905));
    assert.equal(saved.review.revision, 6);
    assert.equal(saved.review.medicalCase.id, id(901));
    assert.equal(saved.review.medicalPlan.id, id(905));
    assert.doesNotMatch(JSON.stringify(saved), /Private fixture plan/);
    assert.equal((await sql(`select count(*) from public.medical_audit_events
      where (details ->> 'medicalPlanId') = '${id(905)}' and (details ->> 'planLinkChanged')::boolean;`)).trim(), "1");
    assert.equal((await sql(`select recommended_participation from public.medical_availability_plans
      where id = '${id(905)}';`)).trim(), "25");
  });

  await t.test("denies existing review reads after role revocation or an ambiguous player mapping", async () => {
    await sql(`insert into public.squad_players (organization_id, display_name, sort_name, metadata)
      values ('${id(101)}', 'Duplicate fixture', 'Duplicate fixture', '{"legacyId":"wellness-player"}');`);
    assert.deepEqual(await read(at()), { state: "unavailable" });
    await sql(`update public.squad_players set status = 'archived' where display_name = 'Duplicate fixture';
      update public.squad_staff_memberships set status = 'paused' where user_id = '${id(3)}';`);
    assert.equal(await statementOutcome(db, at(), service), "42501");
  });
});
