import assert from "node:assert/strict";
import test from "node:test";
import { selectStaff } from "../src/modules/sdp/selectors.mjs";
import { dueSoon } from "../src/modules/sdp/reminders.mjs";
import { calendarFile, suggestFollowUp, meetingContents } from "../src/modules/sdp/meeting.mjs";
import { renderPage } from "../src/modules/sdp/pages.mjs";
import { activitiesForDay, observationPlan } from "../src/modules/sdp/observation-plan.mjs";
import { groupAttention } from "../src/modules/sdp/overview.mjs";
import { formContents } from "../src/modules/sdp/forms.mjs";

const today = "2026-05-10";
const rows = [{
  id: "member", canManage: true, managerId: "lead", name: '<img src="x" onerror="throw 1">', role: "Analyst", department: "Analysis",
}];
const model = doc => selectStaff({ actorId: "lead", staff: rows, plans: { member: doc }, library: {}, privateNotes: {} }, today);
const entry = (id, date, status = "scheduled") => ({ id, date, time: "09:00", status, templateId: "monthly", duration: 15 });

test("Attention is calculated from active plans and current responsibility, without ranking staff", () => {
  const result = model({
    areas: [{ id: "one", reviewDate: today }, { id: "two", archivedAt: today, reviewDate: today }],
    meetings: [entry("past", "2026-05-01"), entry("future", "2026-05-16"), entry("other", today, "cancelled")],
    commitments: [
      { id: "a", owner: "manager", managerId: "lead", status: "open", dueDate: "2026-05-09", action: "Meet" },
      { id: "b", owner: "staff", managerId: "lead", status: "open", dueDate: "2026-06-09", action: "Observe" },
      { id: "c", owner: "shared", managerId: "lead", status: "completed", dueDate: today },
    ],
  });
  assert.deepEqual(result.counts.map(([, value]) => value), [1, 1, 1, 1, 1, 1, 2, 1]);
  assert.equal(result.attention.filter(i => i.mine)[0].ref, "a");
  assert.equal(result.attention[0].ref, "past");
  assert.equal(dueSoon(result), true);
  const initial = model({});
  assert.deepEqual(initial.attention.map(i => i.kind).sort(), ["meeting", "plan"]);
  assert.equal(dueSoon(initial), false);
  assert.equal(dueSoon(model({ meetings: [entry("far", "2026-06-01")] })), false);
});

test("Outdated bookings cannot become invalid follow-up defaults and calendar exports omit all names and notes", () => {
  const m = model({ meetings: [entry("past", "2026-05-01")] });
  const meeting = { ...entry("later", today), notes: "Private", managerId: "Secret", preparation: "Confidential" };
  assert.equal(suggestFollowUp(m, m.rows[0], meeting), "2026-06-10");
  const output = calendarFile(meeting);
  assert.match(output, /CLASS:PRIVATE/);
  assert.match(output, /TRIGGER:-PT30M/);
  assert.doesNotMatch(output, /Private|Secret|Confidential/);
});

test("Staff-supplied profile text is escaped on dashboards, forms and in the directory", () => {
  const m = model({});
  for (const page of ["overview", "staff"]) {
    const html = renderPage(m, { page, filters: {} });
    assert.ok(html.includes("&lt;img"));
    assert.ok(!html.includes("<img"));
  }
  const [, body] = formContents(m, m.rows[0], "share", "");
  assert.match(body, /&lt;img/);
  assert.doesNotMatch(body, /<img/);
});

test("First conversations are undated and stay separate from booked meetings, reviews and personal work", () => {
  const start = selectStaff({ staff: Array.from({ length: 20 }, (_, i) => ({ ...rows[0], id: String(i) })),
    library: {}, plans: {} }, today);
  assert.equal(groupAttention(start).today.length, 0);
  assert.equal(groupAttention(start, "due").today.length, 0);
  assert.equal(groupAttention(start).plans.length, 20);
  assert.equal(groupAttention(start).initial.length, 20);
  assert.equal(dueSoon(start), false);
  const m = model({ meetings: [entry("now", today), entry("soon", "2026-05-17")],
    commitments: [{ owner: "manager", managerId: "lead", status: "open", dueDate: today, id: "mine" },
      { owner: "staff", status: "open", dueDate: "2026-05-18", id: "later" }] });
  const grouped = groupAttention(m);
  assert.deepEqual(["today", "week", "later"].map(k => grouped[k].map(i => i.ref)), [["mine", "now"], ["soon"], ["later"]]);
  assert.equal(groupAttention(m, "due").today.length, 2);
});

test("One timeline includes my own and shared commitments once, preserving future and filtered work", () => {
  const task = (id, dueDate, owner = "manager", status = "open") =>
    ({ id, owner, status, dueDate, managerId: "lead", action: id });
  const m = model({ meetings: [entry("today", today)], commitments: [
    task("late", "2026-05-09"), task("shared", today, "shared"), task("theirs", today, "staff"),
    task("next", "2026-05-17"), task("later", "2026-05-18"), task("done", today, "shared", "completed"),
  ] });
  const timeline = filter => {
    const groups = groupAttention(m, filter);
    return ["today", "week", "later"].map(k => groups[k].map(i => i.ref));
  };
  assert.deepEqual(timeline(), [["late", "shared", "today", "theirs"], ["next"], ["later"]]);
  assert.deepEqual(timeline("mine"), [["late", "shared"], ["next"], ["later"]]);
  assert.deepEqual(timeline("due"), [["late", "shared", "today", "theirs"], [], []]);
  assert.deepEqual(timeline("commitment"), [["late", "shared", "theirs"], ["next"], ["later"]]);
  const html = renderPage(m, { page: "overview", filters: {} });
  assert.match(html, /aria-pressed="true"[\s\S]*09:00[\s\S]*My commitment · late[\s\S]*My commitment · shared[\s\S]*Start conversation/);
  assert.equal(html.match(/My commitment · shared/g).length, 1);
  assert.doesNotMatch(html, /You're all caught up/);
});

test("Only an unfiltered day without due or overdue items is caught up", () => {
  const day = (doc, attention = "") => renderPage(model(doc), { page: "overview", filters: { attention } });
  const future = { meetings: [entry("soon", "2026-05-11")] };
  assert.match(day({}), /Who would you like to talk to first/);
  assert.doesNotMatch(day({}), /You're all caught up/);
  assert.match(day(future), /You're all caught up[\s\S]*Next 7 days/);
  assert.doesNotMatch(day(future), /No open commitments|No meetings or follow-ups|Requires Attention/);
  const overdue = { commitments: [{ owner: "manager", managerId: "lead", id: "a", status: "open",
    dueDate: "2026-05-09", action: "Return call" }] };
  assert.doesNotMatch(day(overdue), /You're all caught up/);
  assert.match(day(overdue, "review"), /Nothing matches this filter/);
  assert.doesNotMatch(day(overdue, "review"), /You're all caught up/);
});

test("The profile separates the next staff action from my own commitments and escapes the summary", () => {
  const m = model({ profile: { ambitions: "<Video>" + "x".repeat(180) + "Full value", strengths: "Listening" },
    areas: [{ id: "a", name: "Questions", slot: "primary", reviewDate: today }],
    commitments: [
      { id: "p", action: "Ask a player", owner: "staff", dueDate: today, status: "open" },
      { id: "x", action: "Other manager", owner: "manager", managerId: "x", dueDate: today, status: "open" },
      { id: "m", action: "Bring a clip", owner: "manager", managerId: "lead", dueDate: today, status: "open" },
    ] });
  const html = renderPage(m, { page: "staff", person: "member", filters: {} }).split("</dl>")[0];
  assert.match(html, /&lt;Video&gt;[\s\S]*Listening[\s\S]*Questions[\s\S]*Next Step[\s\S]*Ask a player[\s\S]*My Responsibility[\s\S]*Bring a clip/);
  assert.doesNotMatch(html, /Other manager|<Video>|Full value/);
  assert.match(renderPage(m, { page: "staff", person: "member", filters: {} }), /Full value/);
});

test("Journey compares recorded changes by focus and month, including archived areas and filtered dates", () => {
  const m = model({ areas: [{ id: "a", name: "Listening", archivedAt: today }, { id: "b", name: "Another topic" }],
    history: [
      { date: "2025-01-02", areaId: "a", type: "Evidence", details: "Outside" },
      { date: "2026-01-02", areaId: "a", type: "Observation", details: "Waited" },
      { date: "2026-02-01", areaId: "a", type: "Commitment", details: "Completed\nLed the review", title: "Review" },
      { date: "2026-02-02", areaId: "a", type: "Status", details: "Progressing" },
      { date: "2026-02-03", areaId: "b", type: "Observation", details: "Another area" },
      { date: today, areaId: "a", type: "Area", details: "Only proposed" },
    ] });
  const html = renderPage(m, { page: "staff", person: "member", filters: { season: "2026", focus: "a" } });
  const summary = html.split("Change over time")[1].split("Full history")[0];
  assert.match(summary, /Listening · Archived[\s\S]*January 2026[\s\S]*Waited[\s\S]*February 2026[\s\S]*Progressing[\s\S]*Led the review/);
  assert.doesNotMatch(summary, /Outside|Another area|Only proposed/);
});

test("A first conversation opens without a plan, observations or promises", () => {
  const m = model({});
  const [, body] = meetingContents(m, m.rows[0], "", () => ({}));
  assert.match(body, /Before your first conversation/);
  assert.match(body, /No new observations/);
  assert.match(body, /No open promises/);
});

test("The daily observation plan is a read-only match of today's activities with eligible focus records", () => {
  const doc = { areas: [{ id: "a", name: "Presence", startDate: "2026-05-01", reviewDate: today, actions: "Wait" }] };
  const m = model(doc);
  const schedule = [{ type: "training", title: "Passing", time: "11:00", date: today, note: "Not for SDP" },
    { type: "match", title: "Final", time: "18:00", date: today }, { type: "training", title: "Warm-up", time: "08:00", date: today },
    { type: "training", title: "Tomorrow", date: "2026-05-11" }];
  const activities = activitiesForDay(schedule, today);
  assert.deepEqual(observationPlan(m), []);
  const result = observationPlan({ ...m, activities });
  assert.equal(result.length, 1);
  assert.match(result[0].context, /Warm-up.*Passing/);
  assert.doesNotMatch(JSON.stringify(result), /Not for SDP|Tomorrow|Final/);
  const experiment = { areaId: "a", id: "trial", behaviour: "Ask first", activity: "match", status: "active",
    startDate: today, reviewDate: today };
  const team = model({ ...doc, experiments: [experiment] });
  assert.deepEqual(observationPlan(team), []);
  assert.equal(observationPlan({ ...team, activities })[0].behaviour, "Ask first");
  assert.deepEqual(observationPlan({ ...team, activities, managed: [] }), []);
  assert.equal(observationPlan({ ...team, activities, today: "2026-05-11" })[0].ref, "a");
  const agreed = model({ areas: [{...doc.areas[0], actions: ""}], commitments: [
    { id: "p", owner: "staff", areaId: "a", action: "Lead the group", dueDate: today, status: "open" }] });
  assert.equal(observationPlan({ ...agreed, activities })[0].behaviour, "Lead the group");
});

test("A new conversation quotes only the correct previous meeting, including on a shared date", () => {
  const m = model({ meetings: [
    { ...entry("a", today, "completed"), time: "08:00", voiceLearning: "Previous example" },
    { ...entry("b", today, "completed"), time: "11:00", voiceLearning: "Later example" },
    { ...entry("c", today), time: "09:30" },
  ] });
  const [, body] = meetingContents(m, m.rows[0], "c", () => ({}));
  assert.match(body, /Previous example/);
  assert.doesNotMatch(body, /Later example/);
});
