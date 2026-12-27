import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { id, syntheticPostgres, asActor } from "./helpers/relations-permissions-postgres.mjs";
import { externalIdentities, reviewExternalNames } from "../src/modules/performance/performance-external-identities.mjs";

const roster = [{id:"p1",name:"Sam Other"},{id:"p2",name:"Jules Example"}];
const players = new Set(roster.map(p=>p.id));
const a = { playerId:"p1", name:"Sam Ex", aliases:["Sám Other","Sam Other"], retired:false };
const b = { playerId:"p2", name:"Jay Example", aliases:[], retired:true };
const rows = [a,b];

test("Whistle names use explicit links, NFC, whitespace and case, never guess from accents or Squad",()=>{
  const result = reviewExternalNames(rows,roster,[" Sa\u0301m   OTHER ","Jay Example","Jules Example","Sâm Other"]);
  assert.deepEqual(result,[{index:0,playerId:"p1",via:"alias"},{index:1,reason:"historical"},
    {index:2,reason:"unmatched"},{index:3,reason:"unmatched"}]);
  assert.deepEqual(reviewExternalNames(rows,roster,["Sam Ex","Sam Other"]).map(r=>r.reason),["duplicate","duplicate"]);
  assert.equal(reviewExternalNames(rows,[...roster,{id:"p3",name:"Sam Ex"}],["Sam Ex"])[0].reason,"conflict");
  assert.deepEqual(externalIdentities([b,a],players,roster),rows);
  for(const extra of [{name:" "},{aliases:["SAM ex"]},{aliases:["Jules Example"]},{aliases:["Jay example"]},
    {name:"<svg>"},{name:22},{retired:0},{playerId:"former"},{athleteId:"123"},{aliases:["a|b"]},
    {aliases:["A\nB"]},{name:"a".repeat(121)},{aliases:Array(13).fill("Alt")}])
    assert.throws(()=>externalIdentities([{...a,...extra},b],players,roster));
});

test("Whistle DB is private, separate by team and source, append-only and collision safe",async t=>{
  const db=await syntheticPostgres();
  t.after(()=>db.close());
  const sql=q=>db.pg.sql(db.source,q);
  const dir=new URL("../supabase/migrations/",import.meta.url);
  for (const file of ["20260825181453_leaderboard_foundation.sql",readdirSync(dir).find(f=>f.endsWith("_performance_gps_identities.sql"))])
    await sql(readFileSync(new URL(file,dir),"utf8"));
  await sql("grant select on public.platform_organizations,public.platform_teams,public.platform_memberships to service_role; update public.platform_memberships set role='performance' where user_id='"+id(1)+"';");
  const query=(version,items)=>"select public.performance_gps_identities('"+id(1)+"','"+id(101)+"','"+id(301)+"','whistle'"+
    (version===undefined?"":","+version+",'"+JSON.stringify(items)+"'::jsonb")+")";
  const run=async q=>JSON.parse(await sql("set role service_role; "+q+";"));
  await assert.rejects(asActor(db,query()));
  await assert.rejects(asActor(db,"select * from app_private.performance_gps_identities"));
  await assert.rejects(run(query().replace(id(301),id(302))));
  await assert.rejects(run(query().replace(id(1),id(2))));
  await assert.rejects(run(query().replace("whistle","statsports")));
  assert.deepEqual((await run(query())).items,[]);
  assert.deepEqual((await run(query(0,rows))).items,rows);
  assert.equal((await run(query(0,rows))).revision,1);
  await assert.rejects(run(query(0,[])));
  for(const bad of [{name:"sam ex"},{aliases:["SAM  EX"]},{aliases:["Sa\u0301m Other"]},
    {retired:"true"},{aliases:[5]},{playerId:"p1"},{deviceId:"09"}])
    await assert.rejects(run(query(1,[a,{...b,...bad}])));
  assert.equal((await run(query(1,[b]))).revision,2);
  await assert.rejects(sql("set role service_role; update app_private.performance_gps_identities set revision=3;"));
  assert.equal((await sql("select count(*) from app_private.performance_gps_identities;")).trim(),"2");
});
