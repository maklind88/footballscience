import { test } from "node:test";
import assert from "node:assert/strict";
import { templateTargets } from "../src/modules/performance/performance-reuse.mjs";
import { weekSample } from "../src/modules/performance/performance-week-sheet.mjs";
import { isReportingPlayer,selectPerformanceSquadPlayers } from "../src/modules/performance/performance-squad-roster.mjs";
import { readActions,actionMessage,showBriefing } from "../src/modules/performance/performance-coach-actions.mjs";

test("reporting roster separates sandbox from portal eligibility without fuzzy matches",()=>{
  const roster=selectPerformanceSquadPlayers({players:[
    {name:" Test  Spelare ",id:"1"},{name:"Test Spelare Jr",id:"2"},
    {name:"Disabled",id:"3",countsInSquad:false},{name:"Flag",id:"4",isTestPlayer:true}]});
  assert.deepEqual(roster.map(p=>p.id),["1","2","4"]);
  assert.deepEqual(roster.filter(isReportingPlayer).map(p=>p.id),["2"]);
});

test("week sample averages individual totals with real zeros, partial and empty coverage",()=>{
  const roster=[{id:1},{id:2},{id:3}];
  const sessions=[{id:0},{id:1},{id:2}];
  const rows={1:[10,10],2:[0],3:[]};
  assert.deepEqual(weekSample(roster,sessions,(p,a)=>rows[p][a]),{n:2,full:0,sessions:2,mean:10});
  assert.deepEqual(weekSample(roster,[],()=>0),{n:0,full:0,sessions:0,mean:null});
  assert.deepEqual(weekSample(roster,sessions,()=>0),{n:3,full:3,sessions:3,mean:0});
  const players=Array.from({length:100},(_,id)=>({id}));
  for (let week=0;week<52;week++) {
    assert.equal(weekSample(players,sessions,(id,a)=>id+a+week).mean,3*(50.5+week));
  }
});

test("briefing actions round trip with legacy notes, multiple leads and safe text",()=>{
  const message="Open: timing\nKeep session short.";
  assert.equal(actionMessage(readActions(message)),message);
  const tasks=["Performance lead","Head coach"].map((owner,i)=>({
    title:"Review <img> "+i,due:"2027-01-10",owner,status:i?"Done":"In progress"}));
  const text=actionMessage({message,tasks});
  assert.deepEqual(readActions(text),{message,tasks});
  assert.doesNotMatch(showBriefing(text,t=>t.replaceAll("<","&lt;")),/<img>/);
});
test("session templates require matching IDs in both weeks and ignore conflicting targets",()=>{
  const source={id:"a",date:"2026-11-25"};
  const row={kind:"plan",activityId:"a",subjectKey:"player:1",targets:{distance:0}};
  const ids=new Set(["1","2"]);
  const data={week:"2026-11-23",canEdit:true,records:[row,{...row,subjectKey:"player:2"},{...row,subjectKey:"player:3"}],
    planningSources:{activityIds:["a"],playerIds:["1","3"]}};
  assert.deepEqual([...templateTargets(data,source,ids)], [["1",{distance:0}]]);
  assert.equal(templateTargets({...data,canEdit:false},source,ids).size,0);
  assert.equal(templateTargets({...data,week:"2026-11-16"},source,ids).size,0);
  data.records.push(row);
  assert.equal(templateTargets(data,source,ids).get("1"),null);
});
