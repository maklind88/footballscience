import test from "node:test";
import assert from "node:assert/strict";
import { createPerformancePlatformAdapter } from "../src/modules/performance/performance-platform-adapter.mjs";
import { renderAgenda } from "../src/modules/performance/performance-overview-agenda.mjs";
import { summarizePlannedRange } from "../src/modules/performance/performance-overview.mjs";
import { validSchedule } from "../src/modules/performance/performance-schedule-source.mjs";
import { selectPerformanceSquadPlayers } from "../src/modules/performance/performance-squad-roster.mjs";
import { averageLoad, loadMetrics, summarizeSquadWeek } from "../src/modules/performance/performance-load-plan.mjs";
import { createWeekGps } from "../src/modules/performance/performance-week-gps.mjs";
import { createSessionComparison } from "../src/modules/performance/performance-session-review-data.mjs";
import { renderComparisonTable } from "../src/modules/performance/performance-session-comparison.mjs";
import { staffComparison } from "../src/modules/performance/performance-internal-load.mjs";
import own from "../api/_lib/performance-own-week.js";

const day = "2026-11-24";

test("Analysis keeps cancelled and detached plans outside scheduled minutes and counts each day once", () => {
  const events = [
    { id:"pitch", type:"training", date:day },
    { id:"gym", type:"training", date:day },
    { id:"rest", type:"recovery", date:"2026-11-23" },
    { id:"window", type:"training", title:"FIFA Window", date:"2026-11-22" },
    { id:"cancel", type:"training", date:"2026-11-22", cancelled:true },
    { id:"next", type:"match", date:"2026-11-30" },
  ];
  const plan = { blocks: [{ minutes: 30 }] };
  const summary = summarizePlannedRange({ date:day, range:"7", events, sessions:{
    [day]:plan, "2026-11-23":plan, "2026-11-22":plan,
  } });
  assert.equal(summary.minutes, 60);
  assert.equal(summary.scheduled.length, 3);
  assert.equal(summary.next.id, "next");
  assert.deepEqual(summary.detached.map(row => row.date), ["2026-11-22"]);
});
const players = ["a","b","c"].map((id,i)=>({id,name:id,roleGroup:i === 2 ? "Forward" : "Midfielder"}));
const activity = { date:day, id:"pass",type:"training" };

test("owner filters agree across moves, duplicate IDs, dates, archives and roster changes",()=>{
  for (let i=1; i<=30; i++) {
    const id = "changed"+i;
    const row = {...activity,id};
    const invalid = [[row,{...row,date:"2026-11-30"}],[{...row,archivedAt:day}],[{...row,deletedAt:day}],
      [{...row,date:"2026-02-29"}],[{...row,date:"2026-12-02"}]][i%5];
    assert.deepEqual(validSchedule([activity,...invalid],"2026-11-23","2026-11-30"),[activity]);
    assert.deepEqual(selectPerformanceSquadPlayers({players:[...players,{id,rosterType:"academy"}],
      removedPlayerIds:["b"],deletedPlayerIds:["a"]}),[players[2]]);
  }
  assert.equal(validSchedule([{...activity,date:"2028-02-29"}]).length,1);
});

test("Overview excludes unconfirmed, deleted and archived schedule rows before choosing upcoming dates", () => {
  const events = [
    { ...activity, id:"unconfirmed", date:"2026-11-25", title:"Not linked" },
    { ...activity, id:"deleted", date:"2026-11-30", deletedAt:day, title:"Deleted" },
    { ...activity, id:"archived", date:"2026-12-01", archivedAt:day, title:"Archived" },
    { ...activity, id:"match", date:"2026-12-03", type:"match", title:"Cup" },
  ];
  const read = canRead => createPerformancePlatformAdapter({
    canRead, getSchedule: () => ({ events }), getUniqueEvents: rows => rows,
  }).read(day);
  const canRead = name => name === "schedule";
  const context = { canRead, sources: read(canRead), date:day, escape: String,
    planning: { days:[{ date:"2026-11-29", activities:[] }] } };
  const output = renderAgenda(context);
  assert.match(output, /Cup/);
  assert.doesNotMatch(output, /Not linked|Deleted|Archived/);
  assert.equal(renderAgenda({ ...context, canRead: () => false }), "");
  assert.equal(renderAgenda({ ...context, sources: { ...context.sources, events:[] } }), "");
});

test("weekly average follows individual changes, explicit zero and missing targets across two matches",()=>{
  for (let i=0; i<20; i++) {
    const meetings = Array.from({length:i%3},(_,n)=>({id:"m"+n,type:"match"}));
    const activities = [activity,{id:"pm",type:"recovery"},...meetings];
    const get = (p,s) => s.startsWith("m") ? {distance:8000} : p==="c" ? {} :
      p==="b" ? {distance:0} : s==="pm" ? {distance:500} : {distance:i*100,hsr:i*5,sprint:0};
    const summary = summarizeSquadWeek(players,activities,get);
    assert.equal(averageLoad(summary.training.distance),250+i*50);
    assert.equal(summary.training.distance.count,2);
    assert.equal(averageLoad(summary.training.hsr),i*5);
    assert.equal(averageLoad(summary.training.sprint),0);
    assert.equal(averageLoad(summary.matches.distance),meetings.length ? meetings.length*8000 : null);
  }
});

test("30 measured passes agree on paired distance, held zones, time-normalised group and team means",()=>{
  for (let i=1; i<=30; i++) {
    const record = (playerId,distance,time) => ({playerId,activityId:activity.id,metrics:{distance,hsr:321,sprint:120},
      comparable:["distance","sprint"],sessionDurationMinutes:time});
    const rows = [record("a",6000+i*60,60),record("b",3000+i*30,30),record("c",1250,undefined)];
    const gps = createWeekGps({status:"ready",rows});
    const get = id => id==="a" ? {distance:6000,hsr:200} : {};
    const [distance,held] = loadMetrics.map(m=>createSessionComparison(players,activity.id,m,get,gps));
    assert.equal(distance.count,1);
    assert.equal(distance.actual-distance.plan,i*60);
    assert.equal(held.count,0);
    assert.equal(held.rows[0].actual,undefined);
    const html = renderComparisonTable({review:{activity},players,selected:players[0],gps,escape:String});
    const rate = html.split("Distance rate")[1].split("</tr>")[0];
    for (const label of ["Midfielders","Squad avg"]) {
      assert.ok(rate.includes('data-pr-group="'+label+'"><strong>'+(100+i)+'</strong>'));
    }
    assert.ok(rate.includes('2 / 3'));
    assert.ok(!html.includes(">321<"));
  }
});

test("conflicting summaries never become an outcome or an sRPE",()=>{
  const row = {playerId:"a",activityId:"pass",date:day,metrics:{distance:3700},comparable:["distance"],minutes:35};
  const gps = createWeekGps({status:"ready",rows:[row,row]});
  assert.equal(gps.getActual("a","pass"),undefined);
  const staff = staffComparison(activity,{rpe:[{...row,rating:7}]},{phase:"ready",rows:[row,row]});
  assert.equal(staff.read("a").srpe,null);
});

test("FS Player receives only its own targets and comparable outcomes on the requested Schedule snapshot",async()=>{
  const scope = new Map([[activity.id,activity]]);
  const request = data=>own.ownWeek(async()=>data,"account","a","2026-11-23",scope);
  const row = {playerId:"a",activityId:"pass",metrics:{distance:0,hsr:321,sprint:7},comparable:["distance","sprint"]};
  const data = {playerId:"a",plans:[{activityId:"pass",distance:5000,hsr:0,extra:44}],gps:[row,{...row,playerId:"b"}]};
  const [result] = await request(data);
  assert.deepEqual(result.targets,{distance:5000,hsr:0});
  assert.deepEqual(result.actual,{distance:0,sprint:7});
  assert.deepEqual(result.held,["hsr"]);
  assert.equal(await request({...data,playerId:"b"}),null);
  assert.deepEqual(await request({...data,plans:[],gps:[row,row]}),[]);
});
