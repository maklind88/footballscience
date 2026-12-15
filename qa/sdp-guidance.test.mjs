import assert from "node:assert/strict";
import test from "node:test";
import { suggest } from "../api/_lib/sdp-guidance.js";
import { prepareConversation } from "../src/modules/sdp/guidance.mjs";

const teamId = "11111111-2222-3333-4444-555555555555";
const staff = { id: "staff-id", name: "Alex Rivera", managerName: "Robin Lai", role: "Analyst", photoUrl: "PRIVATE" };
const plan = {
  managerId: "manager-id", privateNotes: ["PRIVATE"], sharedFeedback: "PRIVATE",
  profile: { ambitions: "Help Alex prepare a briefing", strengths: "Ask RIVERA about Robin’s briefing", support: "alex@example.org or +1 222 333 4444" },
  areas: [
    { id: "focus-id", competencyId: "leadership", name: "Leadership", desired: "Explain the intent", reviewDate: "2022-01-01" },
    { archivedAt: "2022-06-11", name: "PRIVATE" },
  ],
  meetings: [
    { id: "meeting-id", templateId: "quarterly", date: "2024-06-12", status: "scheduled", preparation: "PRIVATE" },
    { id: "earlier", templateId: "monthly", date: "2024-05-12", status: "completed", decisions: "Host a briefing", notes: "PRIVATE" },
    { id: "later", templateId: "monthly", date: "2024-07-12", status: "completed", decisions: "PRIVATE" },
  ],
  observations: [{ date: "2024-06-01", observation: "Asked a question https://example.org/file", attachment: "PRIVATE", reflection: "PRIVATE" }],
  commitments: [{ action: "Check feedback", dueDate: "2024-06-11", status: "open", owner: "manager" }, { action: "PRIVATE", status: "cancelled" }],
};
const input = {
  teamId, staff, plan, library: { templates: [{ id: "quarterly", name: "Learning review" }] },
  command: { type: "prepare", meetingId: "meeting-id", prompt: "PRIVATE", endpoint: "https://wrong.invalid" },
};
const draft = {
  questions: ["What did you hear in the briefing?", "How did you choose your question?", "Which idea deserves another look?"],
  probes: ["Where might you try that next?", "What would you need from me?"],
};

function setup(t, reply) {
  const config = {
    SDP_AI_TEAM_IDS: "other-team, " + teamId,
    SDP_AI_ENDPOINT: "https://provider.invalid/v1/chat/completions",
    SDP_AI_MODEL: "test-model",
    SDP_AI_KEY: "test-key",
  };
  const original = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return reply?.() || answer(draft);
  });
  return { calls, config };
}
const answer = (obj, message = {}) => Response.json({
  choices: [{ finish_reason: "stop", message: { content: JSON.stringify(obj), ...message } }],
});

test("zero transmission without provider approval, valid selection and a fixed HTTPS endpoint", async t => {
  const { calls, config } = setup(t);
  for (const key of Object.keys(config)) {
    delete process.env[key];
    assert.equal((await suggest(input)).enabled, false);
    process.env[key] = config[key];
  }
  for (const endpoint of ["http://host.invalid", "https://token@host.invalid", "invalid", "https://host.invalid/?token=key"]) {
    process.env.SDP_AI_ENDPOINT = endpoint;
    assert.equal((await suggest(input)).enabled, false);
  }
  process.env.SDP_AI_ENDPOINT = config.SDP_AI_ENDPOINT;
  for (const override of [
    { teamId: "not-approved" }, { teamId: "*" }, { command: { type: "meeting" } },
    { command: { type: "prepare", meetingId: "someone-else" } },
    { command: { type: "prepare", templateId: "unknown" } },
  ]) assert.equal((await suggest({ ...input, ...override })).enabled, false);
  assert.equal(calls.length, 0);
});

test("only the server's selected context is transmitted, and only questions return", async t => {
  const { calls, config } = setup(t);
  const before = structuredClone(input);
  const result = await suggest(input);
  assert.deepEqual(result, { enabled: true, ...draft });
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, config.SDP_AI_ENDPOINT);
  assert.equal(options.headers.Authorization, "Bearer test-key");
  assert.equal(options.redirect, "error");
  assert.ok(options.signal instanceof AbortSignal);
  const body = JSON.parse(options.body);
  assert.equal(body.store, false);
  assert.equal(body.model, config.SDP_AI_MODEL);
  assert.equal(body.response_format.json_schema.strict, true);
  assert.doesNotMatch(options.body, /PRIVATE|RIVERA|Alex|Robin|example.org|222 333|staff-id|manager-id|meeting-id|focus-id|11111111|test-key|wrong\.invalid/);
  const context = JSON.parse(body.messages[1].content);
  assert.equal(context.conversation, "Learning review");
  assert.equal(context.role, staff.role);
  assert.match(context.areas[0].observableBehaviour, /priority/);
  assert.equal(context.areas[0].review, "due");
  assert.equal(context.previousMeeting.decisions, "Host a briefing");
  assert.match(context.documentedObservations[0], /Asked a question/);
  assert.equal(context.outstanding[0].action, "Check feedback");
  assert.deepEqual(input, before);
});

test("unsafe, incomplete or non-question replies keep the deterministic guide", async t => {
  let next;
  setup(t, () => next());
  const unsafe = [
    { ...draft, status: "Established" }, { ...draft, questions: draft.questions.slice(0, 2) }, { ...draft, probes: [] },
    { ...draft, probes: [draft.questions[0], draft.probes[0]] },
    ...["You are progressing.", "Do you agree?", "How should you improve?", "What is Alex doing?", "How is <script> working?",
      "What is your diagnosis?", "How do you feel? What next?", "How is the link https://example.org?"]
      .map(text => ({ ...draft, probes: [text, draft.probes[0]] })),
  ];
  for (const fn of [
    ...unsafe.map(output => () => answer(output)),
    () => answer(draft, { refusal: "PRIVATE" }), () => new Response("PRIVATE"),
    () => new Response("PRIVATE", { status: 429 }), () => { throw new Error("PRIVATE"); },
  ]) {
    next = fn;
    const result = await suggest(input);
    assert.equal(result.enabled, false);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|test-key|questions":|probes":/);
  }
});

test("profile-only preparation selects an initial conversation and uses the existing staff role", async t => {
  const { calls } = setup(t);
  const result = await suggest({ teamId, staff, plan: {}, command: { type: "prepare" } });
  assert.equal(result.enabled, true);
  assert.match(calls[0].options.body, /Initial Development Meeting/);
  const local = prepareConversation({ staff, plan: {}, today: "2026-01-01" });
  assert.match(local.questions.join(" "), /Analyst/);
});

test("Optional questions respect the selected focus and never take experiment records or another focus", async t => {
  const { calls } = setup(t);
  const doc = structuredClone(plan);
  doc.areas[0].actions = "Leave a pause";
  doc.areas.push({ id: "other", name: "PRIVATE" });
  doc.meetings.push({ id: "different", date: "2024-06-06", status: "completed", areaId: "other", actions: "PRIVATE" });
  doc.observations[0].areaId = "focus-id";
  doc.observations.push({ areaId: "other", date: "2024-06-09", observation: "PRIVATE" });
  doc.experiments = [{ behaviour: "PRIVATE", support: "PRIVATE" }];
  await suggest({ ...input, plan: doc, command: { ...input.command, areaId: "focus-id" } });
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0].options.body, /PRIVATE/);
  const context = JSON.parse(JSON.parse(calls[0].options.body).messages[1].content);
  assert.equal(context.areas[0].observableBehaviour, "Leave a pause");
  assert.match(context.documentedObservations[0], /Asked a question/);
});
