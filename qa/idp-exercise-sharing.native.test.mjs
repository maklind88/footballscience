import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
const migrations = [
  "20260613000100_video_analysis_metadata_foundation.sql",
  "20260614163504_idp_player_development_system.sql",
  "20260621230015_add_idp_development_interventions.sql",
  "20260627030412_idp_development_goals.sql",
  "20260825181453_leaderboard_foundation.sql",
  "20260924023859_idp_optional_exercise_focus.sql",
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
  "20261201185742_idp_exercise_sharing.sql",
  "20261201192931_idp_player_goal_attempts.sql",
  "20261203045817_idp_player_observation_receipts.sql",
  "20261204202946_idp_goal_seen_receipts.sql",
  "20261204223919_idp_exercise_seen_receipts.sql",
];
const pitchModesMigration = new URL("20261201190634_idp_supported_pitch_modes.sql", migrationDirectory);

const organization = id(101);
const team = id(301);
const focus = id(710);
const exercise = id(720);
const standalone = id(721);
const foreignExercise = id(722);
const service = { role: "service_role", jwt: {} };

function shareExercise(operation, { actor = 1, playerId = "player-one", source = exercise, revision = 0, version = 1 } = {}) {
  return `select public.manage_idp_player_exercise_sharing('${id(actor)}', '${organization}', '${team}',
    '${playerId}', '${operation}', '${source}', ${version}, ${revision})`;
}

function shareFocus(operation, revision = 0) {
  return `select public.manage_idp_player_sharing('${id(1)}', '${organization}', '${team}',
    'player-one', '${operation}', 'focus', '${focus}', 1, ${revision}, null, false)`;
}

function markExercisesSeen(seen, { viewer = 4, playerId = "player-one" } = {}) {
  return `select public.mark_player_idp_exercises_seen('${id(viewer)}', '${playerId}', '${JSON.stringify(seen)}'::jsonb)::text`;
}

function exerciseStatuses({ actor = 1, playerId = "player-one", record = null } = {}) {
  return `select public.read_staff_idp_exercise_statuses('${id(actor)}', '${organization}', '${team}',
    '${playerId}', ${record ? `'${record}'` : "null"})`;
}

test("Pitch exercises require deliberate sharing and keep the exact version approved by Staff", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const write = async (query) => JSON.parse((await sql(`set role service_role; ${query};`)).trim() || "null");
  const readStatuses = async (options) => JSON.parse(await asActor(db, exerciseStatuses(options), service));
  const readExerciseStatus = async () => (await readStatuses({ record: exercise }))[0];
  const readBoards = async (viewer = 4) => JSON.parse(await asActor(db, `
    select coalesce(jsonb_agg(to_jsonb(board) order by id), '[]')
    from public.idp_player_shared_exercise_boards board
    where viewer_user_id = '${id(viewer)}' and player_id = 'player-one'
  `, service));

  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz,
      add column raw_app_meta_data jsonb, add column is_sso_user boolean;
  `);
  for (const migration of migrations) {
    try {
      await sql(readFileSync(new URL(migration, migrationDirectory), "utf8"));
    } catch (error) {
      throw new Error(`IDP exercise sharing migration failed: ${migration}`, { cause: error });
    }
  }
  await sql(`
    grant select on public.platform_organizations to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
      where id = '${organization}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
      where id = '${team}';
    insert into auth.users (id, email_confirmed_at, raw_app_meta_data) values
      ('${id(4)}', now(), '{"role":"guest"}'), ('${id(5)}', now(), '{"role":"guest"}');
    insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by) values
      ('${organization}', '${team}', 'player-one', '${id(4)}', '${id(1)}'),
      ('${organization}', '${team}', 'player-two', '${id(5)}', '${id(1)}');
    insert into public.idp_profiles (id, organization_id, team_id, player_id) values
      ('${id(700)}', 'club-ncc', 'team-ncc-first', 'player-one'),
      ('${id(701)}', 'foreign-club', 'foreign-team', 'player-one');
    insert into public.idp_focuses (id, organization_id, team_id, profile_id, player_id, title, category, focus_level, status)
      values ('${focus}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', 'First touch', 'Technical', 'main', 'Active');
    insert into public.idp_development_interventions
      (id, organization_id, team_id, player_id, profile_id, focus_id, title, objective, coaching_cue, success_criteria, board_state, pitch_mode)
    values ('${exercise}', 'club-ncc', 'team-ncc-first', 'player-one', '${id(700)}', '${focus}', 'Turn through pressure',
      'Play forward', 'Check your shoulder', array['Open up on the back foot'], '{"steps":[{"id":"first"}]}', 'half'),
      ('${standalone}', 'club-ncc', 'team-ncc-first', 'player-one', '${id(700)}', null, 'Receive across the body',
        null, null, '{}', '{}', 'box'),
      ('${foreignExercise}', 'foreign-club', 'foreign-team', 'player-one', '${id(701)}', null, 'Foreign drawing',
        null, null, '{}', '{}', 'half');
  `);
  await sql(readFileSync(pitchModesMigration, "utf8"));

  for (const role of ["anon", "authenticated"]) {
    const caller = { role, jwt: { sub: id(4) } };
    assert.equal(await statementOutcome(db, shareExercise("read"), caller), "42501");
    assert.equal(await statementOutcome(db, "select * from public.idp_player_shared_exercise_boards", caller), "42501");
    assert.equal(await statementOutcome(db, "select exercise_board from public.idp_player_shared_items", caller), "42501");
    assert.equal(await statementOutcome(db, "select * from app_private.player_idp_exercise_reads", caller), "42501");
    assert.equal(await statementOutcome(db, exerciseStatuses(), caller), "42501");
    assert.equal(await statementOutcome(db, markExercisesSeen([{ id: exercise, revision: 1 }]), caller), "42501");
  }
  assert.equal(await statementOutcome(db, shareExercise("publish", { actor: 2 }), service), "42501");
  assert.equal(await statementOutcome(db, shareExercise("publish"), { ...service, jwt: { sub: id(2) } }), "42501");
  assert.equal(await statementOutcome(db, shareExercise("publish", { revision: -1 }), service), "22023");
  assert.equal(await statementOutcome(db,
    `update public.idp_development_interventions set pitch_mode = 'unknown' where id = '${exercise}'`, service), "23514");
  assert.deepEqual(await write(shareExercise("publish", { source: foreignExercise })), { state: "not-found" });
  assert.deepEqual(await write(shareExercise("publish", { playerId: "player-two" })), { state: "not-found" });
  assert.deepEqual(await write(shareExercise("publish", { playerId: "unlinked" })), { state: "unlinked" });

  assert.deepEqual(await readBoards(), []);
  assert.deepEqual(await readStatuses(), []);
  assert.deepEqual(await write(shareExercise("read")), {
    state: "ready",
    item: { kind: "exercise", id: exercise, sourceVersion: 1, publishedSourceVersion: null, title: "Turn through pressure",
      description: "Play forward", focusId: focus, published: false, visible: false, revision: 0 },
  });
  assert.deepEqual(await write(shareExercise("publish", { version: 2 })), { state: "source-conflict" });
  const attempts = await Promise.all([write(shareExercise("publish")), write(shareExercise("publish"))]);
  assert.deepEqual(attempts.map(({ state }) => state).sort(), ["conflict", "ready"]);
  const published = attempts.find(({ state }) => state === "ready").item;
  assert.equal(published.revision, 1);
  assert.equal(published.visible, true);
  const [original] = await readBoards();
  assert.equal(original.focus_id, null);
  assert.equal(original.objective, "Play forward");
  assert.equal(original.coaching_cue, "Check your shoulder");
  assert.deepEqual(original.success_criteria, ["Open up on the back foot"]);
  assert.deepEqual(original.board_state, { steps: [{ id: "first" }] });
  assert.equal(original.pitch_mode, "half");
  assert.equal(original.revision, 1);
  assert.equal(original.player_seen_at, null);
  assert.deepEqual(await readStatuses(), [{ kind: "exercise", id: exercise, published: true, visible: true, revision: 1,
    publishedSourceVersion: 1, playerSeenAt: null }]);
  assert.deepEqual(await readBoards(5), []);

  assert.equal((await write(shareFocus("publish"))).state, "ready");
  assert.equal((await readBoards())[0].focus_id, focus);
  assert.equal((await write(shareFocus("withdraw", 1))).state, "ready");
  assert.equal((await readBoards())[0].focus_id, null);
  assert.equal((await write(shareExercise("publish", { source: standalone }))).item.visible, true);
  assert.equal((await readBoards())[1].focus_id, null);

  await sql(`
    update public.idp_development_interventions set title = 'Turn on the half turn', objective = null,
      board_state = '{"steps":[{"id":"second"}]}', pitch_mode = 'full-wide', row_version = 2
    where id = '${exercise}';
  `);
  assert.deepEqual((await readBoards())[0], original);
  const latest = (await write(shareExercise("read"))).item;
  assert.equal(latest.sourceVersion, 2);
  assert.equal(latest.publishedSourceVersion, 1);
  assert.equal(latest.description, "");
  const originalViews = [{ id: exercise, revision: 1 }, { id: foreignExercise, revision: 1 }];
  const markOriginal = markExercisesSeen(originalViews);
  assert.equal(await statementOutcome(db, exerciseStatuses({ actor: 2 }), service), "42501");
  assert.equal(await statementOutcome(db, markExercisesSeen([{ id: exercise, revision: 1, seenAt: "2026-12-01" }]), service), "22023");
  assert.equal(await write(markExercisesSeen(originalViews, { viewer: 5 })), null);
  assert.equal(await write(markExercisesSeen(originalViews, { viewer: 5, playerId: "player-two" })), true);
  assert.deepEqual(await readStatuses({ playerId: "player-two" }), []);
  assert.equal((await readExerciseStatus()).playerSeenAt, null);
  assert.deepEqual(await Promise.all([write(markOriginal), write(markOriginal)]), [true, true]);
  const firstSeenAt = (await readExerciseStatus()).playerSeenAt;
  assert.equal(Number.isFinite(Date.parse(firstSeenAt)), true);
  assert.equal((await readBoards())[0].player_seen_at, firstSeenAt);
  assert.equal((await sql("select count(*) from app_private.player_idp_exercise_reads")).trim(), "1");
  assert.deepEqual(await write(shareExercise("publish", { revision: 1 })), { state: "source-conflict" });
  assert.deepEqual(await write(shareExercise("withdraw")), { state: "conflict" });
  assert.equal((await write(shareExercise("publish", { revision: 1, version: 2 }))).item.revision, 2);
  const [updated] = await readBoards();
  assert.equal(updated.title, "Turn on the half turn");
  assert.equal(updated.objective, "");
  assert.deepEqual(updated.board_state, { steps: [{ id: "second" }] });
  assert.equal(updated.pitch_mode, "full-wide");
  assert.notEqual(updated.updated_at, original.updated_at);
  assert.equal(updated.revision, 2);
  assert.equal(updated.player_seen_at, null);
  assert.equal(await write(markOriginal), true);
  assert.equal((await readExerciseStatus()).playerSeenAt, null);
  assert.equal(await write(markExercisesSeen([{ id: exercise, revision: 2 }])), true);
  const secondSeenAt = (await readExerciseStatus()).playerSeenAt;
  assert.equal(Number.isFinite(Date.parse(secondSeenAt)), true);
  assert.notEqual(secondSeenAt, firstSeenAt);

  await sql(`update public.idp_development_interventions set status = 'archived', row_version = 3 where id = '${exercise}'`);
  assert.deepEqual((await readBoards()).map((board) => board.id), [standalone]);
  const archived = (await write(shareExercise("read"))).item;
  assert.equal(archived.published, true);
  assert.equal(archived.visible, false);
  assert.deepEqual(await readExerciseStatus(), { kind: "exercise", id: exercise, published: true, visible: false, revision: 2,
    publishedSourceVersion: 2 });
  assert.deepEqual(await write(shareExercise("publish", { revision: 2, version: 3 })), { state: "not-found" });
  const withdrawn = (await write(shareExercise("withdraw", { revision: 2 }))).item;
  assert.equal(withdrawn.published, false);
  assert.equal(withdrawn.revision, 3);
  assert.equal((await readExerciseStatus()).published, false);

  await sql(`update public.performance_player_accounts set revoked_at = now(), revoked_by = '${id(1)}'
    where user_id = '${id(4)}'`);
  assert.deepEqual(await readBoards(), []);
  assert.deepEqual(await readStatuses(), []);
  assert.deepEqual(await write(shareExercise("read", { source: standalone })), { state: "unlinked" });
});
