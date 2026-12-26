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
  "20261201201601_player_daily_wellness_pain_areas.sql",
  "20261203153015_player_wellness_body_report.sql",
  "20261224202056_player_wellness_sleep_and_score.sql",
  "20261226210924_player_connected_sleep.sql",
  "20261226213822_player_phone_sleep.sql",
];
const service = { role: "service_role", jwt: {} };
const day = "(statement_timestamp() at time zone 'America/New_York')::date";
const ratings = `, ${day}, 3::smallint, 5::smallint, 3::smallint, 4::smallint`;
const none = `'{"version":1,"mapVersion":"athlete-v1","mode":"none","sensations":[]}'::jsonb`;
const player = (n = 4, params = "") =>
  `select public.access_player_daily_wellness_with_sleep('${id(n)}', 'p${n}'${params})`;
const staff = (actor = 1) =>
  `select public.read_performance_player_checkins_with_sleep('${id(actor)}', '${id(101)}', '${id(301)}',
    date_trunc('week', ${day})::date, array['p4','imported'], array[]::text[])`;
const metrics = ({ wellnessScore, seasonAverage, seasonCount, sleepMinutes }) =>
  ({ wellnessScore, seasonAverage, seasonCount, sleepMinutes });

test("Sleep and season Wellness use the existing write-once player check-in", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = query => db.pg.sql(db.source, query);
  const save = async query => JSON.parse(await sql(`set role service_role; ${query};`));
  const read = async (query, options = service) => JSON.parse(await asActor(db, query, options));
  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz,
      add column raw_app_meta_data jsonb, add column is_sso_user boolean;
  `);
  for (const name of migrations) {
    await sql(readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"));
  }
  await sql(`
    grant select on public.platform_organizations, public.platform_teams, public.platform_memberships to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
      where id = '${id(101)}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
      where id = '${id(301)}';
    update public.platform_memberships set role = 'performance' where user_id = '${id(1)}';
    insert into auth.users (id, email_confirmed_at, raw_app_meta_data)
      values ${[4, 5, 6, 7, 9].map(n => `('${id(n)}', now(), '{"role":"guest"}')`).join(",")};
    insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by)
      values ${[4, 5, 6, 7, 9].map(n => `('${id(101)}','${id(301)}','p${n}','${id(n)}','${id(1)}')`).join(",")};
    update public.squad_seasons set starts_on = ${day} - 20, ends_on = ${day} where id = '${id(401)}';
    insert into public.performance_player_daily_wellness
      (organization_id, team_id, player_id, day, sleep_quality, fatigue, soreness, stress, submitted_at)
    values ('${id(101)}','${id(301)}','p4',${day} - 20,2,2,2,2,now()),
      ('${id(101)}','${id(301)}','p4',${day} - 1,5,5,5,5,now()),
      ('${id(101)}','${id(301)}','p4',${day} - 21,1,1,1,1,now()),
      ('${id(101)}','${id(301)}','p8',${day} - 5,1,1,1,1,now()),
      ('${id(102)}','${id(302)}','p4',${day} - 3,1,1,1,1,now());
    insert into public.performance_wellness_imports
      (organization_id, team_id, dataset_sha256, source_sha256, published_at, is_current)
      values ('${id(101)}','${id(301)}', repeat('a',64), repeat('a',64),now(),true);
    insert into public.performance_wellness_days
      (organization_id, team_id, dataset_sha256, day, player_id, score, sleep_duration, source_record_id)
      values ('${id(101)}','${id(301)}',repeat('a',64),${day},'imported',86,'7-8','other'),
        ('${id(101)}','${id(301)}',repeat('a',64),${day}-7,'p4',91,'7-8','week-ago');
  `);

  await t.test("actor checks apply to reads, writes and direct access to computed values", async () => {
    const helper = `select app_private.daily_wellness_metrics('${id(101)}','${id(301)}','p4',${day})`;
    assert.equal(await statementOutcome(db, helper, service), "42501");
    for (const role of ["anon", "authenticated"]) {
      const caller = { role, jwt: { sub: id(4) } };
      for (const query of [player(), staff(), helper, player(4, ",null,null,null,null,null,null,null,null,false").replace("public.", "app_private.")]) {
        assert.equal(await statementOutcome(db, query, caller), "42501");
      }
    }
    for (const actor of [2, 3, 4]) assert.equal(await statementOutcome(db, staff(actor), service), "42501");
    const wrong = { ...service, jwt: { sub: id(5) } };
    assert.equal(await statementOutcome(db, staff(), wrong), "42501");
    assert.deepEqual(await read(player(4, ratings + ", p_sleep_minutes => 480"), wrong), { state: "unavailable" });
    assert.deepEqual(await read(player().replace("'p4'", "'p5'")), { state: "unavailable" });
    assert.equal(await statementOutcome(db,
      "update public.performance_player_daily_wellness set sleep_minutes = 2", service), "42501");
  });

  await t.test("rejects invalid durations, partial ratings and bad reports without a partial commit", async () => {
    for (const args of [
      ratings + ", p_sleep_minutes => -1",
      ratings + ", p_sleep_minutes => 1441",
      ratings.replace("3::smallint", "0::smallint") + ", p_sleep_minutes => 400",
      ", p_sleep_minutes => 480",
      `, p_expected_day => ${day}, p_body_enabled => true, p_body_report => ${none}, p_sleep_minutes => 480`,
      ratings + ", p_body_enabled => true, p_body_report => '{}'::jsonb, p_sleep_minutes => 480",
      ratings + ", p_pain_areas => array['invalid'], p_sleep_minutes => 480",
      ratings + `, p_body_report => ${none}, p_sleep_minutes => 480`,
    ]) {
      assert.deepEqual(await save(player(4, args)), { state: "invalid" });
      assert.equal((await read(player())).entry, null);
    }
    assert.deepEqual(await save(player(4, ratings.replace(day, day + " - 1") +
      ", p_sleep_minutes => 480")), { state: "day-changed" });
    assert.equal((await read(player())).entry, null);
  });

  await t.test("score and baseline use the four ratings and only the player's prior in-season answers", async () => {
    const post = player(4, ratings + `, p_sleep_minutes => 465, p_body_enabled => true, p_body_report => ${none}`);
    const saved = await save(post);
    const expected = { wellnessScore: 3.75, seasonAverage: 3.5, seasonCount: 2, sleepMinutes: 465 };
    assert.deepEqual(metrics(saved.entry), expected);
    assert.equal(saved.entry.bodyReport.mode, "none");
    assert.deepEqual(await save(post), saved);
    assert.deepEqual(await save(post.replace("465", "470")), { state: "answered" });
    assert.deepEqual(await read(player(4, ", p_body_enabled => true")), saved);
    const noBody = (await read(player())).entry;
    assert.deepEqual(metrics(noBody), expected);
    assert.equal(noBody.bodyReport, undefined);
    const rows = (await read(staff())).wellness;
    const today = rows.find(r => r.playerId === "p4" && r.date === saved.date);
    assert.deepEqual(metrics(today), expected);
    assert.equal(today.score, null);
    assert.equal(today.bodyReport, undefined);
    const imported = rows.find(r => r.playerId === "imported");
    assert.equal(imported.score, 86);
    assert.equal(imported.sleepDuration, "7-8");
    assert.equal(imported.wellnessScore, undefined);
    const old = await read(staff().replace("_with_sleep", ""));
    assert.equal(old.wellness.find(r => r.date === saved.date && r.playerId === "p4").sleepMinutes, undefined);
  });

  await t.test("unknown, overlapping or cross-linked season metadata never fabricates a personal baseline", async () => {
    const link = (module, target) => `insert into public.platform_tenant_links
      (organization_id, team_id, module_id, module_table, module_record_id, scope)
      values ('${id(101)}','${id(301)}','${module}','squad_teams','${id(target)}','team');`;
    const good = await read(player(), { ...service, before: link("squad", 301) });
    assert.equal(good.entry.seasonCount, 2);
    for (const before of [
      "update public.squad_seasons set starts_on = null;",
      `insert into public.squad_seasons (organization_id,team_id,label,starts_on,ends_on)
        values ('${id(101)}','${id(301)}','overlap',${day} - 5,${day});`,
      link("squad", 301) + link("player-profiles", 302),
      link("unsupported", 301),
      "update public.squad_teams set status='archived';",
    ]) {
      const { entry } = await read(player(), { ...service, before });
      assert.deepEqual(metrics(entry), { wellnessScore: 3.75, seasonAverage: null, seasonCount: 0, sleepMinutes: 465 });
    }
  });

  await t.test("omitting sleep stays unknown through legacy, later body and pain submissions", async () => {
    const old = `select public.access_player_daily_wellness('${id(5)}', 'p5'${ratings})`;
    await save(old);
    assert.deepEqual(await save(player(5, ratings + ", p_sleep_minutes => 420")), { state: "answered" });
    const report = await save(player(5, `, p_expected_day => ${day}, p_body_enabled => true, p_body_report => ${none}`));
    assert.equal(report.entry.bodyReport.mode, "none");
    assert.ok(!Object.hasOwn(report.entry, "sleepMinutes"));
    const saved = await save(player(6, ratings + ", p_sleep_minutes => 0"));
    assert.equal(saved.entry.sleepMinutes, 0);
    const pain = await save(player(6, `, p_expected_day => ${day}, p_pain_areas => array['left-knee']`));
    assert.deepEqual(pain.entry.painAreas, ["left-knee"]);
    assert.equal(pain.entry.sleepMinutes, 0);
  });

  await t.test("phone sleep can be shared without Wellness and revoked across devices", async () => {
    const version = tag => tag ? `'${tag}'` : "null";
    const source = "oura_apple_health";
    const call = (action, tag, extra = "") => `select public.player_phone_sleep('${id(9)}','p9','${action}',${version(tag)}${extra})`;
    const start = (tag, via = source) => call("grant", tag, `,'${via}',null,null,1`);
    const send = (tag, amount = 411, via = source, when = day) => call("sync", tag, `,'${via}',${when},${amount}`);
    const selected = staff().replace("array['p4','imported']", "array['p9']");
    for (const role of ["anon","authenticated"]) {
      assert.equal(await statementOutcome(db, call("status"), { role, jwt: { sub: id(9) } }), "42501");
    }
    assert.equal(await statementOutcome(db, "select * from app_private.player_sleep_totals", service), "42501");
    assert.equal((await read(call("status"), { ...service, jwt: { sub: id(4) } })).state, "unavailable");
    const initial = await save(call("status"));
    assert.equal(initial.source, undefined);
    assert.equal((await save(send(initial.version))).state, "off");
    assert.equal((await save(start(initial.version, "oura_manual"))).state, "invalid");
    const grant = await save(start(initial.version));
    assert.notEqual(grant.version, initial.version);
    assert.equal((await save(send(grant.version, 0))).state, "invalid");
    assert.equal((await save(send(grant.version, 412, source, day + "-1"))).state, "invalid");
    assert.equal((await save(send(grant.version, 411, "oura_health_connect"))).state, "off");
    for (const minutes of [411,411,413]) assert.equal((await save(send(grant.version, minutes))).minutes, minutes);
    assert.equal((await read(player(9))).entry, null);
    assert.deepEqual((await read(selected)).deviceSleep, [{ playerId: "p9", date: initial.date, sleepSource: source, sleepMinutes: 413 }]);
    assert.deepEqual((await read(staff())).deviceSleep, []);
    const revoked = await save(call("revoke", grant.version));
    assert.equal(revoked.source, undefined);
    assert.deepEqual((await read(selected)).deviceSleep, []);
    assert.equal((await save(send(grant.version))).state, "changed");
    assert.equal((await save(start(initial.version))).state, "changed");
    const again = await save(start(revoked.version, "oura_health_connect"));
    assert.deepEqual((await read(selected)).deviceSleep, []);
    assert.equal((await save(send(again.version, 420, again.source))).minutes, 420);
    await sql("update public.performance_player_accounts set linked_at=clock_timestamp() where player_id='p9'");
    assert.deepEqual((await read(selected)).deviceSleep, []);
    assert.equal((await save(send(again.version, 422, again.source))).state, "changed");
  });

  await t.test("device origin requires a bound player, exact minutes and a new response", async () => {
    const device = (source, minutes = 462, n = 9) =>
      `select public.submit_player_device_wellness('${id(n)}','p${n}','${source}'${ratings},p_sleep_minutes => ${minutes})`;
    for (const role of ["anon", "authenticated"]) {
      assert.equal(await statementOutcome(db, device("oura_manual"), { role, jwt: { sub: id(9) } }), "42501");
    }
    assert.deepEqual(await read(device("oura_csv"), { ...service, jwt: { sub: id(5) } }), { state: "unavailable" });
    assert.deepEqual(await save(device("automatic")), { state: "invalid" });
    assert.deepEqual(await save(device("oura_csv", "null")), { state: "invalid" });
    assert.deepEqual(await save(device("oura_manual", 0, 6)), { state: "answered" });
    assert.equal((await read(player(6))).entry.sleepSource, undefined);
    const answer = await save(device("oura_csv"));
    assert.deepEqual([answer.entry.sleepMinutes, answer.entry.sleepSource], [462, "oura_csv"]);
    assert.deepEqual(await save(device("oura_csv")), answer);
    assert.deepEqual(await save(device("oura_manual")), { state: "answered" });
    assert.deepEqual(await read(player(9)), answer);
    const authorized = await read(staff().replace("array['p4','imported']", "array['p9']"));
    assert.equal(authorized.wellness.find(row => row.playerId === "p9").sleepSource, "oura_csv");
    assert.ok(!(await read(staff())).wellness.some(row => row.playerId === "p9"));
  });

  await t.test("concurrent submissions cannot split the winning duration and ratings", async () => {
    const answers = await Promise.all([
      save(player(7, ratings + ", p_sleep_minutes => 1440")),
      save(player(7, ratings.replace("3::smallint", "4::smallint") + ", p_sleep_minutes => 400")),
    ]);
    assert.equal(answers.filter(r => r.state === "answered").length, 1);
    const { entry } = await read(player(7));
    assert.deepEqual([entry.sleepMinutes, entry.sleepQuality], entry.sleepMinutes === 400 ? [400,4] : [1440,3]);
    assert.deepEqual(answers.find(r => r.entry).entry, entry);
  });
});
