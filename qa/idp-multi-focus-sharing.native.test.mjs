import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
const migrations = [
  "20260613000100_video_analysis_metadata_foundation.sql",
  "20260614163504_idp_player_development_system.sql",
  "20260621230015_add_idp_development_interventions.sql",
  "20260627030412_idp_development_goals.sql",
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
];

const focus = { main: id(710), supporting: id(711), personal: id(712), archived: id(713) };
const goal = { linked: id(720), private: id(721), foreign: id(722), main: id(723), leadership: id(724) };
const observation = { published: id(730), unshared: id(731) };
const reflection = id(740);
const service = { role: "service_role", jwt: {} };
const playerRead = (user = 4) => `select public.read_courage_player_profile_modules('${id(user)}', '2026-11-30')`;
function staffSharing(operation, kind, sourceId, { actor = 1, revision = 0, version = 1 } = {}) {
  return `select public.manage_idp_player_sharing(
    '${id(actor)}', '${id(101)}', '${id(301)}', 'player-one', '${operation}', '${kind}',
    '${sourceId}', ${version}, ${revision}, ${kind === "focus" ? "'Review next session'" : "null"}, false)`;
}

function playerObservationSeen(entries, { user = 4, player = "player-one" } = {}) {
  return `select public.mark_player_idp_observations_seen('${id(user)}', '${player}',
    '${JSON.stringify(entries)}'::jsonb)::text`;
}

function staffObservationViews({ actor = 1, player = "player-one" } = {}) {
  return `select public.read_staff_idp_observation_views('${id(actor)}', '${id(101)}', '${id(301)}', '${player}')`;
}

function playerGoalSeen(entries, { user = 4, player = "player-one" } = {}) {
  return `select public.mark_player_idp_goals_seen('${id(user)}', '${player}', '${JSON.stringify(entries)}'::jsonb)::text`;
}

function staffGoalViews({ actor = 1, player = "player-one" } = {}) {
  return `select public.read_staff_idp_goal_views('${id(actor)}', '${id(101)}', '${id(301)}', '${player}')`;
}

function staffReflectionSeen(functionName, { actor = 1, player = "player-one" } = {}) {
  return `select public.${functionName}('${id(actor)}', '${id(101)}', '${id(301)}', '${player}',
    array['${reflection}']::uuid[])::text`;
}

const reflectionHistory = `select public.read_player_idp_feedback('${id(4)}', 'player-one')`;
const reflectionCardSeen = "staff_player_idp_feedback_cards_seen";

test("player sharing keeps each active IDP focus and its linked records independent", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const read = async (query) => JSON.parse(await asActor(db, query, service) || "null");
  const write = async (query) => JSON.parse((await sql(`set role service_role; ${query};`)).trim() || "null");
  const readSharing = async (user) => (await read(playerRead(user))).developmentSharing;

  await sql(`
    alter table auth.users add column email text, add column email_confirmed_at timestamptz,
      add column deleted_at timestamptz, add column banned_until timestamptz,
      add column raw_app_meta_data jsonb, add column is_sso_user boolean;
  `);
  const changes = readdirSync(migrationDirectory).filter((name) =>
    /_idp_(player_leadership_focus|card_seen_receipts|player_goal_attempts|player_observation_receipts|goal_seen_receipts)\.sql$/.test(name)).sort();
  assert.equal(changes.length, 5, "expected the leadership, goal attempts, and receipt migrations");
  for (const migration of [...migrations, ...changes]) {
    try {
      await sql(readFileSync(new URL(migration, migrationDirectory), "utf8"));
    } catch (error) {
      throw new Error(`IDP sharing migration failed: ${migration}`, { cause: error });
    }
  }
  await sql(`
    grant select on public.platform_organizations to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}'
    where id = '${id(101)}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
    where id = '${id(301)}';
    insert into auth.users (id, email_confirmed_at, raw_app_meta_data) values
      ('${id(4)}', now(), '{"role":"guest"}'), ('${id(5)}', now(), '{"role":"guest"}');
    insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by)
    values ('${id(101)}', '${id(301)}', 'player-one', '${id(4)}', '${id(1)}'),
      ('${id(101)}', '${id(301)}', 'player-two', '${id(5)}', '${id(1)}');

    insert into public.idp_profiles (id, organization_id, team_id, player_id) values
      ('${id(700)}', 'club-ncc', 'team-ncc-first', 'player-one'),
      ('${id(701)}', 'foreign-club', 'foreign-team', 'player-one');
    insert into public.idp_focuses (id, organization_id, team_id, profile_id, player_id, title, category, focus_level, status) values
      ('${focus.main}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', 'Main focus', 'Tactical', 'main', 'Active'),
      ('${focus.supporting}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', 'Supporting focus', 'Technical', 'secondary', 'Active'),
      ('${focus.personal}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', 'Personal focus', 'Leadership', 'personal', 'Active'),
      ('${focus.archived}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', 'Archived focus', 'Technical', 'personal', 'Archived');
    insert into public.idp_development_goals
      (id, organization_id, team_id, profile_id, player_id, focus_id, category, title, metric_label, goal_role) values
      ('${goal.linked}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', '${focus.supporting}', 'Leadership', 'Shared supporting goal', 'Observations', 'leadership'),
      ('${goal.private}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', '${focus.supporting}', 'Technical', 'Private goal', 'Observations', 'supporting'),
      ('${goal.main}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', '${focus.main}', 'Tactical', 'Shared main goal', 'Observations', 'supporting'),
      ('${goal.foreign}', 'foreign-club', 'foreign-team', '${id(701)}', 'player-one', null, 'Technical', 'Foreign goal', 'Observations', 'supporting'),
      ('${goal.leadership}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', null, 'Leadership', 'Call the trigger for the press', 'Leadership moments', 'leadership');
    insert into public.idp_evidence
      (id, organization_id, team_id, profile_id, player_id, focus_id, evidence_type, source_module, note) values
      ('${observation.published}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', '${focus.supporting}', 'Coach Note', 'idp', 'Well done'),
      ('${observation.unshared}', 'club-ncc', 'team-ncc-first', '${id(700)}', 'player-one', '${focus.supporting}', 'Leadership Note', 'idp', 'Internal note');
  `);

  for (const role of ["anon", "authenticated"]) {
    const caller = { role, jwt: { sub: id(4) } };
    assert.equal(await statementOutcome(db, playerRead(), caller), "42501");
    assert.equal(await statementOutcome(db, `select app_private.read_idp_player_sharing('${id(101)}', '${id(301)}', 'player-one')`, caller), "42501");
    assert.equal(await statementOutcome(db, staffSharing("publish", "focus", focus.main), caller), "42501");
    assert.equal(await statementOutcome(db, "select * from public.idp_player_shared_items", caller), "42501");
  }
  assert.equal(await statementOutcome(db, staffSharing("publish", "focus", focus.main, { actor: 2 }), service), "42501");
  assert.deepEqual(await write(staffSharing("publish", "focus", focus.archived)), { state: "not-found" });
  assert.deepEqual(await write(staffSharing("publish", "goal", goal.foreign)), { state: "not-found" });
  assert.deepEqual(await write(staffSharing("publish", "goal", goal.linked)), { state: "focus-not-shared" });

  assert.deepEqual((await readSharing()).goals, []);
  const leadership = await write(staffSharing("publish", "goal", goal.leadership));
  assert.equal(leadership.state, "ready");
  const leadershipSharing = await readSharing();
  assert.deepEqual(leadershipSharing.focuses, []);
  assert.deepEqual(leadershipSharing.goals.map((item) => [item.id, item.focusId, item.isLeadership]), [
    [goal.leadership, null, true],
  ]);

  for (const sourceId of [focus.supporting, focus.main, focus.personal]) {
    const published = await write(staffSharing("publish", "focus", sourceId));
    assert.equal(published.state, "ready");
    assert.equal(published.item.id, sourceId);
    assert.equal(published.item.revision, 1);
    assert.equal(published.item.visible, true);
  }
  for (const sourceId of [goal.linked, goal.main]) {
    const published = await write(staffSharing("publish", "goal", sourceId));
    assert.equal(published.state, "ready");
    assert.equal(published.item.visible, true);
  }
  const all = await readSharing();
  assert.deepEqual(all.focuses.map((item) => [item.id, item.focusLevel, item.isLeadership, item.nextStep]), [
    [focus.main, "main", false, "Review next session"],
    [focus.supporting, "secondary", false, "Review next session"],
    [focus.personal, "personal", true, "Review next session"],
  ]);
  assert.equal(all.focus.id, focus.main);
  assert.equal(Object.hasOwn(all.focus, "isLeadership"), false);
  assert.equal(all.useLegacyFocus, false);
  assert.deepEqual(all.goals.map((item) => [item.id, item.focusId, item.isLeadership]).sort(), [
    [goal.linked, focus.supporting, true], [goal.main, focus.main, false], [goal.leadership, null, true],
  ]);
  const otherPlayer = await readSharing(5);
  assert.deepEqual(otherPlayer.focuses, []);
  assert.deepEqual(otherPlayer.goals, []);

  await t.test("goal receipts store the first time for the exact shared revision and bound player", async () => {
    const incoming = [goal.linked, goal.private, goal.foreign].map(id => ({ id, revision: 1 }));
    const acknowledgement = playerGoalSeen(incoming);
    const goalReceipt = async () => (await read(staffGoalViews())).find(item => item.id === goal.linked);
    const playerGoal = async () => (await readSharing()).goals.find(item => item.id === goal.linked);
    assert.deepEqual(await goalReceipt(), { id: goal.linked, revision: 1, seenAt: null });
    assert.equal((await playerGoal()).playerSeenAt, null);
    for (const call of [acknowledgement, staffGoalViews(), "select * from app_private.player_idp_goal_reads"]) {
      for (const role of ["anon", "authenticated"]) {
        assert.equal(await statementOutcome(db, call, { role, jwt: { sub: id(4) } }), "42501");
      }
    }
    assert.equal(await statementOutcome(db, staffGoalViews({ actor: 2 }), service), "42501");
    assert.equal(await statementOutcome(db, playerGoalSeen([{ id: goal.linked, revision: 2147483647 }]), service), "22023");
    assert.equal(await write(playerGoalSeen(incoming, { user: 5 })), null);
    assert.equal(await write(playerGoalSeen(incoming, { user: 5, player: "player-two" })), true);
    assert.deepEqual(await read(staffGoalViews({ player: "player-two" })), []);
    assert.equal((await goalReceipt()).seenAt, null);

    assert.deepEqual(await Promise.all([write(acknowledgement), write(acknowledgement)]), [true, true]);
    const first = await goalReceipt();
    assert.equal(Number.isFinite(Date.parse(first.seenAt)), true);
    assert.deepEqual(await goalReceipt(), first);
    assert.equal((await playerGoal()).playerSeenAt, first.seenAt);
    assert.equal((await sql("select count(*) from app_private.player_idp_goal_reads")).trim(), "1");

    assert.equal((await write(staffSharing("publish", "goal", goal.linked, { revision: 1 }))).state, "ready");
    assert.equal(await write(acknowledgement), true);
    assert.deepEqual(await goalReceipt(), { id: goal.linked, revision: 2, seenAt: null });
    assert.equal((await playerGoal()).playerSeenAt, null);
    assert.equal(await write(playerGoalSeen([{ id: goal.linked, revision: 2 }])), true);
    const next = await goalReceipt();
    assert.equal(next.revision, 2);
    assert.notEqual(next.seenAt, first.seenAt);
    assert.equal((await playerGoal()).playerSeenAt, next.seenAt);
  });

  await t.test("player receipts require visible exact publications and survive retries", async () => {
    const incoming = [{ id: observation.published, revision: 1 }, { id: observation.unshared, revision: 1 }];
    const acknowledge = playerObservationSeen(incoming);
    const seen = staffObservationViews();
    assert.equal((await write(staffSharing("publish", "observation", observation.published))).state, "ready");
    const readPlayerReceipts = async (user) => (await readSharing(user)).observations.map(({ id, revision, playerSeenAt }) => ({
      id, revision, playerSeenAt,
    }));
    assert.deepEqual(await readPlayerReceipts(), [{ ...incoming[0], playerSeenAt: null }]);
    for (const call of [acknowledge, seen, "select * from app_private.player_idp_observation_reads", staffReflectionSeen(reflectionCardSeen)]) {
      for (const role of ["anon", "authenticated"]) {
        assert.equal(await statementOutcome(db, call, { role, jwt: { sub: id(4) } }), "42501");
      }
    }
    assert.equal(await statementOutcome(db, staffObservationViews({ actor: 2 }), service), "42501");
    assert.deepEqual(await read(seen), []);
    assert.equal(await write(playerObservationSeen(incoming, { user: 5 })), null);
    assert.equal(await write(playerObservationSeen(incoming, { player: "player-two" })), null);
    assert.equal(await write(playerObservationSeen(incoming, { user: 5, player: "player-two" })), true);
    assert.equal(await statementOutcome(db, playerObservationSeen([{ id: "invalid", revision: 1 }]), service), "22023");
    assert.equal(await statementOutcome(db, playerObservationSeen([{ id: observation.published, revision: 2147483648 }]), service), "22023");
    assert.deepEqual(await read(seen), []);
    assert.deepEqual(await Promise.all([write(acknowledge), write(acknowledge)]), [true, true]);
    const [first] = await read(seen);
    assert.deepEqual(first, { ...incoming[0], seenAt: first.seenAt });
    assert.equal(Number.isFinite(Date.parse(first.seenAt)), true);
    assert.deepEqual(await readPlayerReceipts(), [{ ...incoming[0], playerSeenAt: first.seenAt }]);
    assert.deepEqual(await readPlayerReceipts(5), []);
    assert.deepEqual(await read(staffObservationViews({ player: "player-two" })), []);
    assert.deepEqual(await read(seen), [first]);

    assert.equal((await write(staffSharing("publish", "observation", observation.published, { revision: 1 }))).state, "ready");
    assert.deepEqual(await read(seen), []);
    assert.equal(await write(acknowledge), true);
    assert.deepEqual(await read(seen), []);
    assert.deepEqual(await readPlayerReceipts(), [{ id: observation.published, revision: 2, playerSeenAt: null }]);
    assert.equal(await write(playerObservationSeen([{ id: observation.published, revision: 2 }])), true);
    const [latest] = await read(seen);
    assert.equal(latest.revision, 2);
    assert.notEqual(latest.seenAt, first.seenAt);
    assert.deepEqual(await readPlayerReceipts(), [{ id: latest.id, revision: latest.revision, playerSeenAt: latest.seenAt }]);
    assert.equal((await read(seen)).length, 1);
  });

  await t.test("players see first verified staff card receipt without a reader identity", async () => {
    const saved = await write(`select public.submit_player_idp_feedback('${id(4)}', 'player-one', '${reflection}', 'I practised')`);
    assert.equal(saved.state, "saved");
    assert.deepEqual(await read(reflectionHistory), [saved.entry]);
    assert.equal(await write(staffReflectionSeen("staff_player_idp_feedback_has_unread")), false);
    assert.deepEqual(await read(reflectionHistory), [saved.entry]);
    assert.equal(await statementOutcome(db, staffReflectionSeen(reflectionCardSeen, { actor: 2 }), service), "42501");
    assert.equal(await write(staffReflectionSeen(reflectionCardSeen, { player: "player-two" })), false);
    assert.deepEqual(await read(reflectionHistory), [saved.entry]);

    const mark = staffReflectionSeen(reflectionCardSeen);
    assert.deepEqual(await Promise.all([write(mark), write(mark)]), [false, false]);
    const [seen] = await read(reflectionHistory);
    assert.deepEqual(seen, { ...saved.entry, staffSeenAt: seen.staffSeenAt });
    assert.equal(Number.isFinite(Date.parse(seen.staffSeenAt)), true);
    assert.equal(await write(mark), false);
    assert.deepEqual(await read(reflectionHistory), [seen]);
  });

  await t.test("weekly attempts sum session entries and protect the shared coaching agreement", async () => {
    const firstSession = id(750);
    const secondSession = id(751);
    const coachCheckin = id(752);
    const previousAccountSession = id(753);
    const team = id(301);
    const organization = id(101);
    const todaySql = "(statement_timestamp() at time zone 'America/New_York')::date";
    const playerProgress = (user = 4, player = "player-one") =>
      `select public.read_player_idp_goal_attempts('${id(user)}', '${player}')`;
    const staffProgress = ({ actor = 1, clubTeam = team } = {}) =>
      `select public.read_staff_idp_goal_attempts('${id(actor)}', '${organization}', '${clubTeam}', 'player-one')`;
    const save = ({
      user = 4, player = "player-one", goalId = goal.main, entryId = firstSession, date = todaySql,
      attempts = 2, revision = 0,
    } = {}) => `select public.save_player_idp_goal_attempts(
      '${id(user)}', '${player}', '${goalId}', '${entryId}', ${date}, ${attempts}, ${revision})`;

    await sql(`
      update public.idp_development_goals set player_tracks_attempts = true, metric_type = 'count',
        target_value = 10, cadence = 'weekly', current_value = 6, created_at = now() - interval '7 days'
      where id in ('${goal.main}', '${goal.private}');
      insert into public.idp_goal_checkins (id, organization_id, team_id, player_id, profile_id, goal_id, value, checkin_on)
      values ('${coachCheckin}', 'club-ncc', 'team-ncc-first', 'player-one', '${id(700)}', '${goal.main}', 6, ${todaySql});
    `);
    assert.deepEqual(await read(playerProgress()), []);
    assert.deepEqual(await write(save()), { state: "unavailable" });
    assert.equal((await write(staffSharing("publish", "goal", goal.main, { revision: 1, version: 2 }))).state, "ready");

    const [initial] = await read(playerProgress());
    assert.equal(initial.goalId, goal.main);
    assert.equal(initial.target, 10);
    assert.equal(initial.total, 0);
    assert.equal(initial.canLog, true);
    assert.deepEqual(initial.entries, []);
    assert.equal(new Date(initial.weekStart).getUTCDay(), 1);
    assert.equal(new Date(initial.weekEnd).getUTCDay(), 0);
    assert.equal(initial.minDate, initial.weekStart);
    assert.equal(initial.maxDate, (await sql(`select ${todaySql}`)).trim());
    assert.deepEqual(await read(staffProgress()), [initial, {
      ...initial, goalId: goal.private, canLog: false,
    }].sort((left, right) => left.goalId.localeCompare(right.goalId)));
    for (const call of [playerProgress(), staffProgress(), save()]) {
      for (const role of ["anon", "authenticated"]) {
        assert.equal(await statementOutcome(db, call, { role, jwt: { sub: id(4) } }), "42501");
      }
    }
    assert.equal(await statementOutcome(db, staffProgress({ actor: 2 }), service), "42501");
    assert.equal(await statementOutcome(db, staffProgress({ clubTeam: id(999) }), service), "42501");
    assert.equal(await read(playerProgress(5)), null);
    assert.deepEqual(await read(playerProgress(5, "player-two")), []);
    assert.deepEqual(await write(save({ user: 5, player: "player-two" })), { state: "unavailable" });
    assert.deepEqual(await write(save({ goalId: goal.private })), { state: "unavailable" });
    assert.deepEqual(await write(save({ date: `${todaySql} + 1` })), { state: "invalid" });
    assert.deepEqual(await write(save({ date: `${todaySql} - 7` })), { state: "invalid" });
    assert.deepEqual(await write(save({ attempts: 1000 })), { state: "invalid" });
    assert.deepEqual(await write(save({ attempts: -1 })), { state: "invalid" });
    assert.deepEqual(await write(save({ entryId: coachCheckin, revision: 1 })), { state: "conflict" });

    const first = await write(save());
    assert.deepEqual(first, { state: "saved", progress: {
      ...initial, total: 2, entries: [{ id: firstSession, sessionDate: initial.maxDate, attempts: 2, revision: 1 }],
    } });
    assert.deepEqual(await write(save()), first);
    assert.deepEqual(await write(save({ attempts: 7 })), { state: "conflict" });
    assert.equal((await write(save({ entryId: secondSession, attempts: 3 }))).progress.total, 5);
    const revised = await write(save({ attempts: 4, revision: 1 }));
    assert.equal(revised.progress.total, 7);
    assert.equal(revised.progress.entries.find((entry) => entry.id === firstSession).revision, 2);
    assert.deepEqual(await write(save({ attempts: 4, revision: 1 })), revised);
    assert.deepEqual(await write(save({ attempts: 8, revision: 1 })), { state: "conflict" });
    assert.deepEqual((await read(staffProgress())).find((item) => item.goalId === goal.main), revised.progress);
    assert.deepEqual(await read(playerProgress()), [revised.progress]);

    await sql(`
      insert into public.idp_goal_checkins (
        id, organization_id, team_id, player_id, profile_id, goal_id, value, checkin_on, entry_source, created_by
      ) values (
        '${previousAccountSession}', 'club-ncc', 'team-ncc-first', 'player-one', '${id(700)}', '${goal.main}',
        8, ${todaySql}, 'player_attempts', '${id(5)}'
      );
      insert into public.idp_goal_checkins (
        organization_id, team_id, player_id, profile_id, goal_id, value, checkin_on, entry_source, created_by
      )
      select 'club-ncc', 'team-ncc-first', 'player-one', '${id(700)}', '${goal.main}', 1, ${todaySql}, 'player_attempts', '${id(4)}'
      from generate_series(1, 51);
    `);
    assert.deepEqual(await write(save({ entryId: previousAccountSession, revision: 1, attempts: 9 })), { state: "conflict" });
    const [bounded] = await read(playerProgress());
    assert.equal(bounded.total, 58);
    assert.equal(bounded.entries.length, 50);
    assert.equal((await read(staffProgress())).find((item) => item.goalId === goal.main).total, 66);
    assert.equal(Number((await sql(`select current_value from public.idp_development_goals where id = '${goal.main}'`)).trim()), 6);

    await sql(`update public.idp_development_goals set target_value = 12 where id = '${goal.main}'`);
    assert.deepEqual(await read(playerProgress()), []);
    assert.deepEqual(await write(save()), { state: "unavailable" });
    const stale = (await read(staffProgress())).find((item) => item.goalId === goal.main);
    assert.equal(stale.canLog, false);
    assert.equal(stale.total, 66);
  });

  const withdrawn = await write(staffSharing("withdraw", "focus", focus.supporting, { revision: 1 }));
  assert.equal(withdrawn.state, "ready");
  assert.equal(withdrawn.item.visible, false);
  assert.equal(withdrawn.item.revision, 2);
  const remaining = await readSharing();
  assert.deepEqual(remaining.focuses.map((item) => item.id), [focus.main, focus.personal]);
  assert.equal(remaining.focus.id, focus.main);
  assert.deepEqual(remaining.goals.map((item) => item.id).sort(), [goal.main, goal.leadership]);
  assert.deepEqual(remaining.observations, []);
  assert.deepEqual(await read(staffObservationViews()), []);
});
