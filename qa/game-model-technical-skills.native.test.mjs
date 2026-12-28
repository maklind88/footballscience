import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { id, statementOutcome, syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

test("the skill migration is repeatable, preserves coaching choices and prevents direct client writes", async (t) => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = (query) => db.pg.sql(db.source, query);
  const root = new URL("../supabase/migrations/", import.meta.url);
  const apply = (name) => sql(readFileSync(new URL(name, root), "utf8"));
  // The catalogue's composite team FK uses the unique team/organization index.
  await apply("20260825181453_leaderboard_foundation.sql");
  await apply("20261126235940_game_model_team_catalog.sql");
  await apply("20261204004015_game_model_action_links.sql");
  await sql(`insert into public.game_model_items
    (organization_id, team_id, id, kind, sub_phase_id, title, when_text, detail, position_ids, revision, technical_skill_ids)
    values ('${id(101)}','${id(301)}','test-action','individual-action','build-up','Receive','Under pressure',
      'Use the far foot',array['CB'],3,array['directional-first-touch']);`);
  const files = readdirSync(root).filter((name) => name.endsWith("_game_model_skill_overrides.sql"));
  assert.equal(files.length, 1);
  await apply(files[0]);
  const action = "select json_build_array(revision, technical_skill_ids, technical_skills_customized) from public.game_model_items";
  assert.deepEqual(JSON.parse(await sql(action)), [3, ["directional-first-touch"], false]);
  const insert = (org, team, key = "early-cross") => `insert into public.game_model_skill_overrides
    (organization_id,team_id,id,title,category,definition,coaching_points,success_criteria,
      position_ids,quality_ids,variation_ids,revision)
    values ('${id(org)}','${id(team)}','${key}','Early Cross','Crossing & Final Delivery',
      'Deliver early','Strike through it','The runner meets it',array['LB'],array['accuracy'],array['left-foot'],1)`;
  for (const role of ["anon", "authenticated"]) {
    for (const query of [insert(101,301), "select * from public.game_model_skill_overrides"]) {
      assert.equal(await statementOutcome(db, query, { role }), "42501");
    }
  }
  const service = { role: "service_role", jwt: {} };
  await sql(`set role service_role; ${insert(101,301)}; ${insert(102,302)};
    update public.game_model_items set technical_skills_customized=true, technical_skill_ids='{}', revision=4;`);
  await apply(files[0]);
  assert.deepEqual(JSON.parse(await sql(action)), [4, [], true]);
  assert.equal((await sql("select count(*) from public.game_model_skill_overrides")).trim(), "2");
  assert.equal(await statementOutcome(db, insert(101,301,"other-skill"), service), "23505");
  assert.equal(await statementOutcome(db, insert(101,302), service), "23503");
  assert.equal(await statementOutcome(db, "delete from public.game_model_skill_overrides", service), "42501");

  const qualityFiles = readdirSync(root).filter((name) => name.endsWith("_game_model_ball_flight_quality.sql"));
  assert.equal(qualityFiles.length, 1);
  const all = ["pass-weight", "accuracy", "ball-speed", "execution-speed", "consistency", "ball-flight"];
  const update = (array) => `update public.game_model_skill_overrides set quality_ids=${array} where team_id='${id(301)}'`;
  const values = `array['${all.join("','")}']`;
  assert.equal(await statementOutcome(db, update(values), service), "23514");
  await apply(qualityFiles[0]);
  await sql(`set role service_role; ${update(values)};`);
  await apply(qualityFiles[0]);
  const saved = await sql("select json_agg(quality_ids order by team_id) from public.game_model_skill_overrides");
  assert.deepEqual(JSON.parse(saved), [all, ["accuracy"]]);
  assert.equal(await statementOutcome(db, update(`${values} || array['extra']`), service), "23514");
  assert.equal(await statementOutcome(db, update("array['accuracy',null]"), service), "23514");
  assert.equal(await statementOutcome(db, update(values), { role: "authenticated" }), "42501");
});
