import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { id, syntheticPostgres, asActor } from "./helpers/relations-permissions-postgres.mjs";
import { parseAssignmentCsv, assignmentRows, deviceTemplate, reviewSessionDevices } from "../src/modules/performance/performance-gps-devices.mjs";

const players = new Set(["p1","p2"]);
const defaults = [{ playerId: "p1", deviceId: "0001", athleteId: "a1" }, { playerId: "p2", deviceId: "0002", athleteId: "a2" }];
test("GPS devices CSV preserves leading zeroes and athlete IDs, never matches names, ignores blanks, rejects ambiguous data", () => {
  const template = deviceTemplate([{ id: "p1", name: '=1+2' }, {id:"p2",name:'Doe, "Sam"'}], defaults);
  assert.ok(template.includes("'=1+2"));
  assert.deepEqual(parseAssignmentCsv(template,players,[]),defaults);
  assert.deepEqual(parseAssignmentCsv("playerId,deviceId\np1,\np2,0003", players, defaults)[1], {...defaults[1],deviceId:"0003"});
  for (const raw of ["playerId,deviceId\np1,a\np2,A","playerId,deviceId\np1,a\np1,b","playerId,deviceId\np1,0002",
    "playerId,deviceId\narchived,123","playerId,deviceId,athleteId\np1,0003,a2","player,deviceId\nSam,12",
    "playerId,deviceId,distance\np1,aaa,120","playerId,deviceId\np1,=formula","[{}]"])
    assert.throws(() => parseAssignmentCsv(raw,players,defaults));
  assert.throws(() => assignmentRows([{ playerId:"p1",deviceId:42 }],players));
});
test("GPS devices require explicit session evidence for a pod, preserve swaps, quarantine duplicate or conflicting provider observations", () => {
  const run = (observations, session = []) => reviewSessionDevices({players, defaults, session, observations});
  const swapped = [{...defaults[0],deviceId:"0002"},{...defaults[1],deviceId:"0001"}];
  assert.equal(run([{deviceId:"0001"}])[0].reason,"unmatched");
  assert.equal(run([{athleteId:"a1"}])[0].playerId,"p1");
  assert.equal(run([{athleteId:"a1",deviceId:"0002"}])[0].reason,"confirm-swap");
  assert.equal(run([{athleteId:"a2",deviceId:"0002"}],swapped)[0].reason,"conflict");
  assert.deepEqual(run([{deviceId:"0001"},{athleteId:"a1",deviceId:"0002"}],swapped).map(r=>r.playerId),["p2","p1"]);
  assert.deepEqual(run([{athleteId:"a1"},{athleteId:"a1"}]).map(r=>r.reason),["duplicate","duplicate"]);
  assert.deepEqual(run([{deviceId:"0001"},{deviceId:"0001"}],swapped).map(r=>r.reason),["duplicate","duplicate"]);
  assert.equal(run([{athleteId:"unknown",deviceId:"0001"}],defaults)[0].reason,"conflict");
});

test("GPS devices database keeps dated snapshots independent, denies direct reads and prevents stale saves", async t => {
  const db = await syntheticPostgres();
  t.after(() => db.close());
  const sql = q => db.pg.sql(db.source,q);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const migration = readdirSync(dir).find(name=>name.endsWith("_performance_gps_device_assignments.sql"));
  for (const file of ["20260825181453_leaderboard_foundation.sql",migration])
    await sql(readFileSync(new URL(file,dir),"utf8"));
  await sql("grant select on public.platform_organizations,public.platform_teams,public.platform_memberships to service_role; update public.platform_memberships set role='performance' where user_id='"+id(1)+"';");
  const session = "'act-1','2026-11-25'";
  const query = (base, rows, target="'',null", actor=1) => "select public.performance_gps_devices('"+id(actor)+"','"+id(101)+"','"+id(301)+"','statsports',"+target+
    (base===undefined?"":","+base+",'"+JSON.stringify(rows)+"'::jsonb,'private csv'")+")";
  const run = async q => JSON.parse(await sql("set role service_role; "+q+";"));
  await assert.rejects(asActor(db,query()));
  await assert.rejects(asActor(db,"select * from app_private.performance_gps_device_assignments"));
  await assert.rejects(run(query(undefined,undefined,session,2)));
  await assert.rejects(run(query().replace(id(301),id(302))));
  assert.equal((await run(query())).revision,0);
  assert.equal((await run(query(0,defaults))).revision,1);
  assert.equal((await run(query(0,defaults))).changed,false);
  await assert.rejects(run(query(0,[])));
  await assert.rejects(run(query(1,[defaults[0],{...defaults[1],deviceId:"0001"}])));
  assert.equal((await run(query(0,[defaults[0]],session))).revision,1);
  assert.equal((await run(query(1,[]))).revision,2);
  assert.deepEqual((await run(query())).items,[]);
  const saved = await run(query(undefined,undefined,session));
  assert.deepEqual(saved.items,[defaults[0]]);
  assert.ok(!JSON.stringify(saved).includes("private csv"));
  await assert.rejects(run(query(undefined,undefined,session.replace("11-25","11-26"))));
  const athleteOnly = defaults.map(d=>({...d,deviceId:""}));
  assert.deepEqual((await run(query(2,athleteOnly).replace("'private csv'","null"))).items,athleteOnly);
  await assert.rejects(run(query(3,[{playerId:"p1",deviceId:""}])));
  assert.equal((await sql("select count(*) from app_private.performance_gps_device_assignments where raw_csv='private csv';")).trim(),"3");
});
