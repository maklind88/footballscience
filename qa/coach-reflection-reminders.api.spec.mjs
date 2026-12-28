import { test, expect } from "@playwright/test";
import { remindPending, withReminders } from "../api/_lib/coach-reflection-reminders.js";
import { collect } from "../api/home-notices.js";
import { noticeRows } from "../src/modules/home/home-notice-rows.mjs";

const owner = "f3ed8419-7ea7-4054-a27e-a4f256da7dab";
const recipient = "472e77a3-0f38-407f-aac2-720fd0d1b9d3";
const other = "7ba3f775-cea5-47f1-95fe-40c43954f79d";
const team = { id: "bb218f08-c983-4ba6-aa30-be7269718f21", organizationId: "6ebfc8b5-e105-4e7e-a02d-7e9a1b7f5faf", status: "active" };
const date = "2027-01-20";
const today = "2027-01-22";
const now = Date.parse(today + "T16:00:00Z");
const pending = { kind: "training-review", personalPending: true, teamPending: true, date };
const keyFor = day => "fs-coach-reflection-reminder-v1:" + team.id + ":" + day;

function fixture() {
  const records = new Map();
  const writes = [];
  const reads = [];
  const ctx = { team, date: today, now, role: "admin", canView: key => key === "session-planner",
    actor: { id: owner, status: "active", role: "admin", appMetadataRole: "admin", canPreviewWorkspaces: true },
    deps: { readRecord: (key, org) => {
      reads.push([org, key]);
      return { ok: true, entry: records.get(key) ?? null };
    } } };
  const write = (entry, revision) => {
    writes.push({ entry, revision });
    if ((records.get(entry.key)?.revision || 0) !== revision) return { ok: false, status: 409 };
    records.set(entry.key, entry);
    return { ok: true, entry };
  };
  const listReminders = (org, keys) => {
    reads.push([org, ...keys]);
    return { ok: true, entries: keys.flatMap(key => records.get(key) || []) };
  };
  const feed = (id, tasks, list = listReminders) => collect({ ...ctx, actor: { id }, role: "coach" }, {
    access: () => true, completed: () => new Set(), personal: () => new Set(), training: () => tasks, listReminders: list,
  });
  return { ctx, write, records, reads, writes, feed };
}

test("Only the verified owner can nudge, with no write on empty, malformed or future targets", async () => {
  const { ctx, write, writes, reads } = fixture();
  for (const patch of [{ role: "coach" }, { canPreviewWorkspaces: false }, { appMetadataRole: "coach" },
    { status: "inactive" }, { playerOnly: true }]) {
    const otherCtx = { ...ctx, actor: { ...ctx.actor, ...patch } };
    expect((await remindPending(otherCtx, date, [recipient], { write })).status).toBe(403);
  }
  for (const ids of [["x"], [recipient, recipient], [null], [recipient + " "]]) {
    expect((await remindPending(ctx, date, ids, { write })).status).toBe(400);
  }
  expect((await remindPending(ctx, "2027-01-23", [recipient], { write })).status).toBe(400);
  expect((await remindPending(ctx, date, [], { write })).payload).toMatchObject({ reminded: 0 });
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});

test("One atomic day reminder handles conflicting sends, short retries and unconfirmed writes", async () => {
  const { ctx, write, records, writes } = fixture();
  const send = stamp => remindPending({ ...ctx, now: stamp }, date, [recipient, other], { write });
  const replies = await Promise.all([send(now), send(now)]);
  expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
  expect(replies.find(r => r.status === 200).payload).toEqual({
    ok: true, date, teamId: team.id, userId: owner, reminded: 2, remindedAt: now,
  });
  expect((await send(now + 59000)).status).toBe(429);
  expect(writes).toHaveLength(2);
  expect((await send(now + 61000)).status).toBe(200);
  expect(writes.at(-1)).toMatchObject({ revision: 1, entry: {
    key: keyFor(date), moduleId: "session-planner", organizationId: team.organizationId, updatedBy: owner, revision: 2,
  } });
  expect((await remindPending(ctx, today, [recipient], { write: () => ({ ok: true }) })).status).toBe(503);
  records.get(keyFor(date)).organizationId = other;
  await expect(send(now + 120000)).rejects.toThrow("Invalid reminder record");
  expect(writes).toHaveLength(3);
});

test("Home promotes the targeted coach’s existing pending task, with no duplicate, names or recipient list", async () => {
  const { ctx, write, feed, reads } = fixture();
  await remindPending(ctx, date, [recipient, owner], { write });
  const tasks = [{ ...pending, date: today }, pending];
  const visible = await feed(recipient, tasks);
  expect(reads.at(-1)).toEqual([team.organizationId, keyFor(today), keyFor(date)]);
  expect(visible.notices).toMatchObject([{ date: today }, { date, remindedAt: now }]);
  expect(visible.notices[0]).not.toHaveProperty("remindedAt");
  for (const privateData of [recipient, owner, team.id, team.organizationId, "recipientIds"]) {
    expect(JSON.stringify(visible)).not.toContain(privateData);
  }
  const api = { getWorkspaces: () => [{ id: "home" }, { id: "session-planner" }] };
  const display = feed => noticeRows({ ...feed, today, role: "coach" }, api);
  expect(display(visible)).toMatchObject([
    { title: "My reflection · Reminder", date, sticky: true, tone: "hot" },
    { title: "My reflection", date: today },
  ]);
  expect(display(await feed(other, tasks)).map(row => row.title)).toEqual(["My reflection", "My reflection"]);
  const before = reads.length;
  expect(display(await feed(recipient, [{ ...pending, personalPending: false }]))).toMatchObject([{ title: "Team reflection" }]);
  expect((await feed(recipient, [])).notices).toEqual([]);
  expect(reads).toHaveLength(before);
  for (const list of [() => { throw new Error("offline"); }, () => ({ ok: true, entries: [{ key: "unrelated" }] })]) {
    expect(display(await feed(recipient, [pending], list))).toMatchObject([{ title: "My reflection", date }]);
  }
});

test("Reminder reads stay scoped to the coach's outstanding days even for a full season", async () => {
  const { ctx } = fixture();
  const rows = Array.from({ length: 123 }, (_, i) => ({ ...pending, date: new Date(now - i * 86400000).toISOString().slice(0, 10) }));
  const batches = [];
  expect(await withReminders(ctx, rows, (org, keys) => {
    expect(org).toBe(team.organizationId);
    batches.push(keys);
    return { ok: true, entries: [] };
  })).toEqual(rows);
  expect(batches.map(keys => keys.length)).toEqual([50, 50, 23]);
  expect(batches.flat()).toEqual(rows.map(row => keyFor(row.date)));
});
