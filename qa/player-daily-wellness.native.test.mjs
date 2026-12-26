import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";
import painAreaTaxonomy from "../api/_lib/wellness-pain-areas.cjs";
import bodyReportTaxonomy from "../api/_lib/wellness-body-report.cjs";

const migrations = [
  "20260825181453_leaderboard_foundation.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261129211251_player_account_requests.sql",
  "20261130032004_player_account_onboarding.sql",
  "20261201045212_player_daily_wellness.sql",
  "20261201141841_player_scheduled_rpe.sql",
  "20261201201601_player_daily_wellness_pain_areas.sql",
];
const service = { role: "service_role", jwt: {} };
const access = (user, player, fields = "") =>
  `select public.access_player_daily_wellness('${id(user)}', '${player}'${fields})`;
const painAccess = (user, player, fields = "") =>
  `select public.access_player_daily_wellness_with_pain('${id(user)}', '${player}'${fields})`;
const bodyReportAccess = (user, player, fields = "") =>
  `select public.access_player_daily_wellness_with_body_report('${id(user)}', '${player}'${fields})`;
const medicalBodyRead = (actor, org, team, player) =>
  `select public.read_performance_medical_wellness_body_reports('${id(actor)}', '${id(org)}', '${id(team)}', '${player}')`;
const medicalHeatmap = (actor, org, team) =>
  `select public.read_performance_medical_wellness_body_heatmap('${id(actor)}', '${id(org)}', '${id(team)}')`;
const medicalActivities = (actor, org, team, player, days) =>
  `select public.read_performance_medical_wellness_activity_context(
    '${id(actor)}', '${id(org)}', '${id(team)}', '${player}', ${days})`;
const responseFields = (day, answers = [1, 2, 4, 5]) =>
  `, ${day}, ${answers.map((answer) => `${answer}::smallint`).join(", ")}`;
const staffRead = (actor, org, team, week) =>
  `select public.read_performance_player_checkins('${id(actor)}', '${id(org)}', '${id(team)}',
    '${week}', array['player-one', 'player-two'], array['session-a'])`;
const staffReadPain = (actor, org, team, week, player) =>
  `select public.read_performance_player_checkin_pain_areas('${id(actor)}', '${id(org)}', '${id(team)}',
    '${week}', '${player}')`;
const localDay = "(statement_timestamp() at time zone 'America/New_York')::date";

test("Daily player Wellness is write-once, scoped and visible to Performance staff", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const readService = async (query, jwt = {}) => JSON.parse(await asActor(db, query, { ...service, jwt }));
  const save = async (query) => JSON.parse(await sql(`set role service_role; ${query};`));
  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz,
      add column raw_app_meta_data jsonb, add column is_sso_user boolean;
  `);
  const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
  const bodyReportMigrations = readdirSync(migrationDirectory).filter((name) =>
    /_(player_wellness_body_report|medical_wellness_activity_context|player_wellness_body_model)\.sql$/.test(name)).sort();
  assert.equal(bodyReportMigrations.length, 3);
  for (const migration of [...migrations, ...bodyReportMigrations]) {
    await sql(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  await sql(`
    grant select on public.platform_organizations, public.platform_teams, public.platform_memberships to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
    where id = '${id(101)}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
    where id in ('${id(301)}', '${id(302)}');
    update public.platform_teams set status = 'paused' where id = '${id(303)}';
    update public.platform_memberships set role = 'performance' where user_id in ('${id(1)}', '${id(2)}');

    insert into auth.users (id, email_confirmed_at, raw_app_meta_data, banned_until)
    select user_id, case when confirmed then now() end, '{"role":"guest"}'::jsonb,
      case when banned then now() + interval '1 day' end
    from (values ('${id(4)}'::uuid, true, false), ('${id(5)}', true, false),
      ('${id(6)}', true, true), ('${id(7)}', true, false), ('${id(8)}', true, false),
      ('${id(9)}', false, false), ('${id(10)}', true, false), ('${id(11)}', true, false)) identities(user_id, confirmed, banned);

    insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by, demo_until)
    values ('${id(101)}', '${id(301)}', 'player-one', '${id(4)}', '${id(1)}', null),
      ('${id(102)}', '${id(302)}', 'player-one', '${id(5)}', '${id(2)}', null),
      ('${id(101)}', '${id(301)}', 'banned', '${id(6)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'performance-qa-${id(7)}', '${id(7)}', '${id(1)}', now() + interval '1 day'),
      ('${id(101)}', '${id(303)}', 'inactive', '${id(8)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'unverified', '${id(9)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'player-three', '${id(10)}', '${id(1)}', null),
      ('${id(101)}', '${id(301)}', 'player-four', '${id(11)}', '${id(1)}', null);
  `);
  const today = (await sql(`select ${localDay};`)).trim();
  const yesterday = (await sql(`select ${localDay} - 1;`)).trim();
  const tomorrow = (await sql(`select ${localDay} + 1;`)).trim();
  const nearbyDay = (await sql(`select case when extract(isodow from ${localDay}) = 7
    then ${localDay} - 2 else ${localDay} + 1 end;`)).trim();
  const week = (await sql(`select date_trunc('week', ${localDay})::date;`)).trim();
  await sql(`
    insert into public.performance_wellness_imports
      (organization_id, team_id, dataset_sha256, source_sha256, published_at, is_current)
    values ('${id(101)}', '${id(301)}', repeat('a', 64), repeat('a', 64), now(), true),
      ('${id(101)}', '${id(301)}', repeat('b', 64), repeat('b', 64), now(), false);

    insert into public.performance_wellness_days
      (organization_id, team_id, dataset_sha256, day, player_id, score, sleep_duration, source_record_id)
    values ('${id(101)}', '${id(301)}', repeat('a', 64), '${today}', 'player-one', 86, '7-8', 'same-day'),
      ('${id(101)}', '${id(301)}', repeat('a', 64), '${nearbyDay}', 'player-one', 73, null, 'another-day'),
      ('${id(101)}', '${id(301)}', repeat('a', 64), '${today}', 'player-two', 82, null, 'another-player'),
      ('${id(101)}', '${id(301)}', repeat('b', 64), '${nearbyDay}', 'player-two', 20, null, 'stale-import');

    insert into public.performance_player_daily_wellness
      (organization_id, team_id, player_id, day, sleep_quality, fatigue, soreness, stress, submitted_at)
    values ('${id(101)}', '${id(301)}', 'player-one', '${yesterday}', 3, 3, 3, 3, '${yesterday}T18:00Z'),
      ('${id(102)}', '${id(302)}', 'player-one', '${today}', 5, 5, 5, 5, now());

    insert into public.performance_rpe_checkins
      (organization_id, team_id, activity_id, activity_date, player_id, issued_by, rating, answered_at, answered_by)
    values ('${id(101)}', '${id(301)}', 'session-a', '${today}', 'player-one', '${id(1)}', 7, now(), '${id(4)}');
  `);

  await t.test("checks DB grants, role, active binding and verified account", async () => {
    const valid = access(4, "player-one");
    for (const role of ["anon", "authenticated"]) {
      const caller = { role, jwt: { sub: id(4) } };
      assert.equal(await statementOutcome(db, valid, caller), "42501");
      assert.equal(await statementOutcome(db,
        `select app_private.access_player_daily_wellness('${id(4)}', 'player-one', null, null, null, null, null)`, caller), "42501");
      assert.equal(await statementOutcome(db, "select * from public.performance_player_daily_wellness", caller), "42501");
    }
    assert.equal(await statementOutcome(db, "update public.performance_player_daily_wellness set stress = 2", service), "42501");
    assert.equal(await statementOutcome(db, "delete from public.performance_player_daily_wellness", service), "42501");
    assert.equal(await statementOutcome(db, `insert into public.performance_player_daily_wellness
      values ('${id(101)}', '${id(301)}', 'player-two', '${today}', 1, 2, 3, 4, now())`, service), "42501");
    for (const [user, player] of [[4, "player-two"], [5, "player-one"], [6, "banned"],
      [7, `performance-qa-${id(7)}`], [8, "inactive"], [9, "unverified"], [1, "player-one"]]) {
      assert.deepEqual(await readService(access(user, player)), { state: "unavailable" });
    }
    assert.deepEqual(await readService(valid, { sub: id(5) }), { state: "unavailable" });
    assert.deepEqual(await readService(valid), { date: today, entry: null });
  });

  await t.test("accepts only complete current-day answers and preserves the original receipt", async () => {
    const valid = access(4, "player-one", responseFields(`'${today}'`));
    for (const fields of [responseFields(`'${today}'`, [0, 2, 4, 5]), responseFields(`'${today}'`, [1, 2, 4, 6]),
      responseFields(`'${today}'`, [1, 2, null, 5]), responseFields("null")]) {
      assert.deepEqual(await save(access(4, "player-one", fields)), { state: "invalid" });
    }
    for (const otherDay of [yesterday, tomorrow]) {
      assert.deepEqual(await save(access(4, "player-one", responseFields(`'${otherDay}'`))), { state: "day-changed" });
    }

    const [first, retry] = await Promise.all([save(valid), save(valid)]);
    assert.deepEqual(retry, first);
    assert.deepEqual(await readService(access(4, "player-one")), first);
    assert.deepEqual(first, { date: today, entry: { sleepQuality: 1, fatigue: 2, soreness: 4, stress: 5,
      submittedAt: first.entry.submittedAt } });
    assert.equal(Number.isFinite(Date.parse(first.entry.submittedAt)), true);
    assert.deepEqual(await save(access(4, "player-one", responseFields(`'${today}'`, [1, 2, 3, 5]))),
      { state: "answered" });
    assert.deepEqual(await readService(access(4, "player-one")), first);
    assert.equal((await sql(`select count(*) from public.performance_player_daily_wellness
      where organization_id = '${id(101)}' and player_id = 'player-one';`)).trim(), "2");
  });

  await t.test("overlays today's Staff row while retaining other imports and RPE", async () => {
    const response = await readService(staffRead(1, 101, 301, week));
    assert.equal(response.rpe.length, 1);
    assert.equal(response.rpe[0].rating, 7);
    assert.deepEqual(response.linkedPlayerIds, ["player-one"]);
    assert.deepEqual(response.wellness.find((entry) => entry.date === today && entry.playerId === "player-one"), {
      playerId: "player-one", date: today, source: "player", score: null,
      sleepQuality: "1 / 5", fatigue: "2 / 5", soreness: "4 / 5", stress: "5 / 5",
    });
    assert.equal(response.wellness.filter((entry) => entry.date === today && entry.playerId === "player-one").length, 1);
    assert.equal(response.wellness.find((entry) => entry.date === nearbyDay && entry.playerId === "player-one")?.score, 73);
    assert.equal(response.wellness.find((entry) => entry.date === today && entry.playerId === "player-two")?.score, 82);
    assert.equal(response.wellness.some((entry) => entry.score === 20), false);
    assert.equal(await statementOutcome(db, staffRead(2, 101, 301, week), service), "42501");
    assert.equal(await statementOutcome(db, staffRead(3, 101, 301, week), service), "42501");
    assert.equal((await readService(staffRead(2, 102, 302, week))).wellness[0].sleepQuality, "5 / 5");
    const portal = await readService(`select public.read_performance_player_portal('${id(4)}', '${week}')`);
    assert.equal(portal.wellness.find((entry) => entry.date === today)?.score, 86);
    assert.equal(portal.wellness.find((entry) => entry.date === today)?.sleepDuration, "7-8");
  });

  await t.test("records all named regions atomically with a new check-in", async () => {
    const allAreas = Object.keys(painAreaTaxonomy.wellnessPainAreaLabels).sort();
    const array = `array[${allAreas.map((area) => `'${area}'`).join(", ")}]`;
    const unsubmitted = painAccess(10, "player-three");
    const withAnswers = responseFields(`'${today}'`);
    const invalidAreas = ["array[]::text[]", "array['left-knee', 'left-knee']", "array['unknown']",
      "array[null, 'right-calf']::text[]", "array[['left-knee', 'right-calf']]"];
    for (const invalid of invalidAreas) {
      const invalidWrite = painAccess(10, "player-three", `${withAnswers}, ${invalid}`);
      assert.deepEqual(await save(invalidWrite), { state: "invalid" });
    }
    assert.deepEqual(await readService(unsubmitted), { date: today, entry: null });
    assert.deepEqual(await save(painAccess(10, "player-three",
      `, p_expected_day => '${today}', p_pain_areas => array['left-knee']`)), { state: "checkin-required" });
    assert.deepEqual(await readService(unsubmitted, { sub: id(4) }), { state: "unavailable" });
    assert.deepEqual(await readService(painAccess(4, "player-three")), { state: "unavailable" });

    const saved = await save(painAccess(10, "player-three", `${withAnswers}, ${array}`));
    assert.deepEqual(saved, { date: today, entry: { sleepQuality: 1, fatigue: 2, soreness: 4, stress: 5,
      submittedAt: saved.entry.submittedAt, painAreas: allAreas } });
    assert.deepEqual(await readService(unsubmitted), saved);
    assert.deepEqual(await readService(staffReadPain(1, 101, 301, week, "player-three")),
      [{ date: today, painAreas: allAreas }]);
  });

  await t.test("supplements a saved check-in once and exposes regions only on a scoped selected-player read", async () => {
    const original = await readService(access(4, "player-one"));
    const supplement = (day, codes) => painAccess(4, "player-one", `, p_expected_day => '${day}', p_pain_areas => ${codes}`);
    const first = supplement(today, "array['right-calf', 'left-knee']");
    const reordered = supplement(today, "array['left-knee', 'right-calf']");
    const race = await Promise.all([save(first), save(reordered)]);
    const painAreas = ["left-knee", "right-calf"];
    for (const answer of race) assert.deepEqual(answer, { date: today, entry: { ...original.entry, painAreas } });
    assert.deepEqual(await save(supplement(today, "array['right-hand']")), { state: "pain-areas-answered" });
    assert.deepEqual(await save(supplement(yesterday, "array['right-hand']")), { state: "day-changed" });
    assert.deepEqual(await readService(access(4, "player-one")), original);
    assert.deepEqual(await readService(staffReadPain(1, 101, 301, week, "player-one")), [{ date: today, painAreas }]);
    assert.deepEqual(await readService(staffReadPain(2, 102, 302, week, "player-one")), []);
    assert.deepEqual(await readService(staffReadPain(1, 101, 301, week, "player-two")), []);
    assert.equal(await statementOutcome(db, staffReadPain(2, 101, 301, week, "player-one"), service), "42501");
    assert.equal(await statementOutcome(db, staffReadPain(3, 101, 301, week, "player-one"), service), "42501");
    assert.equal(await statementOutcome(db, staffReadPain(1, 101, 301, week, "player-one"),
      { ...service, jwt: { sub: id(3) } }), "42501");
    for (const role of ["anon", "authenticated"]) {
      const caller = { role, jwt: { sub: id(1) } };
      assert.equal(await statementOutcome(db, staffReadPain(1, 101, 301, week, "player-one"), caller), "42501");
      assert.equal(await statementOutcome(db, painAccess(4, "player-one"), caller), "42501");
    }
    assert.equal(await statementOutcome(db, "update public.performance_player_daily_wellness set pain_areas = array['head']",
      service), "42501");
    assert.equal((await readService(staffRead(1, 101, 301, week))).wellness.some((entry) => entry.painAreas), false);
    assert.equal((await readService(`select public.read_performance_player_portal('${id(4)}', '${week}')`))
      .wellness.some((entry) => entry.painAreas), false);
  });

  await t.test("versioned body reports share one write, preserve earlier data, and stay in exact player and Medical scope", async () => {
    const atom = { id: id(500), region: "left-achilles", view: "back", point: { view: "back", x: 0.1, y: 0.3215 },
      type: "dull-ache", intensity: 2, onset: "after-training", triggers: ["walking"], note: "Player report" };
    const noPain = { version: 1, mapVersion: "athlete-v1", mode: "none", sensations: [] };
    const report = { ...noPain, mode: "reported", sensations: [atom] };
    const json = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
    const field = (bodyReport) => `, p_body_report => ${json(bodyReport)}`;
    const append = (user, player, bodyReport) => bodyReportAccess(user, player, `, p_expected_day => '${today}'${field(bodyReport)}`);
    const record = (bodyReport) => bodyReportAccess(11, "player-four",
      `${responseFields(`'${today}'`)}, null::text[], ${json(bodyReport)}`);
    for (const region of bodyReportTaxonomy.regions) {
      assert.equal((await sql(`select app_private.valid_wellness_body_report(
        ${json({ ...report, sensations: [{ ...atom, region }] })});`)).trim(), "t", region);
    }
    const maximum = { ...report, sensations: Array.from({ length: 16 }, (_, index) => ({
      ...atom, id: id(800 + index), note: "🏃".repeat(200),
    })) };
    assert.equal((await sql(`select app_private.valid_wellness_body_report(${json(maximum)});`)).trim(), "t");
    const malformed = { ...report, sensations: [{ ...atom, region: "unknown" }] };
    assert.deepEqual(await save(record(malformed)), { state: "invalid" });
    for (const modelVariant of ["unknown", "", null, true, ["neutral"]]) {
      assert.deepEqual(await save(record({ ...report, modelVariant })), { state: "invalid" });
    }
    assert.deepEqual(await save(append(11, "player-four", noPain)), { state: "checkin-required" });
    assert.deepEqual(await readService(bodyReportAccess(11, "player-four")), { date: today, entry: null, history: [] });
    const first = await save(record(noPain));
    assert.deepEqual(first.entry.bodyReport, noPain);
    assert.deepEqual(await save(record(noPain)), first);
    assert.deepEqual(await save(record(report)), { state: "body-report-answered" });
    assert.equal(Object.hasOwn((await readService(access(11, "player-four"))).entry, "bodyReport"), false);

    await sql(`update public.performance_player_daily_wellness set body_report = ${json(report)}
      where (organization_id, team_id, player_id, day) = ('${id(101)}', '${id(301)}', 'player-one', '${yesterday}');`);
    const link = { ...report, modelVariant: "neutral", sensations: [{ ...atom, id: id(501), previousId: atom.id, status: "ongoing" }] };
    const forged = { ...link, sensations: [{ ...link.sensations[0], previousId: id(599) }] };
    assert.deepEqual(await save(append(4, "player-one", forged)), { state: "invalid-previous" });
    const [saved, same] = await Promise.all([save(append(4, "player-one", link)), save(append(4, "player-one", link))]);
    assert.deepEqual(saved, same);
    assert.deepEqual(saved.entry.bodyReport, link);
    assert.deepEqual(saved.entry.painAreas, ["left-knee", "right-calf"]);
    assert.deepEqual(saved.history, [{ date: yesterday, bodyReport: report }]);
    assert.deepEqual(await readService(bodyReportAccess(4, "player-three")), { state: "unavailable" });
    assert.deepEqual(await readService(bodyReportAccess(4, "player-one"), { sub: id(11) }), { state: "unavailable" });
    assert.deepEqual(await readService(medicalBodyRead(3, 101, 301, "player-one")), [
      { date: today, bodyReport: link }, { date: yesterday, bodyReport: report },
    ]);
    assert.equal(await statementOutcome(db, medicalBodyRead(1, 101, 301, "player-one"), service), "42501");
    assert.equal(await statementOutcome(db, medicalBodyRead(3, 102, 302, "player-one"), service), "42501");
    assert.equal(await statementOutcome(db, medicalBodyRead(3, 101, 301, "player-one"), { role: "authenticated", jwt: { sub: id(3) } }), "42501");
    assert.equal(await statementOutcome(db, bodyReportAccess(4, "player-one"), { role: "authenticated", jwt: { sub: id(4) } }), "42501");
    assert.equal((await readService(staffRead(1, 101, 301, week))).wellness.some((entry) => entry.bodyReport), false);
  });

  await t.test("Medical heatmap deduplicates reports and players without weakening existing selected-player details", async () => {
    const sensation = (key, region, status = "new") => ({ id: id(key), region, view: "back",
      type: "dull-ache", intensity: 3, note: "Sensitive synthetic text", point: { view: "back", x: 0.1, y: 0.5 }, status });
    const report = (...sensations) => ({ version: 1, mapVersion: "athlete-v1", mode: "reported", sensations });
    const json = (value) => `'${JSON.stringify(value)}'::jsonb`;
    const ownRoster = `'${id(101)}', '${id(301)}'`;
    const otherRoster = `'${id(102)}', '${id(302)}'`;
    await sql(`
      update public.performance_player_daily_wellness set body_report = ${json(report(
        sensation(601, "left-achilles"), sensation(602, "left-achilles"),
        sensation(603, "right-outer-thigh"), sensation(604, "left-inner-knee", "resolved")))}
      where (organization_id, team_id, player_id, day) = (${ownRoster}, 'player-three', '${today}');
      update public.performance_player_daily_wellness set body_report = ${json(report(sensation(605, "right-knee")))}
      where (organization_id, team_id, player_id, day) = (${otherRoster}, 'player-one', '${today}');
      insert into public.performance_player_daily_wellness
        (organization_id, team_id, player_id, day, sleep_quality, fatigue, soreness, stress, submitted_at, body_report)
      values (${ownRoster}, 'player-one', ${localDay} - 30, 1, 1, 1, 1, now(),
        ${json(report(sensation(606, "left-hip-flexor")))});
    `);
    const heatmap = medicalHeatmap(3, 101, 301);
    const from = (await sql(`select ${localDay} - 29;`)).trim();
    assert.deepEqual(await readService(heatmap), { from, through: today, regions: [
      { region: "left-achilles", players: 2, reports: 3 },
      { region: "right-outer-thigh", players: 1, reports: 1 },
    ] });
    assert.equal(await statementOutcome(db, medicalHeatmap(3, 102, 302), service), "42501");
    assert.equal(await statementOutcome(db, medicalHeatmap(1, 101, 301), service), "42501");
    assert.equal(await statementOutcome(db, heatmap, { ...service, jwt: { sub: id(1) } }), "42501");
    for (const role of ["anon", "authenticated"]) {
      assert.equal(await statementOutcome(db, heatmap, { role, jwt: { sub: id(3) } }), "42501");
    }
    assert.deepEqual((await readService(staffReadPain(1, 101, 301, week, "player-one")))
      .find(({ date }) => date === today), { date: today, painAreas: ["left-ankle", "left-knee", "right-calf"] });
    const areas = (await readService(staffReadPain(1, 101, 301, week, "player-three")))
      .find(({ date }) => date === today).painAreas;
    assert.equal(areas.includes("right-thigh"), true);
    assert.equal(areas.includes("right-outer-thigh"), false);
  });

  await t.test("Medical activity context reads only answered evidence for the exact selected player and Wellness day", async () => {
    await sql(`
      insert into public.performance_rpe_checkins
        (organization_id, team_id, activity_id, activity_date, player_id, issued_by, rating, answered_at, answered_by,
          activity_type, activity_title)
      values
      ('${id(101)}','${id(301)}','recorded-match','${today}','player-one','${id(1)}',0,now(),'${id(4)}','match','private snapshot'),
      ('${id(101)}','${id(301)}','unanswered','${today}','player-one','${id(1)}',null,null,null,null,null),
      ('${id(101)}','${id(301)}','actor-unverified','${today}','player-one','${id(1)}',5,now(),null,null,null),
      ('${id(101)}','${id(301)}','recorded-yesterday','${yesterday}','player-one','${id(1)}',4,now(),'${id(4)}','training','prior'),
      ('${id(101)}','${id(301)}','another-player','${today}','player-three','${id(1)}',4,now(),'${id(10)}','training','other'),
      ('${id(102)}','${id(302)}','another-team','${today}','player-one','${id(2)}',3,now(),'${id(5)}','training','other');
    `);
    const currentDays = `array['${today}']::date[]`;
    const correct = medicalActivities(3, 101, 301, "player-one", currentDays);
    assert.deepEqual(await readService(correct), [
      { activityId: "recorded-match", date: today, type: "match" },
      { activityId: "session-a", date: today },
    ]);
    assert.deepEqual(await readService(medicalActivities(3, 101, 301, "player-four", currentDays)), []);
    assert.equal(await statementOutcome(db, medicalActivities(1, 101, 301, "player-one", currentDays), service), "42501");
    assert.equal(await statementOutcome(db, medicalActivities(3, 102, 302, "player-one", currentDays), service), "42501");
    assert.equal(await statementOutcome(db, correct, { ...service, jwt: { sub: id(1) } }), "42501");
    assert.equal(await statementOutcome(db, correct, { role: "authenticated", jwt: { sub: id(3) } }), "42501");
    assert.equal(await statementOutcome(db, medicalActivities(3, 101, 301, "player-one", `array['${tomorrow}']::date[]`),
      service), "22023");
  });

  await t.test("revoked bindings cannot read or save while Staff history is retained", async () => {
    const { promise: locked, resolve: announceLock, reject: rejectLock } = Promise.withResolvers();
    const revoke = db.pg.start("psql", ["-X", "-qAt", "-w", "-v", "ON_ERROR_STOP=1"], {
      env: db.source, timeout: 10_000, onChunk: () => announceLock(),
    });
    revoke.done.catch(rejectLock);
    revoke.child.stdin.write(`begin;
      update public.performance_player_accounts set revoked_at = now() where user_id = '${id(4)}';
      select 'locked';\n`);
    try {
      await locked;
      assert.equal(await statementOutcome(db, access(4, "player-one", responseFields(`'${today}'`)), {
        ...service, before: "set local lock_timeout = '150ms';",
      }), "55P03");
      revoke.child.stdin.end("commit;\n");
      await revoke.done;
    } finally {
      if (!revoke.child.stdin.writableEnded) revoke.child.stdin.end("rollback;\n");
      await revoke.done.catch(() => {});
    }
    assert.deepEqual(await readService(access(4, "player-one")), { state: "unavailable" });
    assert.deepEqual(await readService(painAccess(4, "player-one")), { state: "unavailable" });
    assert.deepEqual(await readService(bodyReportAccess(4, "player-one")), { state: "unavailable" });
    assert.deepEqual(await save(access(4, "player-one", responseFields(`'${today}'`))), { state: "unavailable" });
    const history = await readService(staffRead(1, 101, 301, week));
    assert.deepEqual(history.linkedPlayerIds, []);
    assert.equal(history.wellness.find((entry) => entry.date === today && entry.playerId === "player-one")?.source, "player");
  });
});
