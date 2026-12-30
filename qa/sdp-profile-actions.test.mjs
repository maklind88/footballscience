import assert from "node:assert/strict";
import test from "node:test";
import { selectStaff } from "../src/modules/sdp/selectors.mjs";
import { renderPage } from "../src/modules/sdp/pages.mjs";

const today = "2026-12-17";
const meeting = (id, date, status = "scheduled") =>
  ({ id, date, time: "10:00", templateId: "monthly", duration: 15, status });
const commitment = (id, dueDate) =>
  ({ id, dueDate, status: "open", owner: "manager", managerId: "lead", action: "Review the clip" });
const focus = { id: "focus", slot: "primary", name: "Listening", startDate: "2026-11-01", reviewDate: "2027-02-01" };
const trial = { id: "trial", areaId: focus.id, title: "Wait before answering", startDate: "2026-12-01", reviewDate: "2026-12-08" };

function checkAction(plan, label, action, ref) {
  const staff = [{ id: "coach", name: "QA Assistant", canManage: true }];
  const model = selectStaff({ actorId: "lead", staff, plans: { coach: plan }, library: {}, privateNotes: {} }, today);
  const html = renderPage(model, { page: "staff", person: "coach", filters: {} });
  const next = html.match(/\bsd-next\b[\s\S]*?<\/details>/)?.[0];
  assert.ok(next, "The profile should have a next action");
  const options = next.match(/<details\b([^>]*class="[^"]*\bsd-options\b[^"]*"[^>]*)>([\s\S]*?)<\/details>/);
  assert.ok(options, "Other meeting actions should be available on demand");
  assert.doesNotMatch(options[1], /\bopen\b/);
  assert.match(options[2], /data-action="(?:prepare|meeting|conversation)"/);
  const primary = [...next.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)]
    .filter(([, attrs]) => /class="[^"]*\bprimary\b/.test(attrs));
  assert.equal(primary.length, 1);
  const [[button, attrs, title]] = primary;
  assert.ok(!options[2].includes(button), "The primary action must be outside the menu");
  assert.equal(title.trim(), label);
  assert.equal(attrs.match(/data-action="([^"]*)"/)?.[1], action);
  assert.equal(attrs.match(/data-ref="([^"]*)"/)?.[1], ref);
}

test("No booking starts a new conversation even when a future check-in is suggested", () => {
  checkAction({}, "Start conversation", "conversation", "new");
  checkAction({ meetings: [meeting("past", "2026-12-10", "completed"), meeting("void", today, "cancelled")] },
    "Start conversation", "conversation", "new");
});

test("A future booking offers preparation for that specific meeting", () => {
  checkAction({ meetings: [meeting("second", "2027-01-05"), meeting("first", "2026-12-24")] },
    "Prepare conversation", "prepare", "first");
  checkAction({ meetings: [meeting("outside-week", "2027-01-20")] }, "Prepare conversation", "prepare", "outside-week");
});

test("Today's scheduled conversation takes priority over missed meetings and overdue promises", () => {
  checkAction({ meetings: [meeting("missed", "2026-12-09"), meeting("now", today)],
    commitments: [commitment("promise", "2026-12-08")] }, "Start conversation", "conversation", "now");
});

test("Follow up targets the oldest outstanding item even with another booking ahead", () => {
  const meetings = [meeting("later", "2026-12-22"), meeting("missed", "2026-12-15")];
  checkAction({ meetings }, "Follow up", "meeting", "missed");
  checkAction({ meetings, commitments: [commitment("recent", "2026-12-16"), commitment("oldest", "2026-12-10")] },
    "Follow up", "followUp", "oldest");
});

test("A late experiment review and a late follow-up observation open different forms for the same trial", () => {
  const plan = { areas: [focus], commitments: [commitment("recent", "2026-12-16")] };
  checkAction({ ...plan, experiments: [{ ...trial, status: "active" }] }, "Follow up", "reviewExperiment", trial.id);
  checkAction({ ...plan, experiments: [{ ...trial, status: "completed", reviewedAt: "2026-12-09", retentionDate: "2026-12-14" }] },
    "Follow up", "retention", trial.id);
});

test("Staff and preparation skip an overdue booking without losing the follow-up", () => {
  const future = { ...meeting("future", "2027-01-05"), templateId: "quarterly", time: "15:00" };
  const past = meeting("missed", "2026-12-25");
  for (const meetings of [[future, past], [past]]) {
    const staff = [{ id: "coach", name: "QA Assistant", canManage: true }];
    const model = selectStaff({ actorId: "lead", staff, plans: { coach: { meetings } }, library: {}, privateNotes: {} }, "2026-12-30");
    const page = person => renderPage(model, { page:"staff", person, filters:{} });
    assert.equal(model.rows[0].nextBooked?.id, meetings.length === 2 ? "future" : undefined);
    assert.match(page("coach"), /data-action="meeting" data-ref="missed"[^>]*>Follow up/);
    assert.doesNotMatch(page(""), /25 Dec 2026/);
    assert.doesNotMatch(page("coach"), /data-action="prepare" data-ref="missed"/);
    if (meetings.length === 2) {
      assert.match(page(""), /5 Jan 2027 · 15:00/);
      assert.match(page("coach"), /data-action="prepare" data-ref="future"/);
      assert.equal(model.rows[0].suggestion.templateId, "quarterly");
    }
  }
});
