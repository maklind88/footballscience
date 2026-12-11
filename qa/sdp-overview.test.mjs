import assert from "node:assert/strict";
import test from "node:test";
import { selectStaff } from "../src/modules/sdp/selectors.mjs";
import { dueSoon } from "../src/modules/sdp/reminders.mjs";
import { calendarFile, suggestFollowUp } from "../src/modules/sdp/meeting.mjs";
import { renderPage } from "../src/modules/sdp/pages.mjs";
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
