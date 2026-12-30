import test from "node:test";
import assert from "node:assert/strict";
import { suggestFollowUp } from "../src/modules/sdp/meeting.mjs";
import { templates } from "../src/modules/sdp/templates.mjs";
import { nextMeeting, saveMeeting, shiftMonths } from "../src/modules/sdp/process.mjs";
import { prepareConversation, reflectionQuestions } from "../src/modules/sdp/guidance.mjs";

const today = "2026-12-11";
const adapt = changes => templates.map(t => ({ ...t, ...changes[t.id] }));
const meeting = (id, date, templateId = "monthly", status = "completed", extra = {}) =>
  ({ id, date, templateId, time: "10:00", duration: 15, status, ...extra });
const save = (plan, entry, options) => saveMeeting({ plan, meeting: entry, templates, today, ...options });
const initial = meeting("a", "2026-01-31", "initial");
const brief = (plan, meeting, options) => prepareConversation({ plan, meeting, templates, today, ...options });

test("standard conversation and optional reflection questions", () => {
  assert.deepEqual(templates.map(t => [t.id, t.duration, t.interval, t.questions.length]), [
    ["initial", 45, 0, 8], ["monthly", 15, 1, 7], ["quarterly", 30, 3, 7], ["annual", 45, 12, 8],
  ]);
  assert.equal(reflectionQuestions.length, 6);
  assert.deepEqual(nextMeeting({}, templates, today), { templateId: "initial", date: today });
  const result = brief({});
  assert.match(result.last, /No previous/);
  assert.deepEqual(result.questions, templates[0].questions.slice(0, 5));
  assert.match(result.summary, /No observation/);
});

test("calendar math stays in the right month and respects custom cadence and bookings", () => {
  assert.equal(shiftMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(shiftMonths("2024-02-29", 12), "2025-02-28");
  const plan = { meetings: [initial] };
  assert.deepEqual(nextMeeting(plan, templates, today), { date: "2026-02-28", templateId: "monthly" });
  const custom = adapt({ monthly: { interval: 2 }, quarterly: { interval: 4 } });
  assert.deepEqual(nextMeeting(plan, custom, today), { date: "2026-03-31", templateId: "monthly" });
  const booked = save(plan, meeting("b", "2026-04-20", "quarterly", "scheduled"));
  assert.deepEqual(nextMeeting(booked, templates, "2026-04-19"), { date: "2026-04-20", templateId: "quarterly" });
  assert.deepEqual(nextMeeting(booked, templates, today), { date: "2026-02-28", templateId: "monthly" });
  assert.equal(booked.meetings.find(item => item.id === "b").status, "scheduled");
  const cancelled = save(booked, { id: "b", status: "cancelled" });
  assert.equal(nextMeeting(cancelled, templates, today).date, "2026-02-28");
});

test("a late check-in can be completed without booking an overdue review in the past", () => {
  const model = { today, library: { templates } };
  const row = { plan: { meetings: [initial] } };
  const delayed = meeting("late", today);
  assert.equal(suggestFollowUp(model, row, delayed), "");
  const planned = meeting("review", "2026-12-19", "quarterly", "scheduled");
  row.plan.meetings.push(planned);
  assert.equal(suggestFollowUp(model, row, delayed), planned.date);
});

test("automatic quarter and season reviews use the cycle, not the most recent check-in", () => {
  const winter = [initial, meeting("b", "2026-02-28"), meeting("c", "2026-03-28")];
  assert.deepEqual(nextMeeting({ meetings: winter }, templates, today), { date: "2026-04-30", templateId: "quarterly" });
  const quarterly = save({ meetings: winter }, { ...winter[2], nextDate: "2026-04-12" });
  const review = quarterly.meetings.at(-1);
  assert.equal(review.templateId, "quarterly");
  assert.equal(review.duration, 30);
  const meetings = [...winter, meeting("q", "2026-10-12", "quarterly"), meeting("m", "2026-12-11")];
  assert.deepEqual(nextMeeting({ meetings }, templates, today), { date: "2027-01-31", templateId: "annual" });
});

test("A quarterly follow-up keeps the agreed time of a monthly check-in on the same date", () => {
  const monthly = meeting("booked", "2026-04-12", "monthly", "scheduled", { time: "15:25" });
  const plan = save({ meetings: [initial, monthly] }, { ...meeting("march", "2026-03-28"), nextDate: monthly.date },
    { nextTime: "13:15" });
  const [review] = plan.meetings.filter(m => m.status === "scheduled");
  assert.equal(review.templateId, "quarterly");
  assert.equal(review.time, monthly.time);
  assert.equal(plan.meetings.find(m => m.id === monthly.id).status, "cancelled");
});

test("human approval of next date creates one clean appointment and supports rescheduling", () => {
  const before = Object.freeze({ meetings: Object.freeze([]), commitments: Object.freeze([{ action: "Invite peers" }]) });
  const custom = adapt({ monthly: { duration: 25 } });
  const booking = Object.freeze({ ...initial, managerId: "coach", areaId: "focus", nextDate: "2026-02-06",
    notes: "Notes", preparation: "Agenda", followUpId: "injected-id" });
  const after = save(before, booking, { templates: custom, newId: () => "next" });
  assert.equal(after.meetings.length, 2);
  assert.equal(after.meetings[0].followUpId, "next");
  assert.equal(after.meetings[1].status, "scheduled");
  assert.equal(after.meetings[1].duration, 25);
  assert.equal(after.meetings[1].notes, "");
  assert.equal(after.meetings[1].preparation, "");
  assert.equal(after.meetings[1].managerId, "coach");
  assert.strictEqual(after.commitments, before.commitments);
  assert.deepEqual(save(after, booking, { templates: custom }), after);
  const moved = save(after, { id: "a", nextDate: "2026-02-12" });
  assert.equal(moved.meetings.length, 2);
  assert.equal(moved.meetings[1].id, "next");
  assert.equal(moved.meetings[1].date, "2026-02-12");
  const shifted = save(moved, { id: "next", date: "2026-02-13" });
  assert.equal(shifted.meetings[0].nextDate, "2026-02-13");
  const cancelled = save(shifted, { id: "a", nextDate: "" });
  assert.equal(cancelled.meetings[1].status, "cancelled");
  assert.equal(after.meetings[1].date, "2026-02-06");
});

test("manual quarterly supersedes monthly in the same month and preserves records", () => {
  const plan = save({}, { ...initial, nextDate: "2026-02-12" });
  const review = meeting("q", "2026-02-25", "quarterly", "scheduled");
  const updated = save(plan, review);
  assert.equal(updated.meetings[0].nextDate, review.date);
  assert.equal(updated.meetings[1].status, "cancelled");
  assert.equal(updated.meetings[2].status, "scheduled");
  assert.throws(() => save(updated, meeting("m", "2026-02-02", "monthly", "scheduled")), { status: 409 });
  assert.equal(plan.meetings[1].status, "scheduled");
  const prior = meeting("m", "2026-02-05");
  const history = save({ meetings: [prior] }, review);
  assert.deepEqual(history.meetings[0], prior);
});

test("existing independent bookings reused, conflict/date errors leave prior plan untouched", () => {
  const existing = meeting("b", "2026-02-15", "monthly", "scheduled", { notes: "Retain this" });
  const plan = save({ meetings: [existing] }, { ...initial, nextDate: existing.date }, { nextTime: "19:00" });
  assert.equal(plan.meetings.length, 2);
  assert.deepEqual(plan.meetings[0], existing);
  assert.throws(() => save(plan, { ...existing, id: "duplicate" }), { status: 409 });
  assert.throws(() => save(plan, { ...existing, id: "overlap", time: "10:10", templateId: "annual" }), { status: 409 });
  assert.throws(() => save(plan, { id: "a", nextDate: "2026-02-30" }), { status: 400 });
  assert.throws(() => save(plan, { id: "a", nextDate: initial.date }), { status: 400 });
  assert.throws(() => save(plan, { id: "a", status: "scheduled" }), { status: 409 });
  assert.throws(() => save(plan, { ...existing, date: "2026-12-12", status: "completed" }), { status: 400 });
});

test("conversation grounding uses authorized facts and open ownership, without private reflections or attachments", () => {
  const plan = {
    profile: { ambitions: "Lead a session", strengths: "Active listening" },
    meetings: [{ ...initial, reflections: "Agreed to observe", preparation: "SECRET", privateNotes: "SECRET" },
      meeting("b", "2026-03-05", "monthly", "cancelled", { notes: "SECRET" })],
    observations: [{ date: "2026-03-02", observation: "Paused after the question", question: "What did you hear?",
      reflection: "SECRET", attachment: "SECRET", areaId: "f" }, { date: "2027-03-02", observation: "SECRET" }],
    areas: [{ id: "f", name: "Dialogue", competencyId: "dialogue", reviewDate: "2026-04-10", evidence: "Two replies" }],
    commitments: [
      { action: "Watch a session", dueDate: "2026-03-06", status: "open", owner: "manager" },
      { action: "Ask a peer", dueDate: "2026-04-11", status: "open", owner: "shared" },
      { action: "SECRET", dueDate: "2026-03-06", status: "cancelled", owner: "manager" },
    ],
    history: [{ date: today, details: "SECRET" }],
  };
  const original = structuredClone(plan);
  const competencies = [{ id: "dialogue", questions: ["Which voice went unheard?"], behaviours: ["Leaves room for a reply"] }];
  const result = brief(plan, meeting("q", "2026-04-02", "quarterly", "scheduled"), { competencies });
  assert.match(result.last, /Agreed to observe/);
  assert.match(result.followUp, /Watch a session/);
  assert.match(result.followUp, /Ask a peer/);
  assert.match(result.followUp, /What did you hear/);
  assert.match(result.followUp, /2026-04-10/);
  assert.match(result.summary, /Paused after the question/);
  assert.match(result.reminder, /Watch a session/);
  assert.match(result.observe, /Leaves room for a reply/);
  assert.ok(result.questions.includes(competencies[0].questions[0]));
  assert.match(result.questions.join(" "), /Two replies/);
  assert.ok(result.questions.length >= 3 && result.questions.length <= 5);
  assert.doesNotMatch(JSON.stringify(result), /SECRET/);
  assert.deepEqual(plan, original);
});

test("annual recap spans the year and quarterly recap is bounded by its edited interval", () => {
  const plan = {
    meetings: [{ ...initial, decisions: "Film one practice" }],
    areas: [{ name: "Coaching", archivedAt: "2026-11-10T08:00:00Z" }],
    commitments: [{ action: "Visit a peer", status: "completed", completedDate: "2026-10-12" }],
    observations: [{ date: "2025-01-01", observation: "Out of window" }],
  };
  const annual = brief(plan, { templateId: "annual", date: today });
  assert.match(annual.summary, /Film one practice/);
  assert.match(annual.summary, /Coaching/);
  assert.match(annual.summary, /Visit a peer/);
  assert.doesNotMatch(annual.summary, /Out of window/);
  const custom = adapt({ quarterly: { interval: 1, questions: ["What surprised you?"] } });
  const quarter = brief(plan, { templateId: "quarterly", date: today }, { templates: custom });
  assert.doesNotMatch(quarter.summary, /Visit a peer|Coaching|Film one practice/);
  assert.equal(quarter.questions[0], "What surprised you?");
});

test("an overdue suggestion still prepares from recent work and never assumes a prior conversation", () => {
  const first = brief({}, { templateId: "monthly" });
  assert.doesNotMatch(first.questions.join(" "), /since we last spoke/i);
  const overdue = brief({ meetings: [initial], observations: [{ date: "2026-12-01", observation: "Asked for feedback" }] });
  assert.match(overdue.summary, /Asked for feedback/);
});

test("A focused conversation separates dated observations and commitment outcomes from other topics and private notes", () => {
  const plan = {
    areas: [{ id: "a", name: "Sessions" }, { id: "b", name: "Interventions", reviewDate: "2026-12-19" }],
    meetings: [meeting("last", "2026-11-12")],
    observations: [
      { date: "2026-11-01", areaId: "b", observation: "STALE", question: "STALE?" },
      { date: "2026-11-12", areaId: "b", observation: "Player led", question: "Why wait?" },
      { date: "2026-11-13", areaId: "a", observation: "OTHER", question: "OTHER?" },
      { date: today, areaId: "b", observation: "FUTURE" },
    ],
    commitments: [
      { id: "done", status: "completed", action: "Ask first", completedDate: "2026-11-18", areaId: "b" },
      { owner: "manager", managerId: "actor", action: "Watch again", status: "open", dueDate: today, areaId: "b" },
      { owner: "manager", managerId: "another", action: "Follow up", status: "open", dueDate: today, areaId: "b" },
    ],
    history: [
      { type: "Commitment", reference: "done", date: "2026-11-18", details: "Completed\nPlayer answered" },
      { type: "Reflection", reference: "done", date: "2026-11-18", details: "PRIVATE" },
    ],
  };
  const guide = brief(plan, { templateId: "monthly", date: "2026-12-01", areaId: "b" }, { actorId: "actor" });
  assert.deepEqual(guide.promised, [today + " · Watch again"]);
  assert.match(guide.followUp, /Why wait/);
  assert.match(guide.followUp, /review 2026-12-19/);
  assert.match(guide.changes[0], /Player answered/);
  assert.doesNotMatch(JSON.stringify(guide), /STALE|OTHER|FUTURE|PRIVATE/);
});

test("A later meeting about another focus cannot hide evidence or replace an individual agreement", () => {
  const plan = { areas: [{ id: "a", actions: "Try this\nAsk a player first", competencyId: "x" }],
    meetings: [meeting("one", "2026-12-01", "monthly", "completed", { areaId: "a", actions: "Wait for a reply" }),
      meeting("two", "2026-12-08", "monthly", "completed", { areaId: "b", notes: "Different topic" })],
    experiments: ["a", "b"].map(areaId => ({ areaId, title: "Goal " + areaId, status: "completed",
      reviewedAt: "2026-12-05T12:00:00Z", learned: "The pause helped" })),
    observations: [{ areaId: "a", date: "2026-12-05", observation: "Player explained", question: "Who else spoke?" }] };
  const result = brief(plan, { areaId: "a", templateId: "monthly", date: today },
    { competencies: [{id: "x", behaviours: ["Generic prompt"]}] });
  assert.equal(result.since, "2026-12-01");
  assert.match(result.observe, /Ask a player first/);
  assert.match(result.observed[0], /Player explained/);
  assert.deepEqual(result.reviews, ["2026-12-05 · Goal a · The pause helped"]);
  assert.match(result.followUp, /Who else spoke/);
  assert.doesNotMatch(JSON.stringify(result), /Different topic|Generic prompt/);
});

test("A booking in a different focus cannot silently take over a follow-up", () => {
  const other = meeting("b", "2026-12-19", "monthly", "scheduled", { areaId: "b" });
  const entry = meeting("a", today, "initial", "completed", { areaId: "a" });
  const model = { today, library: { templates } };
  const plan = { meetings: [other] };
  assert.equal(suggestFollowUp(model, { plan }, entry), "2027-01-11");
  assert.throws(() => save(plan, { ...entry, nextDate: other.date }), /different focus/);
  assert.throws(() => save(plan, { ...entry, templateId: "quarterly" }), /another focus/);
  const same = { ...entry, areaId: "b", nextDate: other.date };
  assert.equal(suggestFollowUp(model, { plan }, same), other.date);
  assert.deepEqual(save(plan, same).meetings[0], other);
});

test("Separate conversations share a day without weakening time or pending-booking checks", () => {
  const first = meeting("am", today, "monthly", "completed", { time:"09:30", duration:25, notes:"Earlier notes" });
  const second = meeting("pm", today, "monthly", "completed", { time:"16:40", duration:18 });
  const plan = {meetings:[first]};
  assert.deepEqual(save(plan, second).meetings, [first,second]);
  assert.equal(save(plan,{...second,time:"09:55"}).meetings.length, 2);
  assert.equal(save(plan,{...second,status:"scheduled"}).meetings.length, 2);
  for (const time of ["09:15","09:30","09:54"]) {
    assert.throws(() => save(plan, {...second,time}), {status:409});
  }
  assert.equal(save({meetings:[{...first,status:"cancelled"}]}, {...second,time:"09:30"}).meetings.length, 2);
  const pending = {meetings:[{...first,status:"scheduled"}]};
  assert.throws(() => save(pending,{...second,status:"scheduled"}),{status:409});
  assert.equal(save(pending,second).meetings[0].status,"scheduled");
  assert.deepEqual(plan.meetings,[first]);
});
