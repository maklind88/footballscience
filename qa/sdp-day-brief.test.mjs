import assert from "node:assert/strict";
import test from "node:test";
import { dayBrief } from "../src/modules/sdp/day-brief.mjs";
import { selectStaff } from "../src/modules/sdp/selectors.mjs";

const today = "2026-12-17";
const yesterday = "2026-12-16";
const empty = { focus: "", voice: null, observation: null, promise: null, agreement: null };
const areas = [
  { id: "review", slot: "secondary", name: "Player-led review", reviewDate: today },
  { id: "warm", slot: "primary", name: "Warm-up", reviewDate: today },
];
const meeting = (id, fields) => ({ id, templateId: "monthly", date: yesterday, time: "11:00", status: "completed", ...fields });
const task = (id, fields) => ({ id, owner: "manager", managerId: "lead", status: "open", action: id, dueDate: today, ...fields });
function setup(plan) {
  const model = selectStaff({ actorId: "lead", library: {}, plans: { coach: plan, peer: plan },
    staff: [{ id: "coach", canManage: true }, { id: "peer", canManage: false }],
    privateNotes: { coach: { notes: [{ kind: "preparation", body: "PRIVATE" }] } } }, today);
  const [row] = model.managed;
  const brief = ref => dayBrief(model, row, ref ? row.attention.find(a => a.ref === ref) : undefined);
  return { model, row, brief };
}

test("Only a current, managed staff record may supply the day brief", () => {
  const { model, row, brief } = setup({ areas, meetings: [meeting("old", { voiceChange: "Sensitive" })] });
  assert.equal(brief().voice.text, "Sensitive");
  assert.deepEqual(dayBrief(model, model.rows[1]), empty);
  assert.deepEqual(dayBrief(model, row, { staff: { id: "peer" }, ref: "review", kind: "review" }), empty);
  assert.deepEqual(dayBrief(model, row, { staff: row.staff, ref: "gone", kind: "meeting" }), empty);
  assert.deepEqual(dayBrief({ ...model, managed: [] }, row), empty);
  assert.deepEqual(setup({}).brief(), empty);
});

test("Booking uses its own focus and only earlier completed conversations, even on the same day", () => {
  const areaId = "review";
  const { model, brief } = setup({ areas, meetings: [
    meeting("old", { areaId, voiceNext: "Old" }),
    meeting("later", { areaId, date: today, time: "13:00", voiceChange: "Later" }),
    meeting("before", { areaId, date: today, time: "09:00", voiceSupport: "Give me time." }),
    meeting("other", { areaId: "warm", date: today, time: "09:30", voiceLearning: "Other" }),
    meeting("now", { areaId, date: today, time: "10:00", status: "scheduled", voiceChange: "Draft" }),
  ], observations: [
    { areaId, date: today, observation: "First" },
    { areaId, date: today, observation: "Two players answered.", reflection: "PRIVATE", attachment: { name: "PRIVATE" } },
    { areaId: "warm", date: today, observation: "Other" },
  ], commitments: [
    task("later", { areaId, meetingId: "later" }), task("another manager", { areaId, managerId: "someone" }),
    task("closed", { areaId, status: "completed" }), task("ours", { areaId, owner: "shared" }),
    task("earlier but other focus", { areaId: "warm", dueDate: yesterday }),
  ] });
  const before = structuredClone(model);
  const result = brief("now");
  assert.deepEqual(result, { focus: "Player-led review", voice: { text: "Give me time.", date: today },
    observation: { text: "Two players answered.", date: today }, promise: model.plans.coach.commitments[3], agreement: null });
  assert.equal(result.promise, model.plans.coach.commitments[3]);
  assert.deepEqual(model, before);
});

test("An explicit follow-up and its commitment keep their own source meeting", () => {
  const { brief } = setup({ meetings: [
    meeting("initial", { followUpId: "check", actions: "Try one example", notes: "PRIVATE", preparation: "PRIVATE" }),
    meeting("other", { time: "12:00", voiceNext: "Different conversation" }),
    meeting("check", { date: today, status: "scheduled" }),
  ], commitments: [task("other promise", { meetingId: "other" }), task("bring a clip", { meetingId: "initial" })] });
  for (const ref of ["check", "bring a clip"]) {
    const result = brief(ref);
    assert.equal(result.voice, null);
    assert.deepEqual(result.agreement, { text: "Try one example", date: yesterday });
    assert.equal(result.promise.action, "bring a clip");
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|Different conversation/);
  }
});

test("General conversations show the active primary focus, unlinked evidence and the earliest personal promise", () => {
  const { brief } = setup({ areas, meetings: [meeting("last", { notes: "Not a quote", reflections: "Not a quote" })],
    commitments: [task("wait"), task("ask the players", { meetingId: "last", owner: "staff" }), task("review clip", { dueDate: yesterday })],
    observations: [{ date: yesterday, observation: "Waited" }, { date: today, observation: "Other", areaId: "review" }] });
  const result = brief();
  assert.equal(result.focus, "Warm-up");
  assert.equal(result.voice, null);
  assert.deepEqual(result.agreement, { text: "ask the players", date: yesterday });
  assert.deepEqual(result.observation, { text: "Waited", date: yesterday });
  assert.equal(result.promise.id, "review clip");
  assert.equal(brief("wait").promise.id, "wait");
});

test("A selected experiment excludes evidence from another trial, and a missed booking excludes later observations", () => {
  const areaId = "review";
  const { brief } = setup({ areas,
    experiments: [{ id: "trial", areaId, status: "active", reviewDate: today }],
    meetings: [meeting("missed", { areaId, status: "scheduled" })],
    observations: [{ areaId, date: yesterday, observation: "First" },
      { areaId, date: today, experimentId: "trial", observation: "Specific" },
      { areaId, date: today, experimentId: "another", observation: "Latest" }],
  });
  assert.equal(brief("trial").observation.text, "Specific");
  assert.equal(brief("review").observation.text, "Latest");
  assert.equal(brief("missed").observation.text, "First");
});
