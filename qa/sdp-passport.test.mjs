import assert from "node:assert/strict";
import test from "node:test";
import { applyCommand } from "../src/modules/sdp/domain.mjs";
import { asPlan } from "../src/modules/sdp/library.mjs";
import { exportSections, inPeriod, passport, passportEntries, periodOptions, seasonSummary } from "../src/modules/sdp/passport.mjs";
import { selectStaff } from "../src/modules/sdp/selectors.mjs";

const before = "2026-07-31", first = "2026-08-01", last = "2027-05-31", after = "2027-06-01";
const season = { id: "season", label: "2026 & 2027", startsOn: first, endsOn: last };

function fixture(document) {
  const model = selectStaff({
    actorId: "manager", seasons: [season],
    staff: [{ id: "coach", name: "QA <Assistant>", role: "Coach", canManage: true }],
    plans: { coach: asPlan(document) },
    privateNotes: { coach: { notes: [
      { kind: "preparation", body: "PRIVATE conversation draft" },
      { kind: "reflection", body: "PRIVATE leadership reflection" },
    ] } },
  }, last);
  return { model, row: model.managed[0] };
}

test("Passport keeps the starting point recorded when the focus was created, even after edits", () => {
  const area = {
    type: "area", slot: "primary", name: "Question timing", status: "Identified",
    startDate: first, reviewDate: last, current: "Answers immediately", desired: "Wait for a player",
  };
  const initial = applyCommand({ document: asPlan(), command: area, actorId: "manager", now: first + "T10:00:00Z" });
  const edited = applyCommand({ document: initial, actorId: "manager", now: after + "T10:00:00Z",
    command: { ...area, id: initial.areas[0].id, current: "Leaves a pause", desired: "Ask a second player" } });
  const { model, row } = fixture(edited);
  const html = passport(model, row, { season: season.id });
  assert.match(html, /Starting point[\s\S]*Answers immediately/);
  assert.doesNotMatch(html, /Leaves a pause|Wait for a player|Ask a second player/);
  assert.equal(row.plan.areas[0].current, "Leaves a pause");
});

test("Learning follows the actual review date across both season boundaries, not the planned review", () => {
  const dates = [before, first, last, after];
  const { model, row } = fixture({
    areas: [{ id: "a", name: "Feedback" }],
    experiments: dates.map(date => ({
      id: date, areaId: "a", startDate: before, reviewDate: first, status: "completed",
      reviewedAt: date + "T12:30:00Z", title: "Pause", behaviour: "Wait",
      happened: "Observed on " + date, learned: "Learned on " + date,
    })),
    history: dates.map(date => ({ type: "Experiment review", date, areaId: "a" })),
  });
  const includes = inPeriod(model, season.id);
  assert.deepEqual(dates.map(includes), [false, true, true, false]);
  const [group] = passportEntries(row.plan, includes);
  assert.deepEqual(group.fields[3].map(item => item.text), ["Learned on " + last, "Learned on " + first]);
  const html = seasonSummary(model, row);
  assert.match(html, /Learned on 2027-05-31/);
  assert.match(html, /Learned on 2026-08-01/);
  assert.doesNotMatch(html, /2026-07-31|2027-06-01/);
  assert.ok(periodOptions(model, row.plan).some(([id]) => id === "2026"));
  const year = seasonSummary(model, row, "2026");
  assert.match(year, /Learned on 2026-07-31/);
  assert.doesNotMatch(year, /Learned on 2027/);
});

test("A focused passport and a season report separate archived, active and general work without exposing notes or grades", () => {
  const { model, row } = fixture({
    areas: [{ id: "a", name: "Press & cover" }, { id: "b", name: "Earlier <focus>", archivedAt: last }],
    history: [
      { type: "Observation", date: first, areaId: "a", details: "Used <one> cue" },
      { type: "Observation", date: last, areaId: "b", details: "Paused <img src=x>" },
      { type: "Meeting", date: last, areaId: "a", details: "PRIVATE meeting history" },
      { type: "Reflection", date: first, areaId: "b", details: "PRIVATE interpretation" },
      { type: "Evidence", date: first, areaId: "a", reference: "upload", details: "PRIVATE file name" },
    ],
    observations: [first, last, after].map(date => ({ date, reflection: "PRIVATE observer text" })),
    meetings: [
      { date: first, templateId: "initial", status: "completed", discovery: "Ask first", notes: "PRIVATE notes",
        actions: "Show one clip", preparation: "PRIVATE preparation", reflections: "PRIVATE reflections" },
      { date: first, templateId: "monthly", status: "cancelled", discovery: "PRIVATE cancelled" },
      { date: after, templateId: "monthly", status: "completed", discovery: "Outside the season" },
    ],
  });
  const focused = passport(model, row, { season: season.id, focus: "b" });
  assert.match(focused, /Earlier &lt;focus&gt;/);
  assert.match(focused, /Paused &lt;img src=x&gt;/);
  assert.doesNotMatch(focused, /Press &amp; cover|Ask first|PRIVATE|<img/);
  const report = seasonSummary(model, row, season.id);
  assert.match(report, /QA &lt;Assistant&gt;/);
  assert.match(report, /2026 &amp; 2027/);
  assert.match(report, /Completed conversations · 1[\s\S]*Observations · 2/);
  assert.match(report, /Press &amp; cover[\s\S]*Used &lt;one&gt; cue/);
  assert.match(report, /Earlier &lt;focus&gt;[\s\S]*Paused &lt;img src=x&gt;/);
  assert.match(report, /General development[\s\S]*Ask first[\s\S]*Show one clip/);
  assert.doesNotMatch(report, /PRIVATE|Outside the season|<img|<Assistant>|\b(?:grade|rating|ranking|score)\b/i);
});

test("A legacy focus without startingPoint cannot turn a proposed action or a newer profile into its baseline", () => {
  const { model, row } = fixture({
    areas: [{ id: "legacy", name: "Decision making", current: "Revised after the season" }],
    history: [
      { type: "Area", areaId: "legacy", title: "Focus identified", date: first,
        details: "Decision making\nLet players choose\nPropose a group review" },
      { type: "Observation", areaId: "legacy", date: last, details: "A player led the discussion" },
    ],
  });
  const [item] = passportEntries(row.plan, inPeriod(model, season.id));
  assert.deepEqual(item.fields[0], []);
  assert.equal(item.fields[2][0].text, "A player led the discussion");
  assert.doesNotMatch(seasonSummary(model, row), /Revised after the season|Let players choose|Propose a group review/);
});

test("Future experiment starts and promises are selectable even in years with no history yet", () => {
  const { model, row } = fixture({
    areas: [{ id: "a", name: "Planning" }],
    experiments: [{ id: "x", areaId: "a", status: "active", title: "Test the plan",
      startDate: "2028-01-05", reviewDate: "2028-02-01" }],
    commitments: [{ id: "p", status: "open", action: "Replay the clip", owner: "staff", dueDate: "2029-02-12" }],
  });
  const ids = periodOptions(model, row.plan).map(([id]) => id);
  assert.ok(ids.includes("2028"));
  assert.ok(ids.includes("2029"));
  assert.match(seasonSummary(model, row, "2028"), /Test the plan/);
  assert.match(seasonSummary(model, row, "2029"), /Replay the clip/);
  assert.doesNotMatch(seasonSummary(model, row, season.id), /Test the plan|Replay the clip/);
});

test("A selected focus also scopes milestones, counts, quotes, experiments and print choices", () => {
  const linked = ["a","b",""].map((areaId,i) => ({areaId,date:last,ref:i?"HIDDEN":"Matched"}));
  const {model,row}=fixture({
    profile:{ambitions:"HIDDEN general profile"},
    areas:[{id:"a", name:"Earlier <focus>", archivedAt:last},{id:"b", name:"HIDDEN area"}],
    history:linked.map(item=>({...item, type:"Milestone",title:item.ref+" milestone"})),
    observations:linked,
    meetings:linked.map((item,i)=>({...item,id:"m"+i,templateId:"monthly",status:"completed",
      voiceNext:item.ref+" answer", actions:item.ref+" action",decisions:item.ref+" decision",notes:"PRIVATE"})),
    experiments:linked.map(item=>({...item,status:"active",startDate:first,title:item.ref+" experiment",reviewDate:last})),
    commitments:linked.map(item=>({...item,status:"open",dueDate:last,action:item.ref+" task"})),
  });
  const html=seasonSummary(model,row,season.id,"a");
  assert.match(html,/Focus · Earlier &lt;focus&gt;/);
  assert.match(html,/Completed conversations · 1 .*Observations · 1/);
  assert.doesNotMatch(html,/PRIVATE|HIDDEN/);
  const {sections}=exportSections(model,row,season.id,"a");
  const items=sections.flatMap(s=>s.entries);
  for (const what of ["milestone","answer","experiment","task"]) {
    assert.ok(items.some(i=>i.text.includes("Matched "+what)));
  }
  assert.equal(items.find(i=>i.text.includes("Matched answer")).checked,false);
  assert.ok(items.some(i=>i.text==="Decision · Matched decision\nAction · Matched action"));
  assert.doesNotMatch(JSON.stringify(items),/HIDDEN|PRIVATE/);
  assert.deepEqual(exportSections(model,row,season.id,"missing").sections,[]);
  assert.match(seasonSummary(model,row,season.id),/HIDDEN area/);
  assert.equal(row.plan.meetings.length,3);
});

test("Single decisions and actions remain readable without repeated or empty labels", () => {
  for (const [actions,decisions] of [["Plan",""],["","Plan"],["Plan","Plan"]]) {
    const {row}=fixture({meetings:[{status:"completed",date:last,templateId:"monthly",actions,decisions}]});
    const [group]=passportEntries(row.plan,()=>true);
    assert.deepEqual(group.fields[4].map(i=>i.text),["Plan"]);
  }
});
