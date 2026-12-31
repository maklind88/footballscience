import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const { createSupportReportsHandler } = require("../api/support-reports.js");
const { recordStaffIncident } = require("../api/_lib/staff-incidents.js");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
const { dataSafetyRegistry } = require("../src/core/data-safety-contracts.cjs");
const route = "/api/support-reports?incidents=1";
const owner = { id: randomUUID(), role: "admin", appMetadataRole: "admin", status: "active", canPreviewWorkspaces: true };
const staff = { id: randomUUID(), role: "coach", appMetadataRole: "coach", status: "active", teamId: "a" };
const event = () => ({ eventId: randomUUID(), source: "schedule", diagnosis: "network", status: "attention" });
const recovered = e => ({ ...e, status: "recovered", recovery: "receipt" });

test.beforeEach(() => rateLimitBuckets.clear());

// Use the real HTTP guard and compare-and-swap protocol with isolated identities and an in-memory record.
function setup({ ownerStatus = "active", initial = null, beforeSave, invalidReceipt, unavailable,
  notifyIncident = async () => "disabled" } = {}) {
  let current = initial;
  const reads = [], writes = [], pushes = [];
  const readRecord = async (key, organizationId) => {
    reads.push({ key, organizationId });
    if (unavailable) throw new Error("synthetic database failure");
    return { ok: true, entry: current };
  };
  const writeRecord = async (row, revision) => {
    writes.push({ row, revision });
    if (writes.length === 1) await beforeSave?.(call);
    if ((current?.revision ?? 0) !== revision) return { ok: false, status: 409 };
    if (invalidReceipt) return { ok: true, entry: { ...row, value: "[]" } };
    current = row;
    return { ok: true, entry: row };
  };
  async function call(actor = owner, method = "GET", body, url = route) {
    const handler = createSupportReportsHandler({
      getOwnerId: () => owner.id,
      readActor: async (_, options) => options.fresh ? actor : null,
      readOwner: async id => ({ id, app_metadata: { role: "admin", status: ownerStatus } }),
      readRecord, writeRecord, notifyIncident,
      notify: async signal => { pushes.push(signal); return "accepted"; },
    });
    const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
      method, url, headers: actor ? { authorization: "Bearer synthetic" } : {},
    });
    const res = {
      headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(text) { this.payload = text ? JSON.parse(text) : undefined; },
    };
    await handler(req, res);
    return res;
  }
  const server = body => recordStaffIncident({ ownerId: owner.id, actor: staff, body,
    readRecord, writeRecord, notifyIncident, ownerActive: async () => ownerStatus === "active" });
  return { call, server, reads, writes, pushes, current: () => current };
}

test("only a matching library reporter can resolve an existing conflict and late duplicates never reopen it", async () => {
  const h = setup();
  const conflict = { ...event(), source: "exercise-library", diagnosis: "conflict" };
  const resolved = { ...conflict, status: "resolved" };
  const post = async (body, actor = staff) => (await h.call(actor, "POST", body)).statusCode;
  expect(await post(resolved)).toBe(200);
  expect(h.writes).toHaveLength(0);
  for (const invalid of [{ source: "schedule" }, { diagnosis: "denied" }, { recovery: "receipt" }, { id: "extra" }])
    expect(await post({ ...resolved, ...invalid })).toBe(400);
  for (let i = 0; i < 10; i++) {
    rateLimitBuckets.clear(); // independent client windows across cooldowns
    expect(await post(conflict)).toBe(200);
  }
  expect(h.writes).toHaveLength(1);
  expect(h.pushes).toHaveLength(0);
  const first = (await h.call()).payload.incidents[0];
  expect(await post(resolved, { ...staff, teamId: "different" })).toBe(200);
  expect(await post(resolved, { ...staff, id: randomUUID() })).toBe(200);
  expect(h.writes).toHaveLength(1);
  rateLimitBuckets.clear();
  expect(await post({ ...conflict, eventId: randomUUID() })).toBe(200);
  for (const e of [resolved, resolved, conflict]) expect(await post(e)).toBe(200);
  const rows = (await h.call()).payload.incidents;
  expect(h.writes).toHaveLength(3);
  expect(rows).toHaveLength(2);
  expect(rows.find(row => row.id === first.id).status).toBe("closed");
  expect(rows.filter(row => row.status === "attention")).toHaveLength(1);
});

test("Staff can report a signal while only the active designated owner can view or close cases", async () => {
  const h = setup();
  for (const method of ["GET", "POST", "PATCH"]) expect((await h.call(null, method)).statusCode).toBe(401);
  for (const actor of [staff, { ...owner, id: randomUUID() }, { ...owner, status: "paused" },
    { ...owner, appMetadataRole: "coach" }, { ...owner, canPreviewWorkspaces: false }, { ...owner, playerOnly: true }]) {
    expect((await h.call(actor)).statusCode).toBe(403);
    expect((await h.call(actor, "PATCH", { id: "a".repeat(64) })).statusCode).toBe(403);
  }
  for (const actor of [{ ...staff, appMetadataRole: "" }, { ...staff, status: "paused" },
    { ...staff, role: "guest", appMetadataRole: "guest" }, { ...staff, playerOnly: true }]) {
    expect((await h.call(actor, "POST", event())).statusCode).toBe(403);
  }
  const paused = setup({ ownerStatus: "paused" });
  expect((await paused.call(staff, "POST", event())).statusCode).toBe(503);
  expect(paused.reads).toEqual([]);
  expect(h.reads).toEqual([]);
  const empty = await h.call();
  expect(empty.payload).toEqual({ ok: true, incidents: [] });
  expect(empty.headers["cache-control"]).toContain("no-store");
});

test("only closed diagnostic codes and coherent recovery evidence cross the HTTP boundary", async () => {
  const h = setup();
  for (const fields of [{ text: "synthetic draft" }, { diagnosis: "private" }, { source: "__proto__" },
    { source: "player-app" }, { ownerId: owner.id }, { status: "closed" }, { recovery: "read-retry" },
    { status: "recovered" }, { status: "recovered", recovery: "receipt", source: "medical-team" },
    { status: "recovered", recovery: "read-retry", diagnosis: "denied" }, { eventId: "invalid" }]) {
    const res = await h.call({ ...staff, id: randomUUID() }, "POST", { ...event(), ...fields });
    expect(res.statusCode).toBe(400);
    expect(JSON.stringify(res.payload)).not.toContain("synthetic draft");
  }
  expect((await h.call(staff, "POST", event(), route + "&incidents=0")).statusCode).toBe(400);
  expect((await h.call(owner, "PATCH", { id: "b".repeat(64), status: "recovered" })).statusCode).toBe(400);
  expect((await h.call(staff, "POST", { ...event(), text: "a".repeat(1100) })).statusCode).toBe(413);
  expect(h.reads).toEqual([]);
});

test("attention, closure and late receipt stay idempotent with no names, raw IDs or manual pushes", async () => {
  const h = setup(), e = event();
  expect((await h.call(staff, "POST", e)).payload).toEqual({ ok: true });
  expect((await h.call(staff, "POST", e)).payload).toEqual({ ok: true });
  const first = (await h.call()).payload.incidents[0];
  expect(first).toMatchObject({ id: expect.stringMatching(/^[0-9a-f]{64}$/), status: "attention", diagnosis: "network" });
  for (const id of [owner.id, staff.id, e.eventId]) expect(h.current().value).not.toContain(id);
  expect(h.reads[0].organizationId).toBe("staff-incidents:" + owner.id);
  expect(dataSafetyRegistry.keys()).not.toContain(h.reads[0].key);
  expect((await h.call(owner, "PATCH", { id: first.id })).payload).toEqual({ ok: true });
  expect((await h.call(owner, "PATCH", { id: first.id })).payload).toEqual({ ok: true });
  expect((await h.call()).payload.incidents[0].status).toBe("closed");
  expect((await h.call(staff, "POST", e)).payload).toEqual({ ok: true });
  expect((await h.call()).payload.incidents[0].status).toBe("closed");
  expect((await h.call(staff, "POST", recovered(e))).payload).toEqual({ ok: true });
  expect((await h.call(owner, "PATCH", { id: first.id })).payload).toEqual({ ok: true });
  expect((await h.call()).payload.incidents).toEqual([
    { ...first, status: "recovered", recovery: "receipt", updatedAt: expect.any(String) },
  ]);
  expect((await h.call(staff, "POST", { ...e, diagnosis: "quota" })).statusCode).toBe(409);
  expect(h.writes.map(w => w.revision)).toEqual([0, 1, 2]);
  expect(h.pushes).toEqual([]);
});

test("later delivery of attention cannot undo an earlier recovery that won a concurrent write", async () => {
  const e = event();
  const h = setup({ beforeSave: call => call(staff, "POST", recovered(e)) });
  expect((await h.call(staff, "POST", e)).payload).toEqual({ ok: true });
  expect(h.writes.map(w => w.revision)).toEqual([0, 0]);
  expect((await h.call()).payload.incidents).toMatchObject([{ status: "recovered", recovery: "receipt" }]);
  expect((await h.call(staff, "POST", recovered(e))).payload).toEqual({ ok: true });
  expect((await h.call(staff, "POST", { ...recovered(e), recovery: "read-retry" })).statusCode).toBe(409);
});

test("concurrent incidents retain both versions, and identical event IDs are isolated by team, actor and origin", async () => {
  const e = event();
  const h = setup({ beforeSave: call => call({ ...staff, id: randomUUID() }, "POST", e) });
  expect((await h.call(staff, "POST", recovered(e))).payload).toEqual({ ok: true });
  expect(h.writes.map(w => w.revision)).toEqual([0, 0, 1]);
  expect((await h.call({ ...staff, teamId: "b" }, "POST", e)).payload).toEqual({ ok: true });
  expect(await h.server(e)).toEqual({ ok: true });
  expect(await h.server(e)).toEqual({ ok: true });
  expect((await h.server(recovered(e))).ok).toBe(false);
  const rows = (await h.call()).payload.incidents;
  expect(new Set(rows.map(row => row.id)).size).toBe(4);
  expect(rows.map(row => row.status).sort()).toEqual(["attention", "attention", "attention", "recovered"]);
});

test("automated signals cannot consume the manual support quota or routes", async () => {
  const h = setup();
  for (let i = 0; i < 6; i++) expect((await h.call(staff, "POST", event())).statusCode).toBe(200);
  expect((await h.call(staff, "POST", event())).statusCode).toBe(429);
  const manual = setup();
  const report = await manual.call(staff, "POST", { requestId: randomUUID(), issues: ["sync"] }, "/api/support-reports");
  expect(report.statusCode).toBe(200);
  expect(manual.reads[0].key).not.toBe(h.reads[0].key);
  expect(manual.reads[0].organizationId).not.toBe(h.reads[0].organizationId);
  expect(manual.pushes).toHaveLength(1);
  expect(h.pushes).toEqual([]);
});

test("foreign, malformed or unconfirmed incident records fail closed and never replace an existing stream", async () => {
  const h = setup();
  await h.call(staff, "POST", event());
  const original = h.current();
  const [row] = JSON.parse(original.value);
  for (const fields of [{ revision: 0 }, { removed: true }, { key: "fs-support-reports-v1" },
    { organizationId: "global" }, { value: "?" }, { value: JSON.stringify([row, row]) },
    { value: JSON.stringify([{ ...row, secret: "hidden" }]) }]) {
    const damaged = setup({ initial: { ...original, ...fields } });
    expect((await damaged.call()).statusCode).toBe(503);
    expect((await damaged.call({ ...staff, id: randomUUID() }, "POST", event())).statusCode).toBe(503);
    expect(damaged.writes).toEqual([]);
  }
  for (const option of [{ invalidReceipt: true }, { unavailable: true }]) {
    const offline = setup(option);
    expect((await offline.call(staff, "POST", event())).statusCode).toBe(503);
    expect(await offline.server(event())).toEqual({ ok: false, status: 503 });
  }
});

test("at capacity unresolved cases remain until an owner closes one or a matching receipt arrives", async () => {
  const source = setup(), e = event();
  await source.call(staff, "POST", e);
  const initial = source.current();
  const [first] = JSON.parse(initial.value);
  const rows = [first, ...Array.from({ length: 1999 }, (_, i) => ({ ...first, id: i.toString(16).padStart(64, "0") }))];
  const h = setup({ initial: { ...initial, value: JSON.stringify(rows) } });
  expect((await h.call(staff, "POST", event())).statusCode).toBe(503);
  expect(h.writes).toHaveLength(0);
  expect((await h.call(staff, "POST", recovered(e))).statusCode).toBe(200);
  expect((await h.call(staff, "POST", event())).statusCode).toBe(200);
  const after = (await h.call()).payload.incidents;
  expect(after).toHaveLength(2000);
  expect(after.every(row => row.status === "attention")).toBe(true);
  expect(after.some(row => row.id === first.id)).toBe(false);
});

const counts = "/api/support-reports?incidents=summary";
const quota = () => ({ ...event(), diagnosis: "quota" });

test("a legacy read report can become one write conflict at the time of rejection, never after closure", async () => {
  const legacy = setup();
  const review = { ...event(), source: "exercise-library", diagnosis: "conflict" };
  expect((await legacy.call(staff, "POST", review)).statusCode).toBe(200);
  const initial = legacy.current(), [row] = JSON.parse(initial.value);
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  const h = setup({ initial: { ...initial, value: JSON.stringify([{ ...row, createdAt: yesterday, updatedAt: yesterday }]) } });
  const rejection = { ...review, evidence: "record-409" };
  for (const body of [rejection, review, rejection]) expect((await h.call(staff, "POST", body)).statusCode).toBe(200);
  const current = (await h.call()).payload;
  expect(current.incidents).toHaveLength(1);
  expect(current.incidents[0]).toMatchObject({ id: row.id, createdAt: yesterday, status: "attention" });
  expect(current.incidents[0].updatedAt).not.toBe(yesterday);
  expect(current.libraryRejections).toEqual([row.id]);
  expect(h.writes).toHaveLength(1);
  for (let i = 0; i < 2; i++)
    expect((await h.call(staff, "POST", { ...rejection, eventId: randomUUID() })).statusCode).toBe(200);
  expect((await h.call(owner, "GET", null, counts)).payload).toEqual({ ok: true, count: 1, critical: 0 });
  expect((await h.call(owner, "PATCH", { id: row.id })).statusCode).toBe(200);
  rateLimitBuckets.clear();
  expect((await h.call(staff, "POST", rejection)).statusCode).toBe(200);
  expect(h.writes).toHaveLength(4);
  expect((await h.call(owner, "GET", null, counts)).payload).toEqual({ ok: true, count: 0, critical: 0 });
});

test("historical reviews stay open without driving technical alerts, distinct reported record rejections still escalate", async () => {
  const deliveries = [];
  const h = setup({ notifyIncident: async ({ alert, stillCurrent }) => {
    if (await stillCurrent()) deliveries.push(alert.priority);
    return "accepted";
  } });
  const library = () => ({ ...event(), source: "exercise-library", diagnosis: "conflict" });
  const post = async body => {
    rateLimitBuckets.clear();
    return (await h.call(staff, "POST", body)).statusCode;
  };
  const summary = async () => (await h.call(owner, "GET", null, counts)).payload;
  for (let i = 0; i < 23; i++) expect(await post(library())).toBe(200);
  const historical = (await h.call()).payload.incidents;
  expect(historical).toHaveLength(23);
  expect(await summary()).toEqual({ ok: true, count: 0, critical: 0 });
  expect(deliveries).toEqual([]);
  const rejected = () => ({ ...library(), evidence: "record-409" });
  for (const extra of [{ source: "schedule" }, { diagnosis: "network" }, { status: "resolved" },
    { evidence: "arbitrary" }, { privateValue: "invalid" }]) expect(await post({ ...rejected(), ...extra })).toBe(400);
  const first = rejected();
  expect(await post(first)).toBe(200);
  for (let i = 0; i < 6; i++) expect(await post(first)).toBe(200);
  expect(await summary()).toEqual({ ok: true, count: 0, critical: 0 });
  for (let i = 0; i < 5; i++) expect(await post(rejected())).toBe(200);
  const list = (await h.call()).payload;
  expect(list.libraryRejections).toHaveLength(6);
  expect(list.incidents).toHaveLength(29);
  expect(list.incidents.every(row => !("evidence" in row))).toBe(true);
  expect(deliveries).toEqual(["high", "critical"]);
  expect(await summary()).toEqual({ ok: true, count: 1, critical: 1 });
  const { evidence, ...resolved } = first;
  expect(await post({ ...resolved, status: "resolved" })).toBe(200);
  expect(await post(first)).toBe(200);
  const after = (await h.call()).payload;
  expect(after.libraryRejections).toHaveLength(5);
  expect(after.incidents).toEqual(expect.arrayContaining(historical));
  expect(await summary()).toEqual({ ok: true, count: 1, critical: 0 });
  expect((await h.call(owner, "PATCH", { id: after.libraryRejections[0] })).statusCode).toBe(200);
  expect((await h.call()).payload.libraryRejections).toHaveLength(4);
});

test("only the designated owner gets technical counts or sends a labelled test without creating a case", async () => {
  const sent = [];
  const h = setup({ notifyIncident: async args => { sent.push(args); return "accepted"; } });
  const probe = { testAlert: randomUUID() };
  for (const actor of [staff, { ...owner, id: randomUUID() }, { ...owner, canPreviewWorkspaces: false }]) {
    expect((await h.call(actor, "GET", null, counts)).statusCode).toBe(403);
    expect((await h.call(actor, "POST", probe)).statusCode).toBe(403);
  }
  expect((await h.call(owner, "POST", probe, counts)).statusCode).toBe(400);
  expect((await h.call(owner, "POST", { ...probe, ownerId: staff.id })).statusCode).toBe(400);
  expect((await h.call(staff, "POST", { ...event(), priority: "critical" })).statusCode).toBe(400);
  expect((await h.call(owner, "POST", probe)).payload).toEqual({ ok: true, macPush: "accepted" });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ ownerId: owner.id, alert: { priority: "high", test: true } });
  expect(h.writes).toEqual([]);
  expect((await h.call(owner, "GET", null, counts)).payload).toEqual({ ok: true, count: 0, critical: 0 });
});

test("recurrence escalates once per cause and priority across server and client, even on concurrent CAS and replay", async () => {
  const deliveries = [];
  const h = setup({ notifyIncident: async ({ ownerId, alert, stillCurrent }) => {
    if (await stillCurrent()) deliveries.push({ ownerId, alert });
    return "accepted";
  } });
  const first = event(), second = event(), third = event();
  await h.server(first);
  await h.server(first);
  await h.call(staff, "POST", second);
  expect(deliveries).toEqual([]);
  await Promise.all([h.server(third), h.server(third), h.call(staff, "POST", event())]);
  expect(deliveries).toEqual([{ ownerId: owner.id, alert: { priority: "high", id: expect.any(String) } }]);
  await h.server(event());
  await h.server(event());
  await h.server(event());
  expect(deliveries.map(d => d.alert.priority)).toEqual(["high", "critical"]);
  expect((await h.call(owner, "GET", null, counts)).payload).toEqual({ ok: true, count: 1, critical: 1 });
  expect((await h.call()).payload.incidents).toHaveLength(7);
  expect(h.pushes).toEqual([]);
});

test("the winner of a racing write is the only sender, and a failed push leaves a durable bell signal", async () => {
  const e = quota(), alerts = [];
  const h = setup({ beforeSave: call => call(staff, "POST", e),
    notifyIncident: async ({ alert }) => { alerts.push(alert); throw Error("test transport unavailable"); } });
  expect((await h.call(staff, "POST", e)).payload).toEqual({ ok: true });
  expect((await h.call(staff, "POST", e)).payload).toEqual({ ok: true });
  expect(alerts).toEqual([{ priority: "high", id: expect.any(String) }]);
  expect(h.current().revision).toBe(1);
  expect((await h.call(owner, "GET", null, counts)).payload).toEqual({ ok: true, count: 1, critical: 0 });
  const id = alerts[0].id;
  await h.call(owner, "PATCH", { id });
  expect((await h.call(owner, "GET", null, counts)).payload.count).toBe(0);
  await h.call(staff, "POST", quota());
  expect(alerts).toHaveLength(1);
  expect(h.current().metadata.incidentAlerts).toHaveLength(1);
});

test("a delayed receipt or owner closure before delivery cancels the stale alert", async () => {
  for (const late of ["receipt", "close"]) {
    const e = quota(), checks = [];
    const h = setup({ notifyIncident: async ({ alert, stillCurrent }) => {
      if (late === "receipt") await h.call(staff, "POST", { ...e, status: "recovered", recovery: "local-receipt" });
      else await h.call(owner, "PATCH", { id: alert.id });
      checks.push(await stillCurrent());
      return "disabled";
    } });
    await h.call(staff, "POST", e);
    expect(checks).toEqual([false]);
    expect((await h.call(owner, "GET", null, counts)).payload.count).toBe(0);
    expect((await h.call()).payload.incidents[0].status).toBe(late === "receipt" ? "recovered" : "closed");
    expect(h.current().metadata.incidentAlerts).toHaveLength(1);
  }
});

test("no dispatch without proof of the saved incident", async () => {
  let calls = 0;
  const h = setup({ invalidReceipt: true, notifyIncident: async () => { calls++; } });
  expect((await h.call(staff, "POST", quota())).statusCode).toBe(503);
  expect(calls).toBe(0);
});
