import assert from "node:assert/strict";
import { test } from "node:test";
import { applyReviewCommand, wasInSeason, summaryTopics } from "../src/modules/season-review/domain.mjs";
import { carryPlan } from "../src/modules/season-review/carry.mjs";
import { suggestedNextDate } from "../src/modules/season-review/cadence.mjs";

const seasons = [2030, 2031, 2032, 2033].map(y => ({id: String(y), label: String(y),
  startsOn: y + "-01-01", endsOn: y + "-12-31"}));
const document = {seasonId:"2030", text:"# Example\nFirst passage\nSecond passage"};
const base = {actorId:"coach", teamId:"team", clubId:"club", seasons, document, reflections:[], followUps:[]};
const run = (model, cmd) => ({ ...model, ...applyReviewCommand(model, cmd) });
const current = "2031", next = "2032";
const initial = run(base, {type:"activate", seasonId:current, items:[
  {blockIds:["b2"], agreement:"Passing", cadence:"custom", intervalDays:10, dueDate:"2031-01-05", contact:"Assistant"},
  {blockIds:["b3"], agreement:"Spacing", cadence:"matches-5"},
]});
const [a,b] = initial.followUps;
const visit = {type:"checkin", id:a.id, date:a.dueDate, decision:"keep", nextDate:"2031-01-15",
  action:"Small area", effect:"More touches", rationale:"Shorter queues", nextFocus:"Involvement"};
const plan = (model, id=current) => carryPlan(model, id).candidates;
const save = (items, overrides={}) => ({type:"carry", confirmed:true, seasonId:current, nextSeasonId:next, items, ...overrides});
const calendar = {key:"follow/"+a.id, cadence:"monthly", dueDate:"2032-01-31"};
const match = {key:"follow/"+b.id, cadence:"matches-5", firstMatch:5, dueDate:""};

test("A check-in can explicitly save one of six topics and text, independently of its decision", () => {
  assert.equal(summaryTopics.length, 6);
  assert.equal(run(initial, visit).followUps[0].history[0].summary, undefined);
  for (const topic of summaryTopics) {
    const changed = run(initial, {...visit, summary:{topic, text:"  Personal takeaway  ", actorId:"injected"}});
    const entry = changed.followUps[0].history[0];
    assert.deepEqual(entry.summary,{topic, text:"Personal takeaway"});
    assert.equal(entry.decision,"keep");
    assert.equal(changed.reflections.length,0);
  }
  for (const summary of [null, {}, [], "Keep", {topic:"Decide",text:"x"}, {topic:"Start",text:"  "},
    {topic:"Keep",text:"x".repeat(2001)}, {topic:"Next season",text:"x\0x"}]) {
    assert.throws(() => run(initial,{...visit, summary}),{status:400});
  }
});

test("Calendar rebooking preserves the check-in history and cadence without inventing a conversation", () => {
  const model = run(initial,visit);
  const before = structuredClone(model);
  const move = {type:"rebook",id:a.id,seasonId:current,nextDate:"2031-01-11",history:[],decision:"close"};
  const [entry] = run(model,move).followUps;
  assert.deepEqual(entry.history, model.followUps[0].history);
  assert.equal(entry.status,"open");
  assert.equal(entry.intervalDays,10);
  assert.equal(entry.reschedules[0].scheduledFor,visit.nextDate);
  assert.equal(suggestedNextDate(entry,entry.dueDate,seasons[1]),"2031-01-21");
  for (const changed of [{nextDate:visit.nextDate},{nextDate:"2031-02-29"},{nextDate:"2032-01-01"},
    {nextSeasonId:next},{nextDate:visit.date},{nextDate:"2031-01-04"},{id:b.id},{seasonId:"2030"},{id:"unknown"}]) {
    assert.throws(() => run(model,{...move,...changed}));
  }
  assert.deepEqual(model,before);
});

test("Open plans stay in one thread, with new schedule and original dates and matches retained", () => {
  const saved = run(run(initial, visit), {type:"checkin", id:b.id, date:"2031-04-30", decision:"adjust",action:"Check spacing"});
  const before = structuredClone(saved);
  const moved = run(saved, save([calendar, match]));
  const [first, second] = moved.followUps;
  assert.equal(moved.followUps.length,2);
  assert.deepEqual(moved.document,before.document);
  assert.equal(first.id,a.id);
  assert.equal(first.intervalDays,undefined);
  assert.equal(first.contact,"Assistant");
  assert.deepEqual(first.history,saved.followUps[0].history);
  assert.equal(first.sourceSeasonId,"2030");
  assert.ok(wasInSeason(first,current));
  assert.equal(first.reschedules[0].scheduledFor,"2031-01-15");
  assert.equal(suggestedNextDate(first,first.dueDate,seasons[2]),"2032-02-29");
  assert.equal(second.nextMatch,5);
  assert.equal(second.reschedules[0].scheduledMatch,10);
  assert.equal(second.history[0].scheduledMatch,5);
  assert.equal(second.history[0].seasonId,current);
  assert.equal(plan(moved).length,0);
  assert.equal(plan(moved,next).length,2);
  assert.deepEqual(saved,before);
});

test("Switching scheduling modes does not leave stale match numbers or day intervals", () => {
  const [one,two] = run(initial,save([{...match,key:calendar.key},{...calendar,key:match.key,cadence:""}])).followUps;
  assert.equal(one.nextMatch,5);
  assert.equal(one.dueDate,"");
  assert.equal(one.intervalDays,undefined);
  assert.equal(two.nextMatch,undefined);
  assert.equal(two.cadence,undefined);
  assert.equal(two.dueDate,"2032-01-31");
});

test("Closed decisions start a linked plan. Only chosen notes follow, without replacing the originals", () => {
  const closed = run(initial,{...visit,decision:"close",nextDate:"",summary:{topic:"Next season",text:"Try this again"}});
  const withNote = run(closed,{type:"reflection",seasonId:current,date:"2031-03-10",text:"A third topic",decision:"Keep clips short"});
  const note = withNote.reflections[0];
  const moved = run(withNote,save([calendar, {key:"note/"+note.id, cadence:"", dueDate:"2032-03-04"}]));
  assert.equal(moved.followUps.length,4);
  assert.deepEqual(moved.followUps[0],closed.followUps[0]);
  assert.equal(moved.followUps[0].status,"closed");
  assert.equal(moved.followUps[2].previousFollowId,a.id);
  assert.notEqual(moved.followUps[2].id,a.id);
  assert.deepEqual(moved.followUps[2].history,[]);
  assert.equal(moved.followUps[3].agreement,"Keep clips short");
  assert.equal(moved.followUps[3].reflectionId,note.id);
  assert.deepEqual(plan(moved).map(c=>c.key),[match.key]);
  assert.deepEqual(moved.reflections,withNote.reflections);
});

test("Reject stale, duplicate, ambiguous, out-of-season and unconfirmed selections atomically", () => {
  const before = structuredClone(initial);
  for (const cmd of [save([]),save([calendar,calendar]),save([calendar,{...match,firstMatch:3}]),
    save([calendar,{...match,key:"unknown"}]),save([calendar],{confirmed:false}),save([calendar],{nextSeasonId:"2033"}),
    save([{...calendar,dueDate:"2031-12-31"}]),save([{...calendar,cadence:"custom",intervalDays:0}])]) {
    assert.throws(() => run(initial,cmd));
  }
  assert.deepEqual(initial,before);
  const transferred = run(initial,save([calendar]));
  assert.throws(() => run(transferred,save([calendar])));
  assert.deepEqual(plan({...initial,seasons:[...seasons,{...seasons[2],id:"also-2032"}]}),[]);
  assert.deepEqual(plan({...initial,seasons:seasons.slice(0,2)}),[]);
  assert.deepEqual(plan({...initial,document:{...document,actorId:"other"}}),[]);
  for (const key of ["teamId","clubId","actorId"]) {
    const altered = {...initial,followUps:[{...a,[key]:"other"}]};
    assert.deepEqual(plan(altered),[]);
    assert.throws(() => run(altered,save([calendar])));
  }
  const withNote = run(initial,{type:"reflection",seasonId:current,date:"2031-02-01",text:"Hide this"});
  const archived = run(withNote,{type:"archive", id:withNote.reflections[0].id});
  assert.equal(plan(archived).length,2);
});

test("An existing next-season booking reserves its source without blocking unrelated choices", () => {
  const already = run(initial,{type:"activate",seasonId:next,items:[
    {blockIds:["b2"], agreement:"Already booked",dueDate:"2032-01-08"},
  ]});
  assert.deepEqual(plan(already).map(c=>c.key),[match.key]);
  assert.throws(()=>run(already,save([calendar])));
});
