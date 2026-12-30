import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { isSupportDiagnosis, requestSupport, supportDiagnoses } from "../src/core/staff-support.mjs";

const require = createRequire(import.meta.url);
const { createSupportReportsHandler } = require("../api/support-reports.js");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");

const staff = { id: randomUUID(), role: "coach", appMetadataRole: "coach", status: "active" };
const owner = { id: randomUUID(), role: "admin", appMetadataRole: "admin", status: "active", canPreviewWorkspaces: true };
const rawOwner = { id: owner.id, app_metadata: { role: "admin", status: "active" } };
const incident = () => ({ requestId: randomUUID(), issues: ["sync"] });

test.beforeEach(() => rateLimitBuckets.clear());

function setup({
  ownerId = owner.id, account = rawOwner, beforeWrite, readResult, invalidReceipt, initial = null,
  notify = async () => "unavailable", preference = async () => false,
} = {}) {
  let current = initial;
  const reads = [];
  const writes = [];
  const pushes = [];
  const preferences = [];
  async function request(actor, method = "GET", body, url = "/api/support-reports") {
    const handler = createSupportReportsHandler({
      readActor: async () => actor,
      getOwnerId: () => ownerId,
      readOwner: async id => id === ownerId ? account : null,
      notify: async input => {
        const confirmed = current && JSON.parse(current.value).some(row => row.id === input.report.id);
        pushes.push({ ...input, confirmed });
        return notify(input);
      },
      preference: async input => {
        preferences.push(input);
        return preference(input);
      },
      readRecord: async (key, organizationId) => {
        reads.push({ key, organizationId });
        if (readResult) return readResult(key, organizationId);
        return { ok: true, enabled: true, entry: current && { ...current } };
      },
      writeRecord: async (entry, expectedRevision) => {
        writes.push({ ...entry, expectedRevision });
        if (writes.length === 1 && beforeWrite) await beforeWrite(request);
        if (expectedRevision !== (current?.revision ?? 0)) {
          return { ok: false, enabled: true, status: 409, conflict: true, currentRevision: current?.revision ?? 0 };
        }
        if (invalidReceipt) return invalidReceipt(entry);
        current = { ...entry, revision: expectedRevision + 1 };
        return { ok: true, enabled: true, entry: { ...current } };
      },
    });
    const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
      method, url, headers: actor ? { authorization: "Bearer synthetic" } : {},
    });
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      end(text) { this.payload = text ? JSON.parse(text) : undefined; },
    };
    await handler(req, res);
    return res;
  }
  return { request, reads, writes, pushes, preferences };
}

test("A lost support response can be retried without duplicating the report or resetting read state", async () => {
  const { request, reads, writes, pushes } = setup({ notify: async () => "accepted" });
  const body = incident();
  const sent = await request(staff, "POST", body);
  expect(sent.statusCode).toBe(200);
  expect(sent.headers["cache-control"]).toContain("no-store");
  expect(sent.payload).toEqual({ ok: true, report: {
    id: expect.stringMatching(/^[a-f0-9]{64}$/), issues: body.issues, createdAt: expect.any(String),
  } });
  const { id, createdAt } = sent.payload.report;
  expect(new Date(createdAt).toISOString()).toBe(createdAt);
  for (const raw of [owner.id, staff.id, body.requestId]) expect(JSON.stringify(sent.payload)).not.toContain(raw);
  expect((await request(staff, "POST", body)).payload.report.id).toBe(id);
  expect((await request(staff, "POST", { ...body, issues: ["offline"] })).statusCode).toBe(409);
  expect(writes).toHaveLength(1);
  expect(reads[0].organizationId).not.toBe("global");
  expect(JSON.stringify(reads[0])).toContain(owner.id);
  const inbox = await request(owner);
  expect(inbox.headers["cache-control"]).toContain("no-store");
  expect(inbox.payload).toMatchObject({ ok: true, reports: [{ id, createdAt, issues: body.issues, read: false }] });
  expect((await request(owner, "PATCH", { id })).payload).toMatchObject({ ok: true, report: { id, read: true } });
  expect((await request(staff, "POST", body)).payload).toEqual(sent.payload);
  expect((await request(owner)).payload.reports).toMatchObject([{ id, createdAt, read: true }]);
  expect(writes).toHaveLength(2);
  expect(pushes).toMatchObject([{ ownerId: owner.id, confirmed: true, report: sent.payload.report }]);
});

test("Simultaneous senders keep their own report even when they use the same client request ID", async () => {
  const body = incident();
  const colleague = { ...staff, id: randomUUID() };
  let sibling;
  const { request, writes } = setup({ beforeWrite: async send => {
    sibling = await send(colleague, "POST", { ...body, issues: ["offline"] });
  } });
  const sent = await request(staff, "POST", body);
  expect(sibling.statusCode).toBe(200);
  expect(sent.statusCode).toBe(200);
  expect(writes.map(write => write.expectedRevision)).toEqual([0, 0, 1]);
  const first = sent.payload.report.id;
  const second = sibling.payload.report.id;
  expect(first).not.toBe(second);
  expect((await request(owner, "PATCH", { id: first })).statusCode).toBe(200);
  const inbox = (await request(owner)).payload.reports;
  expect(inbox).toHaveLength(2);
  expect(inbox.find(row => row.id === first)).toMatchObject({ issues: ["sync"], read: true });
  expect(inbox.find(row => row.id === second)).toMatchObject({ issues: ["offline"], read: false });
});

test("Only the designated active owner can read or acknowledge reports, including among admins", async () => {
  const { request, reads, writes } = setup();
  expect((await request(null, "POST", incident())).statusCode).toBe(401);
  for (const actor of [staff, { ...owner, id: randomUUID() }, { ...owner, canPreviewWorkspaces: false }]) {
    expect((await request(actor)).statusCode).toBe(403);
    expect((await request(actor, "PATCH", { id: "a".repeat(64) })).statusCode).toBe(403);
  }
  for (const actor of [{ ...staff, status: "paused" }, { ...staff, playerOnly: true },
    { ...staff, role: "guest", appMetadataRole: "guest" }, { ...staff, appMetadataRole: "" }]) {
    expect((await request(actor, "POST", incident())).statusCode).toBe(403);
  }
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});

test("Senders cannot choose a recipient or include arbitrary diagnostic or work data", async () => {
  const { request, writes, pushes } = setup();
  for (const body of [{ ...incident(), ownerId: randomUUID() }, { ...incident(), details: "synthetic draft" },
    { ...incident(), requestId: "invalid" }, { ...incident(), issues: [] }, { ...incident(), issues: ["sync", "draft"] }]) {
    const response = await request(staff, "POST", body);
    expect(response.statusCode).toBe(400);
    expect(JSON.stringify(response.payload)).not.toContain("synthetic draft");
  }
  expect(writes).toEqual([]);
  expect(pushes).toEqual([]);
});

test("Only owner reads include diagnosis, without changing legacy records, receipts or pushes", async () => {
  const { request, writes, pushes } = setup();
  const legacy = await request(staff, "POST", incident());
  const codes = ["offline", "network", "busy", "session", "denied", "conflict", "quota", "storage", "unverified", "unknown"];
  expect(Object.keys(supportDiagnoses).sort()).toEqual([...codes].sort());
  const expected = [{ ...legacy.payload.report, read: false }];
  for (const diagnosis of codes) {
    const actor = { ...staff, id: randomUUID() };
    const sent = await request(actor, "POST", { ...incident(), diagnosis });
    expect(sent.statusCode).toBe(200);
    expect(sent.payload.report).not.toHaveProperty("diagnosis");
    expect(pushes.at(-1).report).toEqual(sent.payload.report);
    expected.unshift({ ...sent.payload.report, diagnosis, read: false });
  }
  expect((await request(staff)).statusCode).toBe(403);
  expect((await request(owner)).payload.reports).toEqual(expected);
  expect(JSON.parse(writes.at(-1).value)).toEqual(expected.map(({ diagnosis, ...row }) => row));
  const { id } = expected[0];
  const ack = await request(owner, "PATCH", { id });
  expect(ack.payload.report).toEqual({ id, createdAt: expected[0].createdAt, issues: ["sync"], read: true });
  expected[0].read = true;
  expect((await request(owner)).payload.reports).toEqual(expected);
});

test("A racing diagnosis or retry cannot rewrite a delivered report or trigger another notification", async () => {
  const body = { ...incident(), diagnosis: "network" };
  let first;
  const { request, pushes, writes } = setup({
    beforeWrite: async send => { first = await send(staff, "POST", body); },
  });
  const second = await request(staff, "POST", { ...body, diagnosis: "busy" });
  expect(second.payload).toEqual(first.payload);
  expect((await request(staff, "POST", { requestId: body.requestId, issues: body.issues })).payload).toEqual(first.payload);
  expect(writes.map(write => write.expectedRevision)).toEqual([0, 0]);
  expect(pushes).toHaveLength(1);
  expect((await request(owner)).payload.reports).toEqual([{ ...first.payload.report, read: false, diagnosis: "network" }]);
});

test("Diagnosis is a closed enum on the client and server and disallowed on test reports", async () => {
  const { request, writes, reads, pushes } = setup();
  for (const diagnosis of ["synthetic draft", " network", "OFFLINE", "constructor", "__proto__", ["quota"], {}, null, 0]) {
    expect(isSupportDiagnosis(diagnosis)).toBe(false);
    const body = { ...incident(), diagnosis };
    await expect(requestSupport({}, () => true, "POST", body)).rejects.toThrow("Invalid support diagnosis");
    const response = await request({ ...staff, id: randomUUID() }, "POST", body);
    expect(response.statusCode).toBe(400);
    expect(JSON.stringify(response.payload)).not.toContain("synthetic draft");
  }
  expect((await request(owner, "POST", { ...incident(), issues: ["test"], diagnosis: "busy" })).statusCode).toBe(400);
  expect((await request(staff, "POST", { ...incident(), diagnosis: "busy", extra: "data" })).statusCode).toBe(400);
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
  expect(pushes).toEqual([]);
});

test("Legacy and unread reports survive invalid hints and diagnosis storage stays bounded to retained reports", async () => {
  const rows = Array.from({ length: 2000 }, (_, index) => ({
    id: index.toString(16).padStart(64, "0"), issues: ["sync"], createdAt: new Date(index).toISOString(), read: index === 1999,
  }));
  const diagnoses = { [rows[0].id]: "busy", [rows[1].id]: "private text", [rows.at(-1).id]: "denied", orphan: "quota" };
  const { request, writes } = setup({
    initial: { key: "fs-support-reports-v1", organizationId: "staff-support:" + owner.id,
      revision: 1, value: JSON.stringify(rows), metadata: { diagnoses } },
  });
  const inbox = await request(owner);
  expect(inbox.payload.reports[0].diagnosis).toBe("busy");
  expect(inbox.payload.reports[1]).toEqual(rows[1]);
  expect(JSON.stringify(inbox.payload)).not.toContain("private text");
  const sent = await request(staff, "POST", { ...incident(), diagnosis: "conflict" });
  expect(sent.statusCode).toBe(200);
  expect(writes[0].metadata.diagnoses).toEqual({ [rows[0].id]: "busy", [sent.payload.report.id]: "conflict" });
  expect(JSON.parse(writes[0].value).slice(1)).toEqual(rows.slice(0, -1));
});

test("A trusted platform-admin alias is accepted but a nested role is not", async () => {
  for (const [role, status] of [["platform-admin", 200], [{ name: "admin" }, 503]]) {
    const { request } = setup({ account: { ...rawOwner, app_metadata: { role } } });
    expect((await request(staff, "POST", incident())).statusCode).toBe(status);
  }
});

test("Missing or revoked owner access cannot silently route a report elsewhere", async () => {
  for (const options of [{ ownerId: "" }, { account: null }, { account: { ...rawOwner, id: randomUUID() } },
    { account: { ...rawOwner, app_metadata: { role: "admin", status: "paused" } } },
    { account: { ...rawOwner, app_metadata: { role: "coach" }, user_metadata: { role: "admin" } } }]) {
    const { request, writes } = setup(options);
    expect((await request(staff, "POST", incident())).statusCode).toBe(503);
    expect(writes).toEqual([]);
  }
});

test("Unreadable history stays untouched and an unverified write never produces a delivery receipt", async () => {
  for (const invalidRead of [
    () => ({ ok: false, enabled: false }),
    (key, organizationId) => ({ ok: true, enabled: true, entry: { key, organizationId, revision: 2, value: "invalid" } }),
  ]) {
    const { request, writes } = setup({ readResult: invalidRead });
    expect((await request(staff, "POST", incident())).statusCode).toBe(503);
    expect(writes).toEqual([]);
  }
  for (const invalidReceipt of [
    () => ({ ok: false, status: 503 }),
    entry => ({ ok: true, entry: { ...entry, value: "[]" } }),
  ]) {
    const { request, pushes } = setup({ invalidReceipt });
    const result = await request(staff, "POST", incident());
    expect(result.statusCode).toBe(503);
    expect(result.payload.ok).toBe(false);
    expect(pushes).toEqual([]);
  }
});

test("A full support inbox never discards unread reports to acknowledge a new delivery", async () => {
  const value = JSON.stringify(Array.from({ length: 2000 }, (_, i) => ({
    id: i.toString(16).padStart(64, "0"), issues: ["sync"], createdAt: new Date(i).toISOString(), read: false,
  })));
  const { request, writes } = setup({
    readResult: (key, organizationId) => ({ ok: true, enabled: true, entry: { key, organizationId, revision: 7, value } }),
  });
  expect((await request(staff, "POST", incident())).statusCode).toBe(503);
  expect(writes).toEqual([]);
});

test("Only the verified owner can send a standalone support test or request test reports", async () => {
  const { request, writes } = setup();
  const probe = { requestId: randomUUID(), issues: ["test"] };
  for (const actor of [staff, { ...owner, id: randomUUID() }, { ...owner, canPreviewWorkspaces: false }]) {
    expect((await request(actor, "POST", probe)).statusCode).toBe(403);
    expect((await request(actor, "GET", undefined, "/api/support-reports?includeTests=1")).statusCode).toBe(403);
  }
  for (const issues of [["test", "sync"], ["sync", "test"]]) {
    expect((await request(owner, "POST", { ...probe, issues })).statusCode).toBe(400);
  }
  expect(writes).toEqual([]);
});

test("A support test survives retry and is visible only to clients that opt in", async () => {
  const { request, writes, pushes } = setup({ notify: async () => "accepted" });
  const regular = await request(staff, "POST", incident());
  expect(regular.statusCode).toBe(200);
  const probe = { requestId: randomUUID(), issues: ["test"] };
  const sent = await request(owner, "POST", probe);
  expect(sent.statusCode).toBe(200);
  expect(sent.payload).toEqual({ ok: true, macPush: "accepted", report: {
    id: expect.stringMatching(/^[a-f0-9]{64}$/), issues: ["test"], createdAt: expect.any(String),
  } });
  expect((await request(owner, "POST", probe)).payload).toEqual({ ...sent.payload, macPush: "already-received" });
  expect(writes).toHaveLength(2);
  const regularRow = { ...regular.payload.report, read: false };
  const probeRow = { ...sent.payload.report, read: false };
  const inbox = await request(owner, "GET", undefined, "/api/support-reports?includeTests=1");
  expect(inbox.payload.reports).toHaveLength(2);
  expect(inbox.payload.reports).toEqual(expect.arrayContaining([regularRow, probeRow]));
  expect((await request(owner)).payload.reports).toEqual([regularRow]);
  expect((await request(owner, "GET", undefined, "/api/support-reports?includeTests=0")).payload.reports)
    .toEqual([regularRow]);
  expect(pushes).toMatchObject([regular, sent].map(response => ({
    ownerId: owner.id, confirmed: true, report: response.payload.report,
  })));
});

test("Two simultaneous submissions of the same test only notify for the winning revision", async () => {
  const probe = { requestId: randomUUID(), issues: ["test"] };
  let winner;
  const { request, writes, pushes } = setup({
    beforeWrite: async send => { winner = await send(owner, "POST", probe); },
    notify: async () => "accepted",
  });
  const replay = await request(owner, "POST", probe);
  expect(writes.map(entry => entry.expectedRevision)).toEqual([0, 0]);
  expect(winner.payload.macPush).toBe("accepted");
  expect(replay.payload).toEqual({ ...winner.payload, macPush: "already-received" });
  expect(pushes).toMatchObject([{ ownerId: owner.id, confirmed: true, report: winner.payload.report }]);
});

test("A failed Mac notification preserves delivery and keeps provider details private", async () => {
  const { request, pushes } = setup({ notify: async () => { throw new Error("private provider detail"); } });
  const sent = await request(staff, "POST", incident());
  const probe = await request(owner, "POST", { requestId: randomUUID(), issues: ["test"] });
  expect(sent.statusCode).toBe(200);
  expect(sent.payload).toEqual({ ok: true, report: {
    id: expect.any(String), issues: ["sync"], createdAt: expect.any(String),
  } });
  expect(probe.statusCode).toBe(200);
  expect(probe.payload).toEqual({ ok: true, macPush: "unavailable", report: {
    id: expect.any(String), issues: ["test"], createdAt: expect.any(String),
  } });
  const inbox = await request(owner, "GET", undefined, "/api/support-reports?includeTests=1");
  expect(inbox.payload.reports).toEqual(expect.arrayContaining([
    { ...sent.payload.report, read: false }, { ...probe.payload.report, read: false },
  ]));
  expect(pushes).toHaveLength(2);
});

test("Only the configured owner can query or change Mac alerts for a device", async () => {
  const device = "ab".repeat(32);
  const enabledDevices = new Set();
  const { request, writes, pushes, preferences } = setup({
    preference: async input => {
      if (input.action === "enable") enabledDevices.add(input.device);
      if (input.action === "disable") enabledDevices.delete(input.device);
      return enabledDevices.has(input.device);
    },
  });
  for (const actor of [staff, { ...owner, id: randomUUID() }, { ...owner, canPreviewWorkspaces: false }]) {
    for (const macAlerts of ["enable", "status", "disable"]) {
      expect((await request(actor, "POST", { device, macAlerts })).statusCode).toBe(403);
    }
  }
  expect(preferences).toEqual([]);
  const steps = [["enable", true], ["status", true], ["disable", false]];
  for (const [macAlerts, enabled] of steps) {
    const result = await request(owner, "POST", { device, macAlerts });
    expect(result.statusCode).toBe(200);
    expect(result.payload).toEqual({ ok: true, enabled });
  }
  expect(preferences).toEqual(steps.map(([action]) => ({ ownerId: owner.id, device, action })));
  expect(writes).toEqual([]);
  expect(pushes).toEqual([]);
});

test("Mac alert preferences reject malformed device IDs, unknown actions and extra fields", async () => {
  const { request, writes, pushes, preferences } = setup();
  const valid = { device: "a".repeat(64), macAlerts: "enable" };
  for (const body of [
    { ...valid, device: "a".repeat(63) }, { ...valid, device: "A".repeat(64) },
    { ...valid, device: "z".repeat(64) }, { ...valid, macAlerts: "send" },
    { ...valid, ownerId: randomUUID() }, { ...valid, ...incident() },
  ]) {
    expect((await request(owner, "POST", body)).statusCode).toBe(400);
  }
  expect(preferences).toEqual([]);
  expect(writes).toEqual([]);
  expect(pushes).toEqual([]);
});
