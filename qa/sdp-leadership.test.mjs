import assert from "node:assert/strict";
import test from "node:test";
import { leadershipSummary, reflectionBody } from "../src/modules/sdp/leadership.mjs";
import { leadershipSignals } from "../src/modules/sdp/leadership-insights.mjs";
import { leadershipEntries } from "../src/modules/sdp/leadership.mjs";
import { selectStaff } from "../src/modules/sdp/selectors.mjs";

test("The private recap uses author-only reflections, meeting dates and the original commitment owner", () => {
  const date = "2026-08-01", end = "2027-05-31";
  const note = { kind: "reflection", body: "Ask and wait <longer>", meetingId: "meeting", createdAt: "2027-07-01" };
  const entry = { owner: "shared", status: "open", managerId: "lead", dueDate: date, action: "Prepare together" };
  const data = selectStaff({ staff: [{ id: "a", name: "A", canManage: true }, { id: "b", name: "B", canManage: false }],
    actorId: "lead", seasons: [{ id: "season", label: "Test", startsOn: date, endsOn: end }],
    privateNotes: { a: { notes: [note, { ...note, kind: "preparation", body: "SECRET guide" }] },
      b: { notes: [{ ...note, body: "SECRET access" }] } },
    plans: { a: { meetings: [{ id: "meeting", date, status: "completed", templateId: "monthly", reflections: "SECRET formal" }],
      commitments: [entry, { ...entry, managerId: "old", action: "SECRET manager" },
        { ...entry, status: "completed", completedDate: end, action: "Joined session" },
        { ...entry, status: "cancelled", action: "SECRET cancelled" }, { ...entry, dueDate: "2027-06-01", action: "Later" }] } },
  }, date);
  const html = leadershipSummary(data);
  assert.match(html, /Ask and wait &lt;longer&gt;/);
  assert.match(html, /Prepare together/);
  assert.match(html, /Joined session/);
  assert.doesNotMatch(html, /SECRET|Later/);
  assert.match(leadershipSummary(data, "2027"), /Later/);
  assert.doesNotMatch(leadershipSummary(data, "2027"), /Ask and wait/);
});

test("Partial answers remain private free text and blank submissions are rejected", () => {
  assert.equal(reflectionBody({ body: "Listen longer" }), "Listen longer");
  assert.match(reflectionBody({ answer0: "Yes", body: "Pause" }), /Did I listen.*\nYes\n\nPause/);
  assert.throws(() => reflectionBody({ answer0: " " }));
});

test("Leadership looks only at my recorded contact and recurring answers, excluding prompts and my own profile", () => {
  const date = "2026-06-01", today = "2026-06-30";
  const note = body => ({ kind: "reflection", body: reflectionBody({ answer0: body }), createdAt: date });
  const contact = { actorId: "me", date, areaId: "strength" };
  const m = selectStaff({ actorId: "me", staff: ["me", "a", "b"].map(id => ({ id, name: id, canManage: true })),
    privateNotes: { a: { notes: [note("Fråga om nästa steg"), note("More questions"), note("Practice"),
      { ...note("Listen"), kind: "preparation" }] } },
    plans: { me: { observations: [contact] }, a: { observations: [contact, { ...contact, date: "2025-06-01" }],
      areas: [{ id: "strength", strength: true, reviewDate: today }],
      commitments: [{ action: "Clip", dueDate: date, managerId: "me", owner: "manager", status: "open" }],
      meetings: [{ status: "completed", date, managerId: "me", templateId: "monthly" }] },
      b: { observations: [{ ...contact, actorId: "someone" }],
        meetings: [{ status: "scheduled", templateId: "initial", managerId: "me", date: today }] } } }, today);
  const result = leadershipSignals(m, leadershipEntries(m), day => day.startsWith("2026"));
  assert.equal(result.total, 2);
  assert.equal(result.strength, 1);
  assert.deepEqual(result.quiet, [{ name: "b", date: "" }]);
  assert.deepEqual(result.recurring.map(t => t.label), ["Questions"]);
  assert.equal(result.overdue.length, 1);
  assert.match(result.next, /overdue/);
});

test("Personal focuses and repeated postponements respect authorship, month, and period", () => {
  const date = "2026-06-12", focus = { kind: "leadershipFocus", month:"2026-06", createdAt:date, body:"Listen before answering" };
  const history = ["a","a","b","b"].map(reference => ({ reference, type:"Commitment", details:"Rescheduled from 01 to 05", date }));
  const m = selectStaff({ actorId:"me", staff:["me","x"].map(id => ({ id, name:id, canManage:true })),
    privateNotes:{ me:{ notes:[focus] }, x:{ notes:[{ ...focus, body:"SECRET" }] } },
    plans:{ x:{ history, commitments:["a","b"].map(id => ({ id, owner:"manager", managerId:id==="a"?"me":"other",
      status:"open", action:id==="a"?"Review a player clip":"SECRET", dueDate:date })) } } }, date);
  const html = leadershipSummary(m);
  assert.match(html, /Listen before answering/);
  assert.match(html, /Review a player clip · Moved 2 times/);
  assert.doesNotMatch(html, /SECRET/);
  assert.doesNotMatch(leadershipSummary(m, "2025"), /Listen before answering|Moved 2 times/);
});

test("Current priorities carry my oldest open promises forward without changing season totals or past periods", () => {
  const older = {id:"old", owner:"manager", managerId:"lead", dueDate:"2025-09-01", action:"Prior promise", status:"open"};
  const current = {...older, id:"now", dueDate:"2026-10-09", action:"Recent promise"};
  const model = selectStaff({
    actorId:"lead", privateNotes:{}, staff:[{id:"a", name:"Alex", canManage:true}],
    seasons:[{id:"now", label:"Current", startsOn:"2026-08-01", endsOn:"2027-05-31"}],
    plans:{a:{commitments:[current, older,
      {...older, id:"done", action:"Old result", status:"completed", completedDate:"2025-09-02"},
      {...older, id:"another", action:"Wrong manager", managerId:"other"},
      {...older, id:"cancel", action:"Cancelled task", status:"cancelled"},
      {...older, id:"later", action:"Later promise", dueDate:"2027-06-01"}]}}
  }, "2026-12-30");
  const now = leadershipSummary(model);
  assert.match(now, /Prior promise[^]*Overdue 1 Sept? 2025[^]*data-ref="old"[^]*data-person="a"/);
  assert.match(now, /Still to do · 2[^]*Prior promise[^]*Recent promise/);
  assert.match(now, /Overdue promises in this period · 1/);
  assert.doesNotMatch(now.split("Contact & promise details")[1].split("Reflections & history")[0], /Prior promise/);
  assert.doesNotMatch(now, /Old result|Wrong manager|Cancelled task|Later promise/);
  const past = leadershipSummary(model, "2025");
  assert.match(past, /Old result/);
  assert.doesNotMatch(past, /My next steps|Recent promise|Wrong manager|Cancelled task/);
  assert.doesNotMatch(leadershipSummary(model, "2027"), /Prior promise|Recent promise/);
});
