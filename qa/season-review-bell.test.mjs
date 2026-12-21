import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { bindSeasonReviewReminders, reviewRows } from "../src/modules/platform/season-review-reminders.mjs";
import { createReminderHistory, reminderKey } from "../src/modules/platform/coach-reminders.mjs";

const today = "2027-03-01";
const dated = {
  id: "follow-up", receipt: "a".repeat(64), seasonId: "current", title: "Private coaching point",
  startsOn: "2027-01-01", endsOn: "2027-12-31", dueDate: today, nextMatch: null,
};
const match = { ...dated, id: "match", dueDate: "", nextMatch: 5, receipt: "b".repeat(64) };
const matches = Array.from({ length: 10 }, (_, i) => ({
  id: "m" + i, type: "match", date: "2027-01-" + String(i + 1).padStart(2, "0"),
}));

test("The bell prompts once per occurrence and keeps no private title, date, or source ID in history", () => {
  const saved = new Map();
  const history = createReminderHistory({ localStorage: { getItem: key => saved.get(key), setItem: (k,v) => saved.set(k,v) } });
  const rows = reviewRows([dated, { ...dated, dueDate: "2027-03-02" }, match], today, matches);
  assert.equal(rows.length, 2);
  assert.match(rows[0].detail, /Due today/);
  assert.match(rows[1].detail, /Has match 5 been played/);
  assert.equal(history.unread("owner", rows.concat(rows)).length, 2);
  history.acknowledge("owner", rows, today);
  assert.deepEqual(history.unread("owner", rows), []);
  assert.doesNotMatch([...saved.values()].join(""), /coaching|2027|follow-up|match|season|review/i);
  assert.deepEqual(JSON.parse(reminderKey(rows[0])), ["private", dated.receipt]);
  const next = reviewRows([{ ...dated, dueDate: "2027-03-08", receipt: "f".repeat(64) },
    { ...match, nextMatch: 10, receipt: "c".repeat(64) }], "2027-03-09", matches);
  assert.equal(history.unread("owner", next).length, 2);
  assert.match(next[0].detail, /8 Mar 2027/);
});

test("Only distinct elapsed fixtures inside the item's season count towards each scheduled milestone", () => {
  const four = matches.slice(0,4);
  const count = (...more) => reviewRows([match], today, [...four, ...more]).length;
  const fifth = matches[4];
  for (const extra of [four[0], { ...fifth, date: "2026-12-31" }, { ...fifth, date: today },
    { ...fifth, date: "2027-03-02", status: "final" }, { ...fifth, type: "training" },
    { ...fifth, date: "2027-02-30" }, { ...fifth, archivedAt: today },
    ...["cancelled","canceled","postponed","deleted","archived","draft"].map(status => ({ ...fifth, status }))]) {
    assert.equal(count(extra), 0);
  }
  assert.equal(count(fifth), 1);
  assert.equal(count({ ...fifth, date: today, status: "played" }), 1);
  assert.equal(reviewRows([{ ...match, nextMatch: 10 }], today, matches.slice(0,9)).length, 0);
  assert.equal(reviewRows([match], "2028-01-02", [...four, { ...fifth, date: "2028-01-01" }]).length, 0);
});

function fixture() {
  const state = { today, teamId: "team", actorId: "owner", home: true, schedule: true, changes: 0, requests: [] };
  const payload = { ok: true, actorId: "owner", teamId: "team", clubId: "club", reminders: [dated, match] };
  const win = Object.assign(new EventTarget(), {
    document: new EventTarget(), platformAuthStore: { getCurrentUser: () => ({ id: state.actorId }) },
    fetch: (url, options) => new Promise(resolve => state.requests.push({ url, options,
      finish: (data = payload) => resolve({ ok: true, json: async () => data }) })),
  });
  const review = bindSeasonReviewReminders({
    win, api: {
      getActive: () => state.home ? "home" : "idp",
      dashboard: { getHomeTeamId: () => state.teamId, getTodayValue: () => state.today },
      getSchedule: () => { assert.equal(state.schedule, true); return { events: matches }; },
    },
    scope: () => state.actorId && ({ actorId: state.actorId, teamId: "", key: state.actorId }),
    getAuthToken: async () => "fixture", getSafeWorkspaceId: id => state.schedule ? id : null,
    open: (key, target) => { state.opened = { key, target }; },
    owner: () => state.actorId, onChange: () => { state.changes++; },
  });
  return { review, state, win, payload };
}

test("Changing accounts or teams discards late responses and prevents stale activation", async () => {
  const { review, state, payload } = fixture();
  assert.deepEqual(review.rows(), []);
  await settle();
  const first = state.requests[0];
  assert.equal(first.options.cache, "no-store");
  assert.equal(first.url, "/api/season-review?reminders=1&today=2027-03-01");
  state.actorId = "second";
  review.rows();
  assert.equal(first.options.signal.aborted, true);
  await settle();
  first.finish();
  state.requests[1].finish();
  await settle();
  assert.deepEqual(review.rows(), []);
  state.teamId = "unrelated";
  review.rows();
  await settle();
  state.requests[2].finish({ ...payload, actorId: "second" });
  await settle();
  assert.deepEqual(review.rows(), []);
  review.activate(dated.receipt);
  assert.equal(state.opened, undefined);
});

test("Home refreshes on date rollover, ignores inaccessible schedules, and clears on leaving", async () => {
  const { review, state } = fixture();
  state.today = "2027-02-28";
  state.schedule = false;
  review.rows();
  await settle();
  state.requests[0].finish();
  await settle();
  assert.deepEqual(review.rows(), []);
  state.today = today;
  review.rows();
  await settle();
  state.requests[1].finish();
  await settle();
  assert.equal(review.rows().length, 1);
  state.schedule = true;
  assert.equal(review.rows().length, 2);
  state.home = false;
  assert.deepEqual(review.rows(), []);
  review.activate(dated.receipt);
  assert.equal(state.opened, undefined);
});

test("Closing the bell on pagehide cannot start another private request, and returning rechecks access", async () => {
  const { review, state, win } = fixture();
  review.rows();
  await settle();
  win.dispatchEvent(new Event("pagehide"));
  assert.equal(state.requests[0].options.signal.aborted, true);
  assert.deepEqual(review.rows(), []);
  await settle();
  assert.equal(state.requests.length, 1);
  win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  assert.deepEqual(review.rows(), []);
  await settle();
  assert.equal(state.requests.length, 2);
});

test("Read reminders keep a private season link without putting titles or synthetic rows in receipts", async () => {
  const { review, state, payload } = fixture();
  review.rows();
  await settle();
  state.requests[0].finish({ ...payload, reminders: [dated, match, { ...dated }, { ...dated, receipt: "f".repeat(64), dueDate: "2027-05-01" }] });
  await settle();
  const due = review.rows();
  const unread = review.groups(due, due);
  assert.equal(unread.length, 1);
  assert.match(unread[0].detail, /2 follow-ups due/);
  assert.deepEqual(review.groups(due, []), unread);
  assert.doesNotMatch(JSON.stringify(unread), /coaching point|follow-up"|2027-03-01/);
  state.schedule = false;
  const calendar = review.rows();
  assert.deepEqual(review.groups(calendar, calendar), []);
  const [group] = review.groups(calendar, []);
  assert.match(group.detail, /1 follow-up due/);
  review.activate(group.id, true);
  assert.deepEqual(state.opened.target, { id: dated.id, seasonId: dated.seasonId, teamId: "team",
    clubId: "club", dueDate: dated.dueDate, nextMatch: null, overview: true });
  delete state.opened;
  state.actorId = "another";
  assert.deepEqual(review.groups(due, []), []);
  review.activate(group.id, true);
  assert.equal(state.opened, undefined);
});

test("Carry-over reminders are grouped and opened in their own season, never counted as this year's work", async () => {
  const { review, state, payload } = fixture();
  const older = { ...dated, id: "previous", receipt: "e".repeat(64), seasonId: "prior", dueDate: "2026-02-02",
    startsOn: "2025-07-01", endsOn: "2026-06-30" };
  review.rows();
  await settle();
  state.requests[0].finish({ ...payload, reminders: [older, dated, match] });
  await settle();
  const groups = review.groups(review.rows(), []);
  assert.equal(groups.length, 2);
  assert.match(groups[0].detail, /2 follow-ups due/);
  assert.match(groups[0].title, /2027/);
  assert.match(groups[1].detail, /1 follow-up due/);
  assert.match(groups[1].title, /2025.*2026/);
  review.activate(groups[1].id, true);
  assert.equal(state.opened.target.seasonId, "prior");
  state.home = false;
  assert.deepEqual(review.groups(review.rows(), []), []);
});
