import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const { createNotificationReceiptsHandler } = require("../api/notification-receipts.js");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");

const actorId = "11111111-1111-4111-8111-111111111111";
const organizationId = "22222222-2222-4222-8222-222222222222";
const teamId = "33333333-3333-4333-8333-333333333333";
const otherTeamId = "44444444-4444-4444-8444-444444444444";
const otherUserId = "55555555-5555-4555-8555-555555555555";
const otherOrganizationId = "66666666-6666-4666-8666-666666666666";
const staff = { organizationId, teamId, scope: "team", role: "coach", relationship: "staff", status: "active" };
const [first, second, third] = ["a", "b", "c"].map(value => value.repeat(64));

test.beforeEach(() => rateLimitBuckets.clear());

function setup({ actor = { id: actorId, role: "coach", status: "active" }, membership = staff,
  scopeUser = actorId, scopeStatus = "active", teamStatus = "active", race = false,
  profileStatus = "active", orgStatus = "active", localTeam = "" } = {}) {
  const reads = [];
  const writes = [];
  let current = null;
  const handler = createNotificationReceiptsHandler({
    readActor: async () => actor,
    readScope: async () => ({
      ok: true,
      actor: { id: scopeUser, status: scopeStatus, profile: { primaryTeamId: teamId, status: profileStatus } },
      scope: { teams: [{ id: teamId, organizationId, status: teamStatus, legacyTeamId: "team-north-carolina-courage" }],
        organizations: [{ id: organizationId, status: orgStatus }], memberships: [membership] },
    }),
    readRecord: async (key, org) => {
      reads.push({ key, org });
      return { ok: true, enabled: true, entry: current && { ...current } };
    },
    writeRecord: async (entry, expectedRevision) => {
      writes.push({ ...entry, expectedRevision });
      if (race && writes.length === 2) {
        // A different device committed a receipt after this device's read.
        current = { ...current, value: JSON.stringify([first, second]), revision: current.revision + 1 };
      }
      if (expectedRevision !== (current?.revision ?? 0)) {
        return { ok: false, enabled: true, status: 409, conflict: true, currentRevision: current?.revision ?? 0 };
      }
      current = { ...entry, revision: expectedRevision + 1 };
      return { ok: true, enabled: true, entry: { ...current } };
    },
  });

  async function request(method = "GET", body) {
    const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
      method, url: "/api/notification-receipts?teamId=" + localTeam, headers: { authorization: "Bearer synthetic" },
    });
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      end(text) { this.payload = text ? JSON.parse(text) : undefined; },
    };
    await handler(req, res);
    return res;
  }
  return { reads, writes, request, post: receipts => request("POST", { teamId, receipts }) };
}

function expectReceipts(response, receipts) {
  expect(response.statusCode).toBe(200);
  expect(response.headers["cache-control"]).toContain("no-store");
  expect(response.payload).toMatchObject({ ok: true, userId: actorId, teamId });
  expect([...response.payload.receipts].sort()).toEqual([...receipts].sort());
}

test("Bell receipts belong to the signed-in account and team, and duplicate saves are idempotent", async () => {
  const app = setup();
  expectReceipts(await app.request(), []);
  expect(app.writes).toHaveLength(0);
  const { key, org } = app.reads[0];
  expect(org).toBe(organizationId);
  expect(key).toContain(teamId);
  expect(key).toContain(actorId);
  expectReceipts(await app.post([first]), [first]);
  expectReceipts(await app.post([second, second]), [first, second]);
  expectReceipts(await app.post([first]), [first, second]);
  expectReceipts(await app.request(), [first, second]);
  expect(app.writes).toHaveLength(2);
  expect(app.writes.map(write => write.expectedRevision)).toEqual([0, 1]);
  for (const write of app.writes) expect(write).toMatchObject({ key, organizationId });
  expect(JSON.parse(app.writes[1].value).sort()).toEqual([first, second]);
});

test("Both supported legacy team IDs resolve to the same verified team as its UUID", async () => {
  for (const localTeam of ["team-ncc-first", "team-north-carolina-courage", teamId]) {
    const app = setup({ localTeam });
    expectReceipts(await app.request(), []);
    expectReceipts(await app.post([first]), [first]);
    expect(app.writes[0].key).toContain(teamId);
  }
});

test("A revision conflict merges receipts from both devices without losing the earlier history", async () => {
  const app = setup({ race: true });
  expectReceipts(await app.post([first]), [first]);
  expectReceipts(await app.post([third]), [first, second, third]);
  expect(app.writes.map(write => write.expectedRevision)).toEqual([0, 1, 2]);
  expectReceipts(await app.request(), [first, second, third]);
});

test("Bell receipts require authenticated, active staff membership covering the verified organization and team", async () => {
  const anonymous = setup({ actor: null });
  expect((await anonymous.request()).statusCode).toBe(401);
  for (const options of [
    { scopeUser: otherUserId }, { scopeStatus: "paused" }, { teamStatus: "archived" },
    { profileStatus: "paused" }, { orgStatus: "paused" }, { localTeam: otherTeamId }, { localTeam: "other" },
    { membership: { ...staff, role: "guest" } },
    { membership: { ...staff, status: "paused" } },
    { membership: { ...staff, relationship: "contractor" } },
    { membership: { ...staff, organizationId: otherOrganizationId } },
    { membership: { ...staff, teamId: otherTeamId } },
  ]) {
    const app = setup(options);
    expect((await app.request()).statusCode).toBe(403);
    expect((await app.post([first])).statusCode).toBe(403);
    expect(app.reads).toEqual([]);
    expect(app.writes).toEqual([]);
  }
});

test("A stale team, supplied target user or invalid digest cannot write bell receipts", async () => {
  const app = setup();
  expect((await app.request("POST", { teamId: otherTeamId, receipts: [first] })).statusCode).toBe(403);
  for (const body of [
    { teamId, userId: otherUserId, receipts: [first] }, { teamId, receipts: first },
    { teamId, receipts: [first, "QA reminder"] }, { teamId, receipts: [second.toUpperCase()] },
    { teamId, receipts: [third.slice(1)] }, { teamId, receipts: [null] },
  ]) {
    expect((await app.request("POST", body)).statusCode).toBe(400);
  }
  expect(app.writes).toEqual([]);
});
