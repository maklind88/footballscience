import assert from "node:assert/strict";
import test from "node:test";
import { leadershipSummary, reflectionBody } from "../src/modules/sdp/leadership.mjs";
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
