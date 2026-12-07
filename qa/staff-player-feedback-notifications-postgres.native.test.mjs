import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrations = [
  "20260613000100_video_analysis_metadata_foundation.sql",
  "20260614163504_idp_player_development_system.sql",
  "20260702124301_chat_web_push_notifications.sql",
  "20260825181453_leaderboard_foundation.sql",
  "20261126224301_performance_player_checkins.sql",
  "20261129211251_player_account_requests.sql",
  "20261130032004_player_account_onboarding.sql",
  "20261201144444_player_idp_feedback.sql",
  "20261201163733_staff_player_feedback_notifications.sql",
  "20261207181929_idp_feedback_assigned_coach_push.sql",
];

const optIn = (user, org, team, subscription, enabled = "null") =>
  `select public.staff_player_feedback_push_preference('${id(user)}','${id(org)}','${id(team)}','${id(subscription)}',${enabled})`;
const save = (user, feedback) =>
  `select public.submit_player_idp_feedback('${id(user)}','player-one','${id(feedback)}','Synthetic feedback')`;
const claim = "select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.claim_staff_player_feedback_push(20) c";
const target = ({ id, lease_token }) => `select public.read_staff_player_feedback_push_target('${id}', '${lease_token}')`;
const finish = ({ id, lease_token }, outcome) => `select public.finish_staff_player_feedback_push('${id}', '${lease_token}', '${outcome}')`;

test("Staff feedback jobs deliver only to the assigned IDP coach's eligible devices", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const query = async (statement) => (await sql(`set role service_role; ${statement};`)).trim();
  await sql(`alter table auth.users add column email text, add column email_confirmed_at timestamptz,
    add column deleted_at timestamptz, add column banned_until timestamptz,
    add column raw_app_meta_data jsonb, add column is_sso_user boolean;`);
  for (const migration of migrations) {
    await sql(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  await sql(`
    grant select on public.platform_organizations to service_role;
    update public.platform_organizations set metadata = '{"legacyOrganization":"football-science-live"}';
    update public.platform_teams set metadata = '{"legacyTeamId":"team-north-carolina-courage"}'
      where id in ('${id(301)}', '${id(302)}');
    insert into auth.users (id, email_confirmed_at, raw_app_meta_data)
    values ('${id(4)}', now(), '{"role":"guest"}'), ('${id(5)}', now(), '{"role":"guest"}');
    insert into public.performance_player_accounts (organization_id, team_id, player_id, user_id, linked_by)
    values ('${id(101)}','${id(301)}','player-one','${id(4)}','${id(1)}'),
      ('${id(102)}','${id(302)}','player-one','${id(5)}','${id(2)}');
    insert into public.platform_memberships (organization_id, team_id, user_id, role, scope)
    values ('${id(101)}','${id(301)}','${id(2)}','coach','team');
    insert into public.idp_profiles (organization_id, team_id, player_id, primary_owner_id)
    values ('club-ncc','team-ncc-first','player-one','${id(1)}');

    insert into public.chat_organizations (id, slug, name) values ('${id(800)}','fixture-chat','Synthetic Chat');
    insert into public.chat_push_subscriptions (id, organization_id, user_id, endpoint, endpoint_hash, p256dh_key, auth_key)
    values ('${id(801)}','${id(800)}','${id(1)}','https://push.example.test/one',repeat('a',64),repeat('x',16),repeat('y',8)),
      ('${id(802)}','${id(800)}','${id(2)}','https://push.example.test/two',repeat('b',64),repeat('x',16),repeat('y',8)),
      ('${id(803)}','${id(800)}','${id(3)}','https://push.example.test/three',repeat('c',64),repeat('x',16),repeat('y',8)),
      ('${id(804)}','${id(800)}','${id(1)}','https://push.example.test/one-other-device',repeat('d',64),repeat('x',16),repeat('y',8));
  `);

  for (const role of ["anon", "authenticated"]) {
    for (const statement of [claim, optIn(1, 101, 301, 801, "true"),
      `select app_private.staff_is_assigned_idp_feedback_coach('${id(1)}','${id(101)}','${id(301)}','player-one')`,
      target({ id: id(801), lease_token: id(810) }), "select * from app_private.staff_feedback_push_deliveries"]) {
      assert.equal(await statementOutcome(db, statement, { role, jwt: { sub: id(1) } }), "42501");
    }
  }
  assert.equal(await query(optIn(1, 101, 301, 802, "true")), "");
  assert.equal(await query(optIn(1, 102, 302, 801, "true")), "");
  assert.equal(await query(optIn(3, 101, 301, 803, "true")), "");
  assert.equal(JSON.parse(await query(save(4, 900))).state, "saved");
  assert.equal(await query(optIn(1, 101, 301, 801)), "f");
  assert.equal(await query(optIn(1, 101, 301, 801, "true")), "t");
  assert.equal(await query(optIn(1, 101, 301, 804, "true")), "t");
  assert.equal(await query(optIn(2, 101, 301, 802, "true")), "t");
  assert.equal(await query(optIn(2, 102, 302, 802, "true")), "t");
  assert.deepEqual(JSON.parse(await query(claim)), []);

  const receipt = JSON.parse(await query(save(4, 901)));
  assert.equal(receipt.state, "saved");
  assert.deepEqual(JSON.parse(await query(save(4, 901))), receipt);
  assert.equal(JSON.parse(await query(save(5, 901))).state, "saved");
  assert.equal(await query(optIn(1, 101, 301, 801, "true")), "t", "re-registering preserves the original opt-in boundary");
  assert.deepEqual(JSON.parse(await query(claim)), [], "two matching platform scopes cannot authorize delivery");

  const updateOwner = (owner) => sql(`
    update public.idp_profiles set primary_owner_id = ${owner == null ? "null" : `'${id(owner)}'`}
    where organization_id = 'club-ncc' and team_id = 'team-ncc-first' and player_id = 'player-one';`);
  await sql(`update public.platform_teams set metadata = '{}' where id = '${id(302)}';`);
  assert.equal(await query(`select app_private.staff_is_assigned_idp_feedback_coach('${id(1)}','${id(102)}','${id(302)}','player-one')`), "f");
  await updateOwner(null);
  assert.deepEqual(JSON.parse(await query(claim)), [], "feedback for a player without an assigned coach stays in IDP");
  await updateOwner(1);

  const simultaneous = (await Promise.all([query(claim), query(claim)])).flatMap(JSON.parse);
  assert.equal(simultaneous.length, 2);
  const matches = await Promise.all(simultaneous.map(async (lease) => ({ lease, target: JSON.parse(await query(target(lease))) })));
  assert.deepEqual(matches.map(({ target }) => target.endpoint).sort(), ["https://push.example.test/one", "https://push.example.test/one-other-device"]);
  assert.ok(matches.every(({ target }) => Object.keys(target).sort().join(",") === "endpoint,keys"));
  assert.deepEqual(JSON.parse(await query(claim)), []);

  const first = matches.find(({ target }) => target.endpoint.endsWith("/one")).lease;
  const second = matches.find(({ target }) => target.endpoint.endsWith("/one-other-device")).lease;
  await updateOwner(2);
  assert.equal(await query(target(first)), "", "the former coach's lease cannot send after a transfer");
  const [transferred] = JSON.parse(await query(claim));
  assert.equal(JSON.parse(await query(target(transferred))).endpoint, "https://push.example.test/two");
  assert.equal(await query(finish(transferred, "sent")), "t");
  await updateOwner(1);
  await sql(`update public.platform_memberships set status='paused' where user_id='${id(1)}';`);
  assert.equal(await query(target(first)), "", "access revoked after claiming must prevent delivery");
  await sql(`update public.platform_memberships set status='active' where user_id='${id(1)}';`);
  assert.equal(await query(finish(first, "skipped")), "t");
  assert.equal(await query(finish(second, "retry")), "t");
  assert.equal(await query(target(second)), "", "settled lease is immediately retired");
  assert.deepEqual(JSON.parse(await query(claim)), [], "retry waits for the next attempt time");
  await sql(`update app_private.staff_feedback_push_deliveries set next_attempt_at=now()-interval '1 second' where id='${second.id}';`);
  const [retry] = JSON.parse(await query(claim));
  assert.equal(retry.id, second.id);
  assert.notEqual(retry.lease_token, second.lease_token);
  assert.equal(await query(finish(second, "sent")), "f", "stale worker cannot settle a renewed lease");
  assert.equal(await query(finish(retry, "sent")), "t");
  assert.deepEqual(JSON.parse(await query(claim)), []);
  assert.deepEqual(JSON.parse(await query(save(4, 901))), receipt, "dispatch never changes the Player receipt");

  await updateOwner(2);
  assert.equal(await query(optIn(2, 101, 301, 802, "false")), "f");
  assert.equal(JSON.parse(await query(save(4, 902))).state, "saved");
  assert.deepEqual(JSON.parse(await query(claim)), [], "disabled devices receive no new activity");
  assert.equal(await query(optIn(2, 101, 301, 802, "true")), "t");
  assert.deepEqual(JSON.parse(await query(claim)), [], "re-enabled devices are not sent activity from the opt-out period");
});
