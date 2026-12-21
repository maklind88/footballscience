import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { sessionPlannerPlayerBoardColorOptions as palette } from "../src/modules/session-planner/session-planner-options.mjs";
import { createSessionPlannerPlayerInsights } from "../src/modules/session-planner/session-planner-player-insights.mjs";
import { plannerPreview, sessionPlannerImport } from "../src/modules/video-analysis/services/sessionPlannerImport.js";
import { sessionGroups, sessionBoundary, moveSessionClock, withSessionContext } from "../src/modules/video-analysis/services/trainingSession.js";
import { createWorkspaceModuleRuntimeController } from "../src/core/workspace-module-runtime-controller.mjs";
import { getTimelineDurationMs } from "../src/modules/video-analysis/timeline/timeline.service.js";

const { normalizeSetup } = createRequire(import.meta.url)("../api/_lib/video-analysis-training.js");
const date = "2026-06-02";
const state = {canEdit:true, video:{id:"v"}, match:{id:"m",event_type:"training",match_date:date},
  players:[{id:"p1"},{id:"p2"}], timeline:{playheadMs:9000}};
const plan = { palette, trainingCount:1, blocks:[
  {title:"Press", minutes:1, playerBoardColors:{source1:"#1D8BFF", guest:"#ff4f4f", duplicate:"#ffffff",p2:"#22c55e"}},
  {title:"Game", minutes:2, playerBoardColors:{p1:"#ffffff"}},
] };

test("only an unambiguous, complete and unsaved training plan is displayed automatically", async () => {
  const video = {id:crypto.randomUUID()};
  const empty = {revision:0,exercises:[],groups:[]};
  const here = { ...state, video };
  const preview = (changes={}, saved=empty, current=here) => plannerPreview(current, {
    getTrainingPlan:(_,summary)=>summary ? {count:2} : {...plan,...changes},
  },saved);
  const result = await preview();
  expect(normalizeSetup(result.setup,0).exercises).toEqual(result.setup.exercises);
  expect(await preview()).toEqual(result);
  expect(getTimelineDurationMs({...here,plannerPreview:result})).toBe(180000);
  expect(getTimelineDurationMs({...here,plannerPreview:result,canEdit:false})).toBe(1);
  expect(getTimelineDurationMs({...here,plannerPreview:result,video:{id:crypto.randomUUID()}})).toBe(1);
  expect(getTimelineDurationMs({...here,plannerPreview:result,match:{...state.match,match_date:"2026-07-04"}})).toBe(1);
  expect((await preview({trainingCount:2})).setup).toBeUndefined();
  expect((await preview({blocks:[{title:"Press",minutes:0}]})).setup).toBeUndefined();
  expect((await preview({},empty,{...here,video:{...video,duration_ms:20000}})).setup).toBeUndefined();
  expect((await preview({},{...empty,revision:1})).setup).toBeUndefined();
  expect((await preview({},{...empty,groups:[{playerId:"p1",bib:"Red"}]})).setup).toBeUndefined();
  expect((await preview({},null)).setup).toBeUndefined();
});

test("planned duration is for navigation only, respects measured video, clips, parallel exercises and match scope", () => {
  const video = {id:"v",metadata:{trainingSetup:{exercises:[{endMs:4500000},{endMs:720000}]}}};
  expect(getTimelineDurationMs({...state,video})).toBe(4500000);
  expect(getTimelineDurationMs({...state,video,clips:[{endMs:4600000}]})).toBe(4600000);
  expect(getTimelineDurationMs({...state,video,videoRef:{durationMs:100000}})).toBe(100000);
  expect(getTimelineDurationMs({...state,video:{...video,duration_ms:700000}})).toBe(700000);
  // The training plan must not leak into a match. Its own default is 45 + 15 + 45.
  expect(getTimelineDurationMs({...state,video,match:{id:"m",event_type:"match"}})).toBe(105 * 60000);
  expect(video.duration_ms).toBeUndefined();
});

test("only visible squad colours follow the training date and block, not the open Planner date or stale saved bibs", () => {
  const blocks = Array.from({length:4}, (_,i)=>({
    id:"b"+i, title:"Exercise "+i, label:"Block "+(i+1), minutes:5,
    playerBoardColors:{a:"#fbbf24",b:"#fbbf24",c:"#fbbf24",guest:"#ffffff",former:"#22c55e",blocked:"#ff4f4f"},
  }));
  const local = {sessionPlannerState:{selectedDate:"2026-01-01", sessions:{[date]:{blocks}}}};
  const original = JSON.stringify(local);
  const reads = [];
  const planner = createSessionPlannerPlayerInsights({
    local,
    deps:{
      isTemporaryPlayerProfile:player=>player.id === "guest",
      isMedicalPlayerBlockedBySquadAvailability:player=>player.id === "blocked",
    },
    getSessionPlannerAvailabilityItems:key=>{
      reads.push(key);
      return ["a","b","c","guest","blocked"].map(id=>({
        player:{id}, participation:id==="c"?75:100, record:{private:true},
      }));
    },
  });
  const result = planner.getSessionPlannerVideoBlocks(date);
  expect(reads).toEqual([date]);
  expect(result[2].playerBoardColors).toEqual({a:"#fbbf24",b:"#fbbf24",c:"#fbbf24"});
  expect(result[3]).toEqual({title:"Exercise 3",label:"Block 4",minutes:5,playerBoardColors:{a:"#fbbf24",b:"#fbbf24"}});
  expect(planner.getSessionPlannerVideoBlocks("2026-01-01")).toEqual([]);
  expect(JSON.stringify(local)).toEqual(original);
});

test("the bridge scopes each read to the current staff user and refuses ambiguous or missing player identities", () => {
  let user = {id:"coach", teamId:"team"};
  const runtime = createWorkspaceModuleRuntimeController({
    getCurrentUser:()=>user, canEditVideoAnalysis:()=>true,
    getTrainingPlanForVideo:key=>key === date ? plan : null,
    getPlayerProfilesStateForVideoAnalysis:()=>({players:[
      {id:"p1", medicalPlayerId:"source1", sourceId:"duplicate"}, {id:"p2",sourceId:"duplicate"},
    ]}),
  });
  const context = runtime.getVideoAnalysisContext();
  const snapshot = JSON.stringify(plan);
  const result = sessionPlannerImport(state,context);
  expect(result.skipped).toBe(2);
  expect(result.exercises[0].groups).toEqual([{playerId:"p1",bib:"Blue"},{playerId:"p2",bib:"Green"}]);
  expect(result.exercises[1]).toMatchObject({name:"Game",startMs:60000,endMs:180000});
  result.exercises[0].groups[0].bib = "Red";
  expect(JSON.stringify(plan)).toEqual(snapshot);
  expect(sessionPlannerImport({...state,canEdit:false},context)).toBeNull();
  expect(sessionPlannerImport({...state,match:{...state.match,event_type:"match"}},context)).toBeNull();
  expect(sessionPlannerImport({...state,match:{...state.match,match_date:""}},context)).toBeNull();
  user = {...user,teamId:"other"};
  expect(sessionPlannerImport(state,context)).toBeNull();
});

test("bib history is validated, survives older editors, clears selections on seeks and snapshots tagged players only", () => {
  const exercise = {id:crypto.randomUUID(),name:"Press",pitch:"Pitch 1",startMs:0,endMs:60000,
    groups:palette.map((item,i)=>({playerId:"p"+i,bib:item.label}))};
  const change = {playerId:"p1",atMs:10000,bib:"White"};
  const save = bibChanges=>normalizeSetup({groups:[],exercises:[{...exercise,bibChanges}]},60000);
  for (const invalid of [{atMs:60000},{atMs:-1},{bib:"invalid"},{playerId:""}]) {
    expect(()=>save([{...change,...invalid}])).toThrow();
  }
  expect(()=>save([change,change])).toThrow();
  const setup = save([{...change,atMs:20000,bib:""},change]);
  expect(normalizeSetup({groups:[],exercises:[exercise]},60000,false,setup)).toEqual(setup);
  const active = {...state,video:{id:"v",metadata:{trainingSetup:setup}},playerSelection:{videoId:"v",ids:["p1"]}};
  expect(sessionBoundary(active,9999)).toBe(false);
  const next = moveSessionClock(active,10000);
  expect(next.playerSelection.ids).toEqual([]);
  const bib = ms=>sessionGroups(next,ms).find(g=>g.playerId==="p1")?.bib;
  expect([bib(10000),bib(9999),bib(20000),bib(60000)]).toEqual(["White","Red",undefined,undefined]);
  const clip = {matchId:"m",videoId:"v",startMs:4000,metadata:{taggedAtMs:10000},players:[{player_id:"p1"}]};
  expect(withSessionContext(next,clip).metadata.trainingExercise.groups).toEqual([{playerId:"p1",bib:"White"}]);
});
