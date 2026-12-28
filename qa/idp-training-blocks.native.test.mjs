import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { asActor, id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

const migrations = new URL("../supabase/migrations/", import.meta.url);
const table = "public.idp_training_blocks";
const service = { role: "service_role", jwt: {} };

function insert(player = 1, activity = "morning", date = "2027-01-12") {
  return `insert into ${table}
    (organization_id, team_id, player_id, profile_id, focus_id, activity_id, training_on,
      schedule_version, focus_version, skill_id, exercise_id, exercise_title, planned_minutes,
      status, created_by, updated_by)
    values ('org','team','player-${player}','${id(700 + player)}','${id(710 + player)}',
      '${activity}','${date}','v1',1,'directional-first-touch','receive','Receive and play',10,
      'approved','${id(1)}','${id(1)}')`;
}

test("Scheduled IDP blocks keep staff decisions private, unique and versioned across migration replays", async t => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = query => db.pg.sql(db.source, query);
  const apply = file => sql(readFileSync(new URL(file, migrations), "utf8"));
  const files = readdirSync(migrations).filter(name => name.endsWith("_idp_training_blocks.sql"));
  assert.equal(files.length, 1);
  await apply("20260613000100_video_analysis_metadata_foundation.sql");
  await apply("20260614163504_idp_player_development_system.sql");
  await sql(`
    insert into public.idp_profiles (id, organization_id, team_id, player_id) values
      ('${id(701)}','org','team','player-1'), ('${id(702)}','org','team','player-2');
    insert into public.idp_focuses (id, organization_id, team_id, profile_id, player_id, title, category) values
      ('${id(711)}','org','team','${id(701)}','player-1','First touch','Technical'),
      ('${id(712)}','org','team','${id(702)}','player-2','First touch','Technical');`);
  await apply(files[0]);
  await sql(`set role service_role; ${insert()}; ${insert(2)}; ${insert(1, "afternoon")};`);
  const where = "where player_id = 'player-1' and activity_id = 'morning'";
  const update = patch => `update ${table} set ${patch} ${where}`;
  const remove = `delete from ${table} ${where}`;
  const read = `select json_build_array(row_version,status,actual_minutes,rating,measurement,updated_at >= created_at)
    from ${table} ${where}`;
  const saved = async () => JSON.parse(await asActor(db, read, service));
  assert.deepEqual(await saved(), [1, "approved", null, null, null, true]);
  assert.equal(await statementOutcome(db, insert(), service), "23505");
  assert.equal(await statementOutcome(db, insert(1, "morning", "2027-01-13"), service), "23505");

  await t.test("Direct client access is revoked, and RLS still protects rows under a temporary test grant", async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const query of [read, insert(2, "evening"), update("status='removed'"), remove]) {
        assert.equal(await statementOutcome(db, query, { role }), "42501");
      }
      const before = `grant select, insert on ${table} to ${role};`;
      assert.equal(await asActor(db, `select count(*) from ${table}`, { role, before }), "0");
      assert.equal(await statementOutcome(db, insert(2, "evening"), { role, before }), "42501");
    }
    assert.equal(await statementOutcome(db, remove, service), "42501");
    assert.equal(await statementOutcome(db, remove, { role: "synthetic" }), "P0001");
  });

  await t.test("Untrained rows cannot carry delivery data and completed rows require valid minutes", async () => {
    for (const patch of [
      "actual_minutes=5", "status='missed', rating='Improving'", "status='removed', coaching_note='Not trained'",
      "status='changed', measurement='4/6'", "status='completed'", "status='completed', actual_minutes=0",
      "status='completed', actual_minutes=11", "status='completed', actual_minutes=10, rating='Other'",
      "status='completed', actual_minutes=5, coaching_note=repeat('x',501)",
      "status='completed', actual_minutes=5, measurement=repeat('x',181)",
      "planned_minutes=0", "planned_minutes=121", "focus_version=0", "status='other'", "activity_id=''",
      "schedule_version=''", "skill_id=''", "exercise_id=''", "exercise_title=''",
    ]) assert.equal(await statementOutcome(db, update(patch), service), "23514", patch);
    for (const patch of [
      `focus_id='${id(799)}'`, `profile_id='${id(799)}'`,
      `status='completed', actual_minutes=7, clip_id='${id(799)}'`,
    ]) assert.equal(await statementOutcome(db, update(patch), service), "23503", patch);
    for (const patch of ["status='changed'", "status='removed'", "status='missed'", "status='completed', actual_minutes=10"]) {
      assert.equal(await statementOutcome(db, update(patch), service), "accepted", patch);
    }
  });

  await t.test("The touch trigger controls the version, stale updates miss, and a replay preserves the review", async () => {
    const delivered = "status='completed', actual_minutes=8, rating='Improving', measurement='6/8', row_version=99";
    await sql(`set role service_role; ${update(delivered)} and row_version=1;`);
    assert.deepEqual(await saved(), [2, "completed", 8, "Improving", "6/8", true]);
    const stale = update("actual_minutes=7") + " and row_version=1 returning id";
    assert.equal(await asActor(db, stale, service), "");
    await apply(files[0]);
    assert.equal(await asActor(db, `select count(*) from ${table}`, service), "3");
    assert.deepEqual(await saved(), [2, "completed", 8, "Improving", "6/8", true]);
    assert.equal(await statementOutcome(db, read, { role: "authenticated" }), "42501");
    assert.equal(await statementOutcome(db, insert(), service), "23505");
    await sql(`set role service_role; ${update("actual_minutes=7")} and row_version=2;`);
    assert.deepEqual(await saved(), [3, "completed", 7, "Improving", "6/8", true]);
  });
});
