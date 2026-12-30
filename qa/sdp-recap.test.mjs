import test from "node:test";
import assert from "node:assert/strict";
import { applyCommand } from "../src/modules/sdp/domain.mjs";
import { selectStaff } from "../src/modules/sdp/selectors.mjs";
import { recap, savedConversation } from "../src/modules/sdp/recap.mjs";

const today = "2026-12-17";
const next = "2027-01-14";
const actorId = "coach";
const person = "member";
const appointment = { id: "appointment", date: today, time: "10:00", templateId: "monthly", duration: 15, status: "scheduled" };
const model = plan => selectStaff({
  teamId: "team", actorId, admin: true,
  staff: [{ id: person, name: "Maya Ellis", canManage: true }, { id: "other", name: "SECRET", canManage: true }],
  plans: { [person]: plan }, privateNotes: { [person]: { notes: [{ body: "SECRET" }] } },
}, today);

function complete(document = {}, values = {}) {
  const command = {
    type: "meeting", status: "completed", date: today, time: "10:00", duration: 15,
    templateId: "monthly", notes: "SECRET", reflections: "SECRET", decisions: "",
    nextDate: next, theirStep: "Watch <video> & discuss", myStep: "Send the clip", ...values,
  };
  const before = model({ version: 0, ...document });
  const saved = applyCommand({ document: before.managed[0].plan, command, actorId, now: today + "T13:00:00Z" });
  const after = model({ ...saved, version: saved.version + 1 });
  const meeting = savedConversation(before, after, person, command);
  assert.ok(meeting);
  const row = after.managed[0];
  return { before, after, row, meeting, command, html: recap(after, row, meeting) };
}

test("new conversation displays only its saved steps, real follow-up and navigation", () => {
  const { html, meeting } = complete({
    commitments: [{ meetingId: "old", action: "SECRET", owner: "staff", status: "open", dueDate: today }],
  }, { preparation: "SECRET", approvePreparation: true });
  assert.match(html, /<h2 [^>]*>What we agreed<\/h2>/);
  assert.match(html, /Maya’s next step[^]*14 Jan 2027[^]*Watch &lt;video&gt; &amp; discuss/);
  assert.match(html, /My next step[^]*Send the clip/);
  assert.match(html, /Next conversation[^]*14 Jan 2027 · 10:00/);
  assert.doesNotMatch(html, /SECRET|<video>|dialog/);
  assert.ok(html.includes('data-action="reflection" data-ref="' + meeting.id + '" data-person="member"'));
  assert.match(html, /data-action="person" data-ref="member"[^>]*>View profile/);
  assert.match(html, /data-action="page" data-ref="overview"[^>]*class="primary">Back to Today/);
});

test("a decision alone confirms only the saved agreement and keeps notes and preparation private", () => {
  const { html } = complete({}, { nextDate: "", myStep: "", theirStep: "", preparation: "SECRET",
    discovery: "SECRET", decisions: "Vi behåller samma uppvärmning. <A & B>" });
  assert.match(html, /What we agreed/);
  assert.match(html, /Decision<\/dt><dd>Vi behåller samma uppvärmning. &lt;A &amp; B&gt;/);
  assert.doesNotMatch(html, /SECRET|<A & B>|Next conversation|next step|Conversation complete/);
});

test("scheduled and preparation-reserved IDs must match the completed meeting", () => {
  for (const key of ["id", "bookingId"]) {
    const { before, after, meeting, command } = complete(
      key === "id" ? { meetings: [appointment] } : {}, { [key]: appointment.id });
    assert.equal(meeting.id, appointment.id);
    assert.equal(savedConversation(before, after, person, { ...command, [key]: "different" }), null);
  }
});

test("independent appointment uses its own time, cancelled or unrelated bookings are omitted", () => {
  const { after, row, meeting, html } = complete({ meetings: [{ ...appointment, date: next, time: "16:30" }] });
  assert.equal(meeting.followUpId, undefined);
  assert.match(html, /14 Jan 2027 · 16:30/);
  const booking = row.scheduled[0];
  for (const change of [{ status: "cancelled" }, { areaId: "another" }, { date: "2027-01-15" }]) {
    Object.assign(booking, { status: "scheduled", areaId: "", date: next }, change);
    assert.doesNotMatch(recap(after, row, meeting), /Next conversation/);
  }
});

test("unbooked steps retain their due date and distinguish the assigned manager from me", () => {
  const { html } = complete({ managerId: "another-manager" }, {
    nextDate: "", stepDue: next, commitments: [
      { owner: "shared", action: "Review together", dueDate: today },
      { owner: "manager", action: "Run session", dueDate: next },
    ],
  });
  assert.match(html, /Shared next step[^]*17 Dec 2026[^]*Review together/);
  assert.match(html, /Manager’s next step[^]*Run session/);
  assert.match(html, /My next step[^]*14 Jan 2027[^]*Send the clip/);
  assert.doesNotMatch(html, /Next conversation|another-manager/);
  const empty = complete({}, { nextDate: "", myStep: "", theirStep: "" });
  assert.match(empty.html, /Conversation complete/);
  assert.doesNotMatch(empty.html, /No next steps or booking|sd-recap-facts/);
  assert.doesNotMatch(empty.html, /SECRET|Next conversation|What we agreed/);
});

test("a stale, skipped or ambiguous snapshot cannot confirm a save", () => {
  const { before, after, command, row, meeting } = complete();
  assert.equal(savedConversation(before, before, person, command), null);
  assert.equal(savedConversation(after, model({ ...row.plan, version: 2 }), person, command), null);
  assert.equal(savedConversation(before, model({ ...row.plan, version: 2 }), person, command), null);
  const duplicate = { ...meeting, id: "duplicate" };
  row.plan.meetings.push(duplicate);
  assert.equal(savedConversation(before, after, person, command), null);
  Object.assign(duplicate, { id: meeting.id, status: "cancelled" });
  assert.equal(savedConversation(before, after, person, command), null);
});

test("changed access, actor, team, person, meeting or command never confirms a save", () => {
  const { before, after, command, row, meeting } = complete();
  for (const patch of [{ teamId: "away" }, { actorId: "other" }, { admin: false }, { managed: [] }]) {
    assert.equal(savedConversation(before, { ...after, ...patch }, person, command), null);
  }
  for (const patch of [{ date: next }, { time: "14:30" }, { areaId: "other" }, { type: "private" }, { status: "scheduled" }]) {
    assert.equal(savedConversation(before, after, person, { ...command, ...patch }), null);
  }
  assert.equal(savedConversation(before, after, "other", command), null);
  assert.equal(recap(after, after.managed[1], meeting), "");
  assert.equal(recap(before, row, meeting), "");
  assert.equal(recap(after, row, { ...meeting }), "");
  row.staff.canManage = false;
  assert.equal(recap(after, row, meeting), "");
  assert.equal(savedConversation(before, after, person, command), null);
});
