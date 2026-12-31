import test from "node:test";
import assert from "node:assert/strict";
import { createNutritionFeed } from "../src/modules/platform/nutrition-feed.mjs";

const row = { id: "week/player/1", date: "2027-01-05", playerId: "player", week: "2027-01-04" };
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(read) {
  const state = { current: true, notices: [], opened: 0, revoked: 0 };
  const win = Object.assign(new EventTarget(), {
    document: new EventTarget(), CustomEvent,
    setTimeout(callback, delay) { state.next = callback; state.delay = delay; return 123; },
    clearTimeout() { state.next = null; },
  });
  win.addEventListener("platform:nutrition-notices", event => state.notices.push(event.detail));
  const feed = createNutritionFeed({
    win, actorId: "staff", teamId: "team", read,
    isCurrent: () => state.current, revoke() { state.revoked++; state.current = false; feed.dispose(); },
    openWorkspace() { state.opened++; return true; },
  });
  const open = id => win.dispatchEvent(new CustomEvent("platform:open-nutrition", { detail: { id } }));
  return { feed, state, win, open };
}

test("a single scoped feed opens the exact request and clears the bell after a confirmed read", async () => {
  let payload = { version: 3, rows: [row] };
  const { feed, state, open } = setup(async () => payload);
  await flush();
  assert.deepEqual(state.notices[0], { actorId: "staff", teamId: "team", rows: [row] });
  open("invalid");
  open(row.id);
  assert.equal(state.opened, 1);
  const events = [];
  const unsubscribe = feed.subscribeUpdates(e => events.push(e));
  await flush();
  assert.deepEqual(events.filter(e => e.target), [{ version: 3, target: row }]);
  open(row.id);
  assert.equal(state.opened, 1);
  assert.deepEqual(events.at(-1).target, row);
  payload = { version: 4, rows: [] };
  await state.next();
  assert.deepEqual(state.notices.at(-1).rows, []);
  assert.deepEqual(events.at(-1), { version: 4 });
  unsubscribe();
  open(row.id);
  assert.equal(state.opened, 1);
  feed.dispose();
  assert.equal(state.next, null);
});

test("delayed responses are ignored across account changes, polling pauses when hidden and revocation clears the feed", async () => {
  let action, calls = 0;
  const { state, win, feed } = setup(() => { calls++; return new Promise(resolve => { action = resolve; }); });
  win.dispatchEvent(new Event("focus"));
  assert.equal(calls, 1);
  state.current = false;
  action({ version: 1, rows: [row] });
  await flush();
  assert.equal(state.notices.length, 0);
  feed.dispose();
  let reads = 0;
  const second = setup(async () => {
    if (++reads === 1) return { version: 2, rows: [row] };
    throw Object.assign(Error("denied"), { status: 403 });
  });
  await flush();
  const doc = second.win.document;
  doc.hidden = true;
  await second.state.next();
  assert.equal(reads, 1);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  await flush();
  assert.equal(second.state.revoked, 1);
  assert.deepEqual(second.state.notices.at(-1).rows, []);
  assert.equal(second.state.next, null);
});
