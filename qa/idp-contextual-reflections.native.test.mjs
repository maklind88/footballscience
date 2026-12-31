import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrations = [
  "20260613000100_video_analysis_metadata_foundation.sql",
  "20260614163504_idp_player_development_system.sql",
  "20260615035024_video_analysis_presentation_builder_v1.sql",
  "20260621230015_add_idp_development_interventions.sql",
  "20260627030412_idp_development_goals.sql",
  "20260825005720_video_analysis_portable_media.sql",
  "20260825181453_leaderboard_foundation.sql",
  "20261125223000_performance_gps_weeks.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261127025506_courage_player_profile.sql",
  "20261129211251_player_account_requests.sql",
  "20261130032004_player_account_onboarding.sql",
  "20261130223819_idp_player_sharing.sql",
  "20261201040015_idp_player_goal_leadership.sql",
  "20261201144444_player_idp_feedback.sql",
  "20261201163617_idp_share_all_focuses.sql",
  "20261201170257_staff_idp_feedback_read_receipts.sql",
  "20261201180025_idp_player_leadership_focus.sql",
  "20261201185316_idp_card_seen_receipts.sql",
  "20261201192931_idp_player_goal_attempts.sql",
  "20261203045817_idp_player_observation_receipts.sql",
  "20261204202946_idp_goal_seen_receipts.sql",
  "20261224061644_idp_contextual_reflections.sql",
];

const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);

function migrationBySuffix(suffix) {
  const files = readdirSync(migrationDirectory).filter(name => name.endsWith(suffix));
  assert.equal(files.length, 1, `Expected one migration ending in ${suffix}`);
  return files[0];
}

async function reflectionDatabase(t, extraMigrations = []) {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = query => db.pg.sql(db.source, query);
  await sql(`alter table auth.users add column email text, add column email_confirmed_at timestamptz,
    add column deleted_at timestamptz, add column banned_until timestamptz,
    add column raw_app_meta_data jsonb, add column is_sso_user boolean;`);
  for (const migration of [...migrations, ...extraMigrations].sort()) {
    try { await sql(readFileSync(new URL(migration, migrationDirectory), "utf8")); }
    catch (cause) { throw new Error(`IDP migration failed: ${migration}`, { cause }); }
  }
  await sql("grant select on public.platform_organizations to service_role;");
  return { db, sql };
}

test("Leadership routes shared goals, reflections, replies and unread status to the assigned head", async (t) => {
  const { sql } = await reflectionDatabase(t, [
    "20260702124301_chat_web_push_notifications.sql",
    "20261201163733_staff_player_feedback_notifications.sql",
    "20261207181929_idp_feedback_assigned_coach_push.sql",
    migrationBySuffix("_idp_leadership_reflections.sql"),
    migrationBySuffix("_idp_leadership_workspace.sql"),
    migrationBySuffix("_idp_leadership_dialog.sql"),
  ]);
  await sql(readFileSync(new URL("./leadership-db-acceptance.sql", import.meta.url), "utf8"));
  assert.equal((await sql("select count(*) from app_private.idp_leadership_assignments")).trim(), "0");
});

test("IDP reflections retain exact shared moments, scoped replies, receipts and history", async (t) => {
  const { db, sql } = await reflectionDatabase(t);
  const run = async statement => JSON.parse((await sql(`set role service_role; ${statement};`)).trim() || "null");
  await sql(`
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}' where id = '${id(101)}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}' where id = '${id(301)}';
    insert into auth.users (id,email_confirmed_at,raw_app_meta_data) values
      ('${id(4)}',now(),'{"role":"guest"}'), ('${id(5)}',now(),'{"role":"guest"}');
    insert into public.performance_player_accounts (organization_id,team_id,player_id,user_id,linked_by) values
      ('${id(101)}','${id(301)}','player-one','${id(4)}','${id(1)}'), ('${id(101)}','${id(301)}','player-two','${id(5)}','${id(1)}');
    insert into public.idp_profiles (id,organization_id,team_id,player_id)
      values ('${id(700)}','club-ncc','team-ncc-first','player-one');
    insert into public.idp_development_goals
      (id,organization_id,team_id,profile_id,player_id,category,title,metric_label,goal_role)
      values ('${id(710)}','club-ncc','team-ncc-first','${id(700)}','player-one','Leadership','Scan before receiving','Scans','leadership');
    insert into public.video_matches (id,organization_id,team_id,title)
      values ('${id(800)}','club-ncc','team-ncc-first','Fixture');
    insert into public.video_videos (id,organization_id,team_id,match_id,title,local_video_identifier)
      values ('${id(801)}','club-ncc','team-ncc-first','${id(800)}','Fixture','synthetic-video');
    insert into public.video_clip_instances (id,organization_id,team_id,match_id,video_id,start_ms,end_ms,phase,sub_phase)
      values ('${id(802)}','club-ncc','team-ncc-first','${id(800)}','${id(801)}',10000,35400,'In Possession','Scanning');
    insert into public.video_portable_media_assets (id,organization_id,team_id,match_id,clip_id,export_manifest_id,
      owner_id,title,file_name,size_bytes,sha256,manifest_sha256,source_manifest_sha256,storage_bucket,storage_path,
      status,upload_expires_at,published_at,manifest) values (
      '${id(803)}','club-ncc','team-ncc-first','${id(800)}','${id(802)}','${id(804)}','${id(1)}','Training clip','fixture.mp4',123,
      repeat('a',64),repeat('b',64),repeat('c',64),'test','test.mp4','ready',now(),'2026-12-01T14:00:00.123456Z',
      '{"delivery":"player-clip","range":{"startMs":10000,"endMs":35400}}');
    insert into public.video_portable_media_share_targets
      (organization_id,team_id,asset_id,target_type,target_id,created_by)
      values ('club-ncc','team-ncc-first','${id(803)}','player','player-one','${id(1)}');
  `);

  const video = { kind: "video", clipId: id(803), sharedAt: "2026-12-01T14:00:00.123Z", offsetMs: 25301 };
  const staff = `'${id(1)}','${id(101)}','${id(301)}','player-one'`;
  const author = `'${id(4)}','player-one'`;
  const save = (context, key = 900, who = author) =>
    `select public.submit_player_idp_reflection(${who},'${id(key)}','Test','${JSON.stringify(context)}',null)`;
  const read = `select public.read_player_idp_feedback(${author})`;
  const history = `select public.read_player_video_reflections(${author},'${id(803)}','${video.sharedAt}')`;
  const coachReply = `select public.reply_staff_player_idp_feedback(${staff},'${id(900)}','${id(901)}','Coach reply')`;
  const playerReply = `select public.submit_player_idp_reflection(${author},'${id(902)}','Player reply',null,'${id(900)}')`;
  const unread = `select public.staff_player_idp_feedback_has_unread(${staff},null)::text`;
  const seen = `select public.staff_player_idp_feedback_cards_seen(${staff},array['${id(900)}']::uuid[])::text`;
  for (const role of ["authenticated", "anon"]) {
    for (const query of [save(video), history, coachReply, "select * from app_private.idp_feedback_replies"]) {
      assert.equal(await statementOutcome(db, query, { role, jwt: { sub: id(4) } }), "42501");
    }
  }
  assert.equal(await statementOutcome(db, coachReply.replace(id(1), id(2)), { role: "service_role", jwt: {} }), "42501");
  assert.equal((await run(save(video, 900, `'${id(5)}','player-two'`))).state, "missing");
  assert.equal((await run(save({ ...video, offsetMs: 25401 }))).state, "missing");
  assert.equal((await run(save({ ...video, sharedAt: "2026-12-01T14:00:00.124Z" }))).state, "missing");
  const saved = await run(save(video));
  assert.equal(saved.state, "saved");
  assert.deepEqual(saved.entry.context, { ...video, available: true, title: "Training clip" });
  assert.deepEqual(await run(save(video)), saved);
  assert.equal((await run(save({ ...video, offsetMs: 0 }))).state, "conflict");
  assert.equal((await run(`select public.submit_player_idp_feedback(${author},'${id(900)}','Test')`)).state, "conflict");
  assert.deepEqual(await run(history), [saved.entry]);
  assert.equal(await run(unread), true);
  assert.equal(await run(seen), false);
  const first = (await run(read))[0].staffSeenAt;
  assert.ok(first);
  const reply = await run(coachReply);
  assert.equal(reply.entry.replies[0].author, "coach");
  assert.equal(reply.entry.context.title, undefined);
  assert.deepEqual(await run(coachReply), reply);
  assert.equal(await run(unread), false);
  const next = await run(playerReply);
  assert.deepEqual(next.entry.replies.map(value => value.author), ["coach", "player"]);
  assert.deepEqual(await run(playerReply), next);
  assert.equal(await run(unread), true);
  assert.equal(await run(seen), false);
  assert.equal((await run(read))[0].staffSeenAt, first);
  assert.equal((await run(playerReply.replace("Player reply", "Different"))).state, "conflict");
  assert.equal((await run(playerReply.replace(author, `'${id(5)}','player-two'`))).state, "missing");
  const week = { kind: "week", weekStart: "2026-11-30" };
  const goal = { ...week, kind: "goal", goalId: id(710) };
  assert.equal((await run(save(week, 910))).state, "saved");
  assert.equal((await run(save(goal, 911))).state, "missing");
  await run(`select public.manage_idp_player_sharing(${staff},'publish','goal','${id(710)}',1,0,null,false)`);
  assert.equal((await run(save(goal, 911))).entry.context.title, "Scan before receiving");
  assert.equal((await run(read)).length, 3);
  await sql(`update public.video_portable_media_share_targets set status='archived' where asset_id='${id(803)}';`);
  assert.equal((await run(save(video, 912))).state, "missing");
  assert.deepEqual((await run(history))[0].context, { ...video, available: false });
  await sql(`update public.performance_player_accounts set revoked_at=now() where user_id='${id(4)}';`);
  assert.equal(await run(read), null);
  assert.equal((await run(coachReply)).state, "missing");
});
