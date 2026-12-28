import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { individualTrainingImport } from "../scripts/lib/individual-training-import.mjs";
import { syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

test("NCC library import is atomic, version checked and replay-safe after a staff edit", async t => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = async query => (await db.pg.sql(db.source, query)).trim();
  const key = "football-session-exercise-library-v1";
  const before = '[{"id":"other","title":"Existing practice","versions":[{"title":"Old"}]}]';
  const initial = { revision: 4, valueHash: createHash("sha256").update(before).digest("hex"), now: "2026-12-11T00:00:00Z" };
  const apply = individualTrainingImport(initial);
  const write = (key, value, policy) => sql(`select applied from public.write_platform_app_state_record(
    'global','${key}','exercise-library','${policy}',0,4,'${value}',false,'test',
    encode(sha256(convert_to('${value}','UTF8')),'hex'));`);
  await write(key, before, "append-preserve-newer");
  const rows = () => sql(`select string_agg(revision::text || '/' || jsonb_array_length(value::jsonb),',' order by state_key)
    from public.platform_app_state_records where organization_id='global' and module_id='exercise-library'`);
  await assert.rejects(sql(individualTrainingImport({ ...initial, revision: 3 })));
  assert.equal(await rows(), "4/1");
  await sql(apply);
  assert.equal(await rows(), "1/1,5/21");
  const read = () => sql(`select value from public.platform_app_state_records where state_key='${key}'`);
  assert.deepEqual(JSON.parse(await read())[0], JSON.parse(before)[0]);
  await sql(`update public.platform_app_state_records set value=replace(value, 'Take the Ball Cleanly', 'New coaching title'),
    value_hash=encode(sha256(convert_to(replace(value, 'Take the Ball Cleanly', 'New coaching title'),'UTF8')),'hex'),
    revision=6 where state_key='${key}'`);
  await sql(apply);
  assert.match(await read(), /New coaching title/);
  assert.equal(await rows(), "1/1,6/21");
});
