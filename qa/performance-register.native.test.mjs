import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { asActor,id,syntheticPostgres } from "./helpers/relations-permissions-postgres.mjs";

test("Source register protects tenant, original, retries, revisions and overlapping intervals",async t=>{
  const db = await syntheticPostgres();
  t.after(()=>db.close());
  const sql = q=>db.pg.sql(db.source,q);
  for (const file of ["20260825181453_leaderboard_foundation.sql","20261224193500_performance_source_register.sql"]) {
    await sql(readFileSync(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  }
  await sql(`grant select on public.platform_organizations,public.platform_teams,public.platform_memberships to service_role;
    update public.platform_memberships set role='performance' where user_id='${id(1)}';`);
  const query = (actor,kind="test",args="")=>`select public.performance_source_register('${id(actor)}','${id(101)}','${id(301)}','2026-11-23','${kind}'${args})`;
  const write = (n,value,row=1)=>query(1,"test",`,${n},'Plate','original ${value}','{}',
    '[{"key":"a","date":"2026-11-25","playerId":"one","row":${row},"value":${value}}]'`);
  const service = q=>asActor(db,q,{role:"service_role",jwt:{}});
  const commit = async q=>JSON.parse(await sql("set role service_role; "+q+";"));
  assert.equal(JSON.parse(await service(query(1))).revision,0);
  await assert.rejects(asActor(db,query(1)));
  await assert.rejects(service(query(2)));
  assert.equal((await commit(write(0,35))).changed,1);
  assert.equal((await commit(write(0,35,4))).changed,0);
  await assert.rejects(commit(write(0,37)));
  assert.equal((await commit(write(1,36))).revision,2);
  const current = JSON.parse(await service(query(1)));
  assert.equal(current.items.length,1);
  assert.equal(current.items[0].value,36);
  assert.ok(!JSON.stringify(current).includes("original"));
  assert.equal((await sql("select raw_utf8 from app_private.performance_source_batches where revision=1;")).trim(),"original 35");
  const log = await commit(query(1,"test",",p_history=>true"));
  assert.deepEqual(log.items.map(r=>[r.value,r.current]),[[36,true],[35,false]]);
  const drill = (n,start)=>query(1,"drill",`,${n},'Intervals','raw','{}',
    '[{"key":"${n}","date":"2026-11-25","playerId":"one","activityId":"s","startSec":${start},"endSec":${start+60}}]'`);
  assert.equal((await commit(drill(0,0))).changed,1);
  await assert.rejects(commit(drill(1,10)));
  assert.equal((await commit(drill(1,60))).revision,2);
  assert.equal((await commit(query(1,"gps"))).items.length,0);
  await sql(`update public.platform_memberships set role='performance' where user_id='${id(2)}';`);
  const second = q => q.replace(id(101),id(102)).replace(id(301),id(302)).replace(id(1),id(2));
  assert.equal((await commit(second(write(0,41)))).items[0].value,41);
  assert.equal((await commit(query(1))).items[0].value,36);
  await assert.rejects(service(query(2)));
  await assert.rejects(service(query(3)));
  await assert.rejects(service(query(1).replace(id(301),id(303))));
});
