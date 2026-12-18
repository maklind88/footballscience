import { test, expect } from "@playwright/test";
import { webcrypto, createHash } from "node:crypto";
import { createReminderAccount } from "../src/modules/platform/coach-reminder-account.mjs";
import { createReminderHistory, reminderKey, reminderStorageKey } from "../src/modules/platform/coach-reminders.mjs";

const date = "2026-12-18";
const match = { type: "date", id: date, keywords: "12:00", eventId: "event", title: "Private opponent" };
const task = { type: "task", id: "task", keywords: "", title: "Private task" };
const hash = (row, user = "coach", team = "canonical") =>
  createHash("sha256").update(JSON.stringify(["bell-v1", user, team, reminderKey(row)])).digest("hex");

function device() {
  const storage = new Map();
  const remote = new Set();
  const posts = [];
  const win = new EventTarget();
  const session = { id: "coach", team: "legacy", available: true, reads: 0, updates: 0 };
  const scope = () => JSON.stringify([session.id, session.team]);
  Object.assign(win, {
    document: new EventTarget(), crypto: webcrypto,
    setTimeout: () => 0, clearTimeout() {},
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    platformAuthStore: { getAccessToken: async () => session.id, getCurrentUser: () => ({ id: session.id }) },
    async fetch(url, options) {
      const userId = options.headers.Authorization.slice(7);
      if (options.method === "GET") {
        session.reads++;
        await session.block;
      } else {
        const body = JSON.parse(options.body);
        posts.push({ body, userId });
        if (session.available) for (const receipt of body.receipts) remote.add(receipt);
      }
      return { ok: session.available, json: async () => ({
        ok: true, userId: session.replyAs || userId, teamId: "canonical", receipts: [...remote],
      }) };
    },
  });
  const history = createReminderHistory(win);
  const account = createReminderAccount({ win, history, scope, today: () => date, onChange: () => session.updates++ });
  return { session, scope, history, account, win, remote, posts };
}

test("Existing local acknowledgements merge with remote ones, preserving a changed time as unread", async () => {
  const { session, scope, history, account, win, remote, posts } = device();
  win.localStorage.setItem(reminderStorageKey(scope()), JSON.stringify([reminderKey(task)]));
  remote.add(hash(match));
  const rows = [task, match, { ...match, keywords: "14:00" }];
  expect(account.observe(scope(), rows)).toBe(true);
  await expect.poll(() => session.updates).toBe(1);
  expect(history.unread(scope(), rows)).toEqual([rows[2]]);
  expect(posts).toEqual([{ userId: "coach", body: { teamId: "canonical", receipts: [hash(task)] } }]);
  expect(remote).toEqual(new Set([hash(match), hash(task)]));
  expect(account.observe(scope(), rows)).toBe(false);
  expect(session.reads).toBe(1);
});

test("A failed local-to-account save retries after reconnect, including the other device's receipts", async () => {
  const { session, scope, history, account, win, remote, posts } = device();
  account.observe(scope(), [task, match]);
  await expect.poll(() => session.updates).toBe(1);
  session.available = false;
  history.acknowledge(scope(), [task], date);
  await account.push();
  expect(posts).toHaveLength(1);
  expect(history.unread(scope(), [task, match])).toEqual([match]);
  session.available = true;
  remote.add(hash(match));
  win.dispatchEvent(new Event("online"));
  await expect.poll(() => remote.size).toBe(2);
  expect(history.unread(scope(), [task, match])).toEqual([]);
  expect(posts[1]).toEqual(posts[0]);
});

test("Delayed reads cannot import or upload receipts after an account or team change", async () => {
  for (const prop of ["id", "team"]) {
    const { session, scope, history, account, remote, posts } = device();
    let release;
    session.block = new Promise(resolve => { release = resolve; });
    const previous = scope();
    remote.add(hash(match));
    history.acknowledge(previous, [task], date);
    account.observe(previous, [task, match]);
    await expect.poll(() => session.reads).toBe(1);
    session[prop] = "other";
    release();
    await new Promise(resolve => setImmediate(resolve));
    expect(history.unread(previous, [match])).toEqual([match]);
    expect(history.read(scope()).size).toBe(0);
    expect(posts).toEqual([]);
    expect(session.updates).toBe(0);
  }
});

test("A bearer for a different account never receives this account's local history", async () => {
  const { session, scope, history, account, posts } = device();
  session.replyAs = "other";
  history.acknowledge(scope(), [task], date);
  account.observe(scope(), [task]);
  await expect.poll(() => session.updates).toBe(1);
  expect(posts).toEqual([]);
});
