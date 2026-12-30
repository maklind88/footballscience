import { matchingGuide } from "../src/modules/sdp/priorities.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { applyCommand } from "../src/modules/sdp/domain.mjs";
import { resolveLibrary } from "../src/modules/sdp/library.mjs";
import { prepareConversation } from "../src/modules/sdp/guidance.mjs";
import { nextMeeting } from "../src/modules/sdp/process.mjs";

const today = "2026-09-10";
const actorId = "manager";
const run = (document, command, day = today, library = {}) => applyCommand({
  document, command, actorId, staffIds: [actorId, "peer"], now: day + "T09:30:00.000Z", library,
});
const rejects = (command, document = {}) => assert.throws(() => run(document, command), { status: 400 });
const area = {
  type: "area", slot: "primary", competencyId: "communication", strength: true,
  current: "Concise briefings", desired: "More player voices", why: "Make instructions clearer",
  actions: "Ask before explaining", support: "A second observer", status: "Identified",
  startDate: today, reviewDate: "2026-10-12",
};
const custom = { ...area, slot: "secondary", competencyId: "", name: "Reviewing first touches", strength: false };
const initial = {
  type: "meeting", templateId: "initial", date: today, time: "09:00", duration: 45, status: "completed",
};
const commitment = { type: "commitment", action: "Watch practice", owner: "manager", dueDate: "2026-10-01" };

test("Season journey from first meeting to archived focus preserves evidence and follow-ups", () => {
  let plan = run({}, { type: "assign", managerId: actorId });
  plan = run(plan, {
    type: "profile", department: "Coaching", role: "Head Coach", responsibilities: "Brief the group",
    ambitions: "Lead a session", strengths: "Clarity", opportunities: "Player dialogue", support: "Peer input",
  });
  assert.equal(plan.profile.ambitions, "Lead a session");
  const library = resolveLibrary();
  assert.deepEqual(nextMeeting(plan, library.templates, today), { templateId: "initial", date: today });
  plan = run(plan, area);
  plan = run(plan, custom);
  const areaId = plan.areas[0].id;
  const brief = prepareConversation({ plan, today, ...library });
  assert.match(brief.questions.join(" "), /Lead a session/);
  assert.equal(plan.areas[0].name, "Communication");
  assert.equal(plan.areas[0].strength, true);

  const scheduled = run(plan, { ...initial, areaId, status: "scheduled", preparation: "Unapproved" });
  assert.equal(scheduled.meetings[0].preparation, "");
  const firstId = scheduled.meetings[0].id;
  plan = run(scheduled, {
    ...initial, areaId, id: firstId, reflections: "The group asked about restarts",
    discovery: "Pausing creates room for ideas", decisions: "Invite two voices", actions: "Try a silent pause",
    commitments: [{ ...commitment, areaId }, { ...commitment, areaId, action: "Invite a player", owner: "staff" }],
    nextDate: "2026-10-10", approveUpdate: true, areaStatus: "Working on it",
    approvePreparation: true, preparation: "Ask about the latest session",
  });
  assert.equal(scheduled.meetings[0].status, "scheduled");
  assert.equal(plan.meetings.length, 2);
  assert.equal(plan.meetings[0].preparation, "Ask about the latest session");
  assert.equal(plan.meetings[0].followUpId, plan.meetings[1].id);
  assert.equal(plan.meetings[1].templateId, "monthly");
  assert.equal(plan.commitments.length, 2);
  assert.ok(plan.commitments.every(c => c.meetingId === firstId && c.areaId === areaId && c.status === "open"));
  const focus = plan.areas.find(a => a.id === areaId);
  assert.equal(focus.status, "Working on it");
  assert.equal(focus.actions, area.actions + "\nTry a silent pause");
  assert.equal(focus.current, area.current);
  assert.equal(plan.areas.find(a => a.slot === "secondary").status, "Identified");

  const attachment = { id: crypto.randomUUID(), mime: "video/mp4", name: "briefing.mp4", size: 42000 };
  plan = run(plan, {
    type: "observation", areaId, date: "2026-09-15", observation: "Three players contributed",
    reflection: "They may have needed time", question: "What did you hear?", attachment,
  }, "2026-09-16");
  assert.deepEqual(plan.observations[0].attachment, attachment);
  assert.equal(plan.history.find(e => e.type === "Observation").details, "Three players contributed");
  assert.ok(plan.history.some(e => e.type === "Reflection" && e.details === "They may have needed time"));
  assert.ok(plan.history.some(e => e.type === "Evidence" && e.reference === plan.observations[0].id));
  const next = prepareConversation({ plan, today: "2026-10-10", meeting: plan.meetings[1], ...library });
  assert.match(next.last, /Pausing creates room/);
  assert.match(next.followUp, /What did you hear/);
  assert.match(next.followUp, /Watch practice/);
  assert.match(next.followUp, /Invite a player/);
  assert.match(next.summary, /Three players contributed/);
  plan = run(plan, {
    ...plan.meetings[1], type: "meeting", status: "completed", approveUpdate: true,
    areaStatus: "Progressing", evidence: "Three players contributed", reviewDate: "2026-11-20",
  }, "2026-10-10");
  assert.equal(plan.commitments.length, 2);
  const reviewed = plan.areas.find(a => a.id === areaId);
  assert.equal(reviewed.reviewDate, "2026-11-20");
  assert.equal(reviewed.evidence, "Three players contributed");
  assert.equal(reviewed.status, "Progressing");
  for (const c of plan.commitments) {
    plan = run(plan, { type: "followUp", id: c.id, status: "completed" }, "2026-10-11");
  }
  plan = run(plan, { ...reviewed, type: "area", status: "Established" }, "2026-11-20");
  plan = run(plan, { type: "archive", id: areaId, details: "Used in match preparation" }, "2026-11-20");
  const archived = plan.areas.find(a => a.id === areaId);
  assert.match(archived.archivedAt, /^2026-11-20/);
  assert.equal(archived.evidence, "Three players contributed");
  const journey = plan.history.filter(e => e.areaId === areaId);
  for (const type of ["Area", "Meeting", "Observation", "Reflection", "Evidence", "Commitment", "Milestone", "Completed"]) {
    assert.ok(journey.some(e => e.type === type), type);
  }
  assert.deepEqual(journey.filter(e => e.type === "Status").map(e => e.details),
    ["Identified → Working on it", "Working on it → Progressing", "Progressing → Established"]);
  assert.match(journey.at(-1).details, /Used in match preparation/);
  assert.equal(new Set(plan.history.map(e => e.id)).size, plan.history.length);
  assert.ok(plan.history.every(e => e.actorId === actorId && e.recordedAt));
  rejects({ ...area, id: areaId }, plan);
  rejects({ type: "archive", id: areaId }, plan);
  const renewed = run(plan, { ...area, competencyId: "leadership", startDate: "2027-01-01",
    reviewDate: "2027-02-01" }, "2027-01-01");
  assert.equal(renewed.areas.filter(a => !a.archivedAt).length, 2);
  assert.deepEqual(renewed.history.slice(0, -1), plan.history);
});

test("Only two distinct active focus slots can exist and stale edits cannot replace another area", () => {
  const single = run({}, area);
  rejects({ ...custom, name: "  COMMUNICATION " }, single);
  const full = run(single, custom);
  rejects({ ...custom, slot: "primary", name: "Third focus" }, full);
  rejects({ ...custom, name: "Another focus" }, full);
  rejects({ ...area, id: full.areas[0].id, slot: "secondary" }, full);
  rejects({ ...area, id: "missing" }, full);
  assert.equal(full.areas.length, 2);
  assert.deepEqual(full.areas[0], single.areas[0]);
});

test("Unapproved suggestions cannot alter the plan or become formal preparation", () => {
  const plan = run({}, area);
  const proposed = {
    ...initial, areaId: plan.areas[0].id, actions: "An agreed action", areaStatus: "Established",
    evidence: "Private draft", preparation: "Private draft", reviewDate: "2026-12-10",
  };
  for (const approval of [undefined, false, "true", 1]) {
    const result = run(plan, { ...proposed, approveUpdate: approval, approvePreparation: approval });
    assert.deepEqual(result.areas, plan.areas);
    assert.equal(result.meetings[0].actions, "An agreed action");
    assert.doesNotMatch(JSON.stringify(result), /Private draft/);
  }
  rejects({ ...proposed, approveUpdate: true, status: "scheduled" }, plan);
  rejects({ ...proposed, approveUpdate: true, areaStatus: "Rated" }, plan);
  rejects({ ...proposed, approvePreparation: true, preparation: " " }, plan);
  const closed = run(plan, proposed);
  rejects({ ...proposed, id: closed.meetings[0].id }, closed);
});

test("Private preparation and leader reflections stay separate from feedback and formal history", () => {
  const plan = run({}, { ...initial, notes: "Formal notes" });
  const meetingId = plan.meetings[0].id;
  let privateDoc = run({}, { type: "private", kind: "preparation", meetingId, body: "Private ideas" });
  privateDoc = run(privateDoc, { type: "private", kind: "reflection", meetingId, body: "Private reflection" });
  assert.equal(privateDoc.notes.length, 2);
  assert.ok(privateDoc.notes.every(note => note.id && note.meetingId === meetingId && note.createdAt));
  assert.equal(privateDoc.history, undefined);
  assert.doesNotMatch(JSON.stringify(privateDoc), /Formal notes/);
  const shared = run(plan, { type: "share", sharedFeedback: "Ask for peer input", privateDoc, notes: privateDoc.notes });
  assert.equal(shared.sharedFeedback, "Ask for peer input");
  assert.doesNotMatch(JSON.stringify(shared), /Private/);
  const withdrawn = run(shared, { type: "share", sharedFeedback: "" });
  assert.equal(withdrawn.sharedFeedback, "");
  assert.equal(withdrawn.history.at(-1).type, "Feedback");
  assert.equal(withdrawn.meetings[0].notes, "Formal notes");
});

test("Commitments retain original responsibility, rescheduling history and closure dates", () => {
  const plan = run({}, { type: "assign", managerId: "peer" });
  const opened = run(plan, { ...commitment, owner: "shared", managerId: "forged", completedDate: today });
  const { id, managerId } = opened.commitments[0];
  assert.equal(managerId, "peer");
  assert.equal(opened.commitments[0].completedDate, "");
  const move = { type: "followUp", id, status: "open", dueDate: "2026-10-09", details: "Fixture moved" };
  const moved = run(opened, move);
  assert.equal(moved.commitments[0].dueDate, move.dueDate);
  assert.equal(opened.commitments[0].dueDate, commitment.dueDate);
  assert.match(moved.history.at(-1).details, /2026-10-01.*2026-10-09\nFixture moved/);
  rejects(move, moved);
  const closed = run(moved, { type: "followUp", id, status: "completed" }, "2026-10-05");
  assert.equal(closed.commitments[0].completedDate, "2026-10-05");
  assert.equal(closed.history.filter(e => e.reference === id).length, 3);
  rejects({ type: "followUp", id, status: "cancelled" }, closed);
  const cancelled = run(moved, { type: "followUp", id, status: "cancelled", details: "Replaced by visit" });
  assert.equal(cancelled.commitments[0].completedDate, "");
  assert.match(cancelled.history.at(-1).details, /Replaced by visit/);
  rejects(move, cancelled);
});

test("Team overrides edit shared competencies once and do not mutate the starter library", () => {
  const original = resolveLibrary();
  const base = original.competencies.find(c => c.id === "session-design");
  const edit = { type: "library", kind: "competencies", ...base, questions: ["What changed after the restart?"] };
  let library = run({}, edit);
  assert.equal(library.competencies.length, 1);
  assert.equal(resolveLibrary(library).competencies.length, original.competencies.length);
  assert.deepEqual(library.competencies[0].departments, ["Coaching", "Goalkeeping"]);
  assert.deepEqual(library.competencies[0].questions, edit.questions);
  assert.notDeepEqual(resolveLibrary().competencies.find(c => c.id === base.id).questions, edit.questions);
  library = run(library, { type: "library", kind: "departments", name: "Academy" });
  library = run(library, { type: "library", kind: "roles", name: "Academy Lead" });
  const add = { ...edit, id: undefined, name: "Unit practice", departments: ["Academy", "Coaching"] };
  library = run(library, add);
  const customId = library.competencies.at(-1).id;
  const plan = run({}, { ...area, competencyId: customId }, today, library);
  assert.equal(plan.areas[0].name, "Unit practice");
  assert.deepEqual(library.roles, ["Academy Lead"]);
  assert.equal(resolveLibrary().departments.includes("Academy"), false);
  rejects({ type: "library", kind: "roles", name: "  ACADEMY LEAD " }, library);
  rejects({ type: "library", kind: "departments", name: "coaching" }, library);
  rejects({ ...edit, name: "Leadership" }, library);
  rejects({ ...edit, departments: ["Unknown department"] }, library);
  rejects({ ...edit, id: "missing" }, library);
  rejects({ ...edit, opportunities: [] }, library);
  rejects({ ...edit, category: "Other" }, library);
  const monthly = original.templates.find(t => t.id === "monthly");
  const template = { type: "library", kind: "templates", ...monthly, duration: 25, interval: 2,
    frequency: "Every two months", questions: ["What did you try?"] };
  library = run(library, template);
  const templates = resolveLibrary(library).templates;
  assert.equal(templates.find(t => t.id === "monthly").duration, 25);
  assert.deepEqual(nextMeeting(run({}, initial), templates, today), { templateId: "monthly", date: "2026-11-10" });
  rejects({ ...template, duration: 0 }, library);
  rejects({ ...template, interval: 0 }, library);
  rejects({ ...template, questions: ["  "] }, library);
});

test("Browser inputs cannot replace the stored version, audit actor, assignment or collections", () => {
  const base = run({ version: 9 }, { type: "assign", managerId: "peer" });
  const forged = {
    actorId: "other", managerId: "other", version: 999, id: "overridden",
    areas: [area], history: [], commitments: [commitment], unknown: "unexpected",
  };
  const plan = run(base, { type: "profile", ...forged, strengths: "Listening" });
  assert.equal(plan.version, 9);
  assert.equal(plan.managerId, "peer");
  assert.deepEqual(plan.areas, []);
  assert.deepEqual(plan.commitments, []);
  assert.equal(plan.history.length, 2);
  assert.equal(plan.history.at(-1).actorId, actorId);
  assert.equal(plan.profile.strengths, "Listening");
  assert.doesNotMatch(JSON.stringify(plan), /unexpected|overridden/);
  const observed = run(plan, { type: "observation", ...forged, date: today, observation: "  Asked a question  " });
  assert.equal(observed.observations[0].actorId, actorId);
  assert.equal(observed.observations[0].areaId, "");
  assert.equal(observed.observations[0].observation, "Asked a question");
  assert.notEqual(observed.observations[0].id, forged.id);
  const removed = run(observed, { type: "assign", managerId: "" });
  assert.equal(removed.managerId, "");
});

test("Malformed commands and invalid references fail without accepting part of a meeting", () => {
  for (const input of [
    null, [], "profile", {}, { type: "replace" }, { type: "assign", managerId: "missing" },
    { type: "profile", strengths: "x".repeat(4001) }, { type: "profile", support: "a\u0000b" },
    { type: "library", kind: "unknown", name: "Invalid" },
    { type: "private", kind: "plan", body: "Hidden" }, { type: "private", kind: "reflection", body: "" },
    { ...area, slot: "third" }, { ...area, status: "Excellent" }, { ...area, competencyId: "unknown" },
    { ...area, reviewDate: "2026-09-01" }, { ...area, startDate: "2026-02-29" },
    { ...commitment, action: "" }, { ...commitment, owner: "other" }, { ...commitment, areaId: "unknown" },
    { type: "followUp", id: "unknown", status: "completed" },
    { type: "observation", date: today, areaId: "unknown", observation: "Player spoke" },
    { type: "observation", date: today, observation: "Player spoke", attachment: { size: 52428801 } },
    { ...initial, time: "24:00" }, { ...initial, templateId: "unknown" }, { ...initial, duration: 4 },
    { ...initial, status: "scheduled", commitments: [commitment] }, { ...initial, commitments: Array(13).fill(commitment) },
  ]) rejects(input);
  const untouched = run({}, area);
  const snapshot = structuredClone(untouched);
  rejects({ ...initial, commitments: [commitment, { ...commitment, owner: "invalid" }] }, untouched);
  rejects({ ...initial, commitments: [commitment], approveUpdate: true, areaId: untouched.areas[0].id,
    areaStatus: "Established", reviewDate: "2024-01-01" }, untouched);
  assert.deepEqual(untouched, snapshot);
});

test("Linking a quick observation preserves the original evidence, authorship and day", () => {
  let plan = run({}, { type: "observation", observation: "Player answered", date: today, reflection: "Wait again" });
  const original = plan.observations[0];
  plan = run(plan, area);
  const cmd = { type: "linkObservation", id: original.id, areaId: plan.areas[0].id };
  assert.throws(() => run(plan, { ...cmd, areaId: "other" }));
  assert.throws(() => run(plan, { ...cmd, id: "other" }));
  const updated = run(plan, cmd);
  assert.deepEqual(updated.observations[0], { ...original, areaId: cmd.areaId });
  assert.equal(updated.history.filter(h => h.reference === original.id && h.areaId === cmd.areaId).length, 2);
  assert.throws(() => run(updated, cmd));
  assert.throws(() => run(run(plan, { type: "archive", id: cmd.areaId }), cmd));
});

test("Experiments, reviews and evidence are scoped to one active focus, never rating the person", () => {
  let plan = run({}, area);
  const areaId = plan.areas[0].id;
  const trial = { type: "experiment", areaId, title: "Wait", behaviour: "Observe a pause", evidence: "Second reply",
    startDate: today, reviewDate: "2026-09-17", activity: "training", actorId: "fake", status: "completed" };
  rejects({ ...trial, areaId: "unrelated" }, plan);
  rejects({ ...trial, reviewDate: "2026-09-09" }, plan);
  plan = run(plan, trial);
  const { id, status, actorId: author } = plan.experiments[0];
  assert.equal(author, actorId);
  assert.equal(status, "active");
  const observation = { type: "observation", date: today, observation: "Player answered twice", experimentId: id, areaId };
  rejects({ ...area, id: areaId, startDate: "2026-09-11" }, plan);
  rejects({ ...observation, date: "2026-09-11" }, plan);
  rejects({ ...observation, areaId: "" }, plan);
  rejects({ ...observation, experimentId: "fake" }, plan);
  plan = run(plan, observation);
  assert.equal(plan.observations[0].experimentId, id);
  rejects({ ...trial, id, startDate: "2026-09-12" }, plan);
  rejects({ type: "archive", id: areaId }, plan);
  const review = { type: "reviewExperiment", id, happened: "Two replies", learned: "Wait", keep: "Pause", change: "Timing" };
  const future = run({ areas: plan.areas }, { ...trial, startDate: "2026-09-12" });
  const early = { ...review, id: future.experiments[0].id };
  rejects(early, future);
  assert.equal(run(future, { ...early, cancel: true }).experiments[0].learned, "Wait");
  plan = run(plan, review);
  assert.equal(plan.experiments[0].learned, "Wait");
  assert.equal(plan.areas[0].status, "Identified");
  rejects(review, plan);
  rejects(observation, plan);
  assert.equal(run(plan, { type: "archive", id: areaId }).experiments[0].status, "completed");
});

test("Preparation questions are validated and stay out of formal writes", () => {
  const cmd = { type: "private", kind: "preparation", templateId: "initial", body: "Draft", questions: ["One", "Two", "Three"] };
  assert.deepEqual(run({}, cmd).notes[0].questions, cmd.questions);
  rejects({ ...cmd, questions: ["one"] });
  rejects({ ...cmd, questions: ["one", "two", " "] });
  assert.equal(run({}, { ...initial, questions: cmd.questions }).meetings[0].questions, undefined);
});

test("Staff Voice is entered explicitly and never copied to a follow-up or shared feedback", () => {
  const cmd = { ...initial, voiceLearning: " I gave them time ", voiceChange: "We waited",
    voiceNext: "Try in a match", voiceSupport: "Show a clip", nextDate: "2026-10-10" };
  const result = run({}, cmd);
  assert.equal(result.meetings[0].voiceLearning, "I gave them time");
  assert.equal(result.meetings[0].voiceSupport, cmd.voiceSupport);
  assert.equal(result.meetings[1].voiceLearning, undefined);
  assert.doesNotMatch(result.sharedFeedback || "", /Show a clip/);
  rejects({ ...cmd, voiceSupport: "a".repeat(4001) });
});

test("Closing creates linked steps once for the person and signed-in leader, including without a booking", () => {
  const base = { managerId: "different" };
  const cmd = { ...initial, myStep: "Bring footage", theirStep: "Choose the clip", nextDate: "2026-09-28" };
  const plan = run(base, cmd);
  assert.equal(plan.commitments.length, 2);
  assert.equal(plan.commitments[1].managerId, actorId);
  assert.equal(plan.commitments[0].dueDate, cmd.nextDate);
  assert.ok(plan.commitments.every(c => c.meetingId === plan.meetings[0].id));
  const alone = run(base, { ...cmd, nextDate: "", stepDue: "2026-09-20" });
  assert.equal(alone.meetings.length, 1);
  assert.equal(alone.commitments[1].dueDate, "2026-09-20");
  rejects({ ...cmd, nextDate: "" }, base);
  rejects({ ...cmd, status: "scheduled", nextDate: "" }, base);
});

test("An older booking form preserves existing Staff Voice answers", () => {
  const before = run({}, { ...initial, status: "scheduled", voiceLearning: "Give them time" });
  const after = run(before, { ...initial, id: before.meetings[0].id });
  assert.equal(after.meetings[0].voiceLearning, "Give them time");
  assert.equal(after.meetings[0].completedBy, actorId);
});

test("Deleting a closed conversation clears its history and detaches commitments without cancelling follow-ups", () => {
  const initial = { type: "meeting", templateId: "initial", date: today, time: "11:15", duration: 45 };
  const draft = run({}, { ...initial, status: "scheduled", notes: "Earlier draft", reflections: "Draft idea" });
  const id = draft.meetings[0].id;
  const command = { type: "deleteMeeting", id };
  assert.throws(() => run(draft, command), /Cancel a scheduled/);
  const plan = run(draft, { ...initial, id, status: "completed", nextDate: "2026-10-01",
    notes: "Meeting notes", decisions: "Private decision", reflections: "What we learned", myStep: "Plan the session" });
  const next = plan.meetings[1];
  assert.equal(next.id, plan.meetings[0].followUpId);
  assert.equal(plan.history.find(h => h.details === "What we learned").reference, id);
  // Simulate earlier unlinked reflection entries and an unrelated reflection on the same day.
  for (const event of plan.history) if (event.type === "Reflection") event.reference = "";
  const standalone = { ...plan.history.at(-1), type: "Reflection", reference: "", details: "Standalone" };
  plan.history.push(standalone);
  const result = run(plan, command);
  assert.deepEqual(result.meetings, [next]);
  assert.deepEqual(result.commitments, [{ ...plan.commitments[0], meetingId: "" }]);
  assert.deepEqual(result.history, plan.history.filter(h => h.reference !== id && (h.type !== "Reflection" || h === standalone)));
  assert.doesNotMatch(JSON.stringify(result), /Earlier draft|Draft idea|Meeting notes|Private decision|What we learned/);
  assert.equal(plan.meetings.length, 2);
  assert.throws(() => run(result, command), /Refresh/);
});

test("Deleting a follow-up unlinks only its source, including a cancelled booking, and cannot revive a private guide", () => {
  for (const status of ["completed", "cancelled"]) {
    const source = { id: "source", status: "completed", notes: "Keep me", nextDate: today, followUpId: "gone" };
    const gone = { id: "gone", templateId: "initial", areaId: "", status, date: today };
    const peer = { id: "keep", status, date: today, notes: "Another conversation" };
    const plan = run({ meetings: [source, gone, peer] }, { type: "deleteMeeting", id: gone.id });
    assert.deepEqual(plan.meetings, [{ id: "source", status: "completed", notes: "Keep me", nextDate: "" }, peer]);
    const guide = { kind: "preparation", bookingId: gone.id, templateId: "initial", areaId: "", questions: ["Private"], afterId: "" };
    const model = { privateNotes: { subject: { notes: [guide] } } };
    const row = { plan, staff: { id: "subject" } };
    assert.equal(matchingGuide(model, row, { templateId: "initial" }), undefined);
    assert.throws(() => run(plan, { type: "meeting", templateId: "initial", bookingId: gone.id }), /deleted/);
    assert.throws(() => run({ meetings: [gone, gone] }, { type: "deleteMeeting", id: gone.id }), /Refresh/);
  }
});

test("Short measured conversations cannot shorten a scheduled meeting or a template", () => {
  const measured = { ...initial, duration: 1, measured: true };
  assert.equal(run({}, measured).meetings[0].duration, 1);
  for (const duration of [0, 1.5, 481]) rejects({ ...measured, duration });
  rejects({ ...measured, status: "scheduled" });
  const booked = run({}, { ...initial, status: "scheduled" });
  rejects({ ...measured, id: booked.meetings[0].id }, booked);
});
