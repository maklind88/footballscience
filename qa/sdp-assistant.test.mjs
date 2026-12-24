import test from "node:test";
import assert from "node:assert/strict";
import { readConversation, summary } from "../src/modules/sdp/assistant-notes.mjs";
import { followThrough } from "../src/modules/sdp/assistant-follow-up.mjs";

test("Questions keep order and only the immediately following statement can be a reply", () => {
  const text = "Hur var träningen? Hur svarade laget? Spelarna tog initiativ. Fler ville delta.\nVad gör vi nu";
  const { questions, statements } = readConversation(text, "sv-SE");
  assert.deepEqual(questions, [
    {question: "Hur var träningen?", reply: ""},
    {question: "Hur svarade laget?", reply: "Spelarna tog initiativ."},
    {question: "Vad gör vi nu", reply: ""},
  ]);
  assert.deepEqual(statements, ["Spelarna tog initiativ.", "Fler ville delta."]);
  assert.equal(readConversation("How did the session go\nVery well.", "en-US").questions[0].reply, "Very well.");
});

test("Long notes select at most three distinct original sentences in order", () => {
  const source = ["We introduced new training techniques.", "Players asked for more feedback.",
    "The players changed how they communicate.", "Players preferred immediate feedback on the pitch.",
    "The feedback helped during training.", "The feedback helped during training."];
  const result = summary(source);
  assert.equal(result.length, 3);
  assert.deepEqual(result, [...new Set(source.filter(line => result.includes(line)))]);
  assert.deepEqual(summary([]), []);
});

test("Only recorded steps for the right focus and time appear in follow-up, with no inferred outcomes", () => {
  const date = "2026-11-17";
  const target = { id: "today", areaId: "a", date, time: "10:00" };
  const m = { status: "completed", date: "2026-11-12", areaId: "a", notes: "private" };
  const c = { status: "open", meetingId: "last", areaId: "a", dueDate: "2026-11-15", owner: "staff" };
  const plan = {
    meetings: [
      { ...m, id: "last", followUpId: target.id, decisions: "Use a shorter briefing." },
      { ...m, id: "newer", date: "2026-11-14", decisions: "other decision" },
      { ...m, id: "cancelled", status: "cancelled" }, { ...m, id: "future", date: "2026-11-18" },
      { ...m, id: "later", date, time: "11:00" }, { ...m, id: "b", areaId: "b" },
    ],
    commitments: [
      { ...c, action: "Collect questions" },
      { ...c, action: "Share clips", owner: "manager", managerId: "me", dueDate: "2026-11-18" },
      { ...c, action: "Write a plan", status: "completed", completedDate: "2026-11-16" },
      { ...c, action: "exclude later outcome", status: "completed", completedDate: "2026-11-18" },
      { ...c, action: "exclude other focus", areaId: "b" },
      ...["cancelled","future","later","b","today","missing"].map(meetingId => ({ ...c, meetingId, action: "exclude" })),
    ],
  };
  const before = structuredClone(plan);
  const result = followThrough(plan, target, date, "me");
  assert.deepEqual(result.lines, [
    "Open · Staff · Due 2026-11-15 · Collect questions",
    "Open · Me · Due 2026-11-18 · Share clips",
    "Completed · Staff · 2026-11-16 · Write a plan",
    "Decision · Use a shorter briefing.",
  ]);
  assert.deepEqual(result.lastTime.items.map(({ owner, status, text }) => [owner, status, text]), [
    ["Staff", "Completed", "Write a plan"], ["Me", "Open", "Share clips"],
  ]);
  assert.equal(result.lastTime.date, "2026-11-12");
  assert.equal(result.lastTime.linked, true);
  assert.match(result.questions[0], /I took on .*Share clips/);
  assert.match(result.questions[1], /What changed after .*Write a plan/);
  assert.doesNotMatch(JSON.stringify(followThrough(plan, target, date, "someone else")), /I took on|private|exclude/);
  assert.deepEqual(plan, before);
  assert.deepEqual(followThrough(plan, { ...target, areaId: "other" }, date, "me"), {lines: [],questions: []});
});

test("A new conversation can pick up a same-day decision without any recorded task", () => {
  const date = "2026-12-23";
  const plan = {meetings:[{ id:"closed", date, status:"completed", time:"10:00", decisions:"Keep the routine." }]};
  const {questions} = followThrough(plan, {id:"new", date, time:"10:00"}, date, "me");
  assert.equal(questions.length, 1);
  assert.match(questions[0], /Keep the routine/);
});

test("The first two lines come only from the previous conversation, even with older manager tasks", () => {
  const date = "2026-12-23";
  const m = { status: "completed", areaId: "a", notes: "Private notes", preparation: "Private preparation" };
  const target = { id: "new", areaId: "a", date };
  const c = { status: "open", areaId: "a", dueDate: date, meetingId: "latest", owner: "staff" };
  const plan = {
    meetings: [{...m, id:"older",date:"2026-11-10"}, {...m, id:"latest",date:"2026-12-12"}],
    commitments: [
      {...c, meetingId:"older", owner:"manager", managerId:"me", action:"Earlier step"},
      {...c, action:"New step"},
      {...c, action:"Finished step", status:"completed", completedDate:"2026-12-14"},
      {...c, action:"Another step"},
    ],
  };
  const brief = followThrough(plan,target,date,"me");
  assert.deepEqual(brief.lastTime.items.map(item => item.text), ["Finished step", "New step"]);
  assert.match(brief.questions[0], /New step/);
  assert.doesNotMatch(JSON.stringify(brief.lastTime), /Earlier step|Private|Another step/);
  assert.match(brief.lines.join(" "), /Earlier step/);
  assert.match(brief.lines.join(" "), /Another step/);
  plan.commitments = plan.commitments.slice(0,1);
  assert.deepEqual(followThrough(plan,target,date,"me").lastTime.items, []);
});
