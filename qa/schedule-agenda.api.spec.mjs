import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createScheduleAgendaHandler } = require("../api/schedule-agenda.js");
const { agendaConfig, createAgendaClient, readAgenda } = require("../api/_lib/schedule-agenda.js");
const { apiRouteSecurity } = require("../src/core/permission-matrix.cjs");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");

const teamId = "11111111-1111-4111-8111-111111111111";
const organizationId = "22222222-2222-4222-8222-222222222222";
const user = { id: "33333333-3333-4333-8333-333333333333", role: "coach" };
const source = {
  teamId, organizationId, calendarId: "synthetic@group.calendar.google.com",
  provider: "projects/123456/locations/global/workloadIdentityPools/football/providers/production",
  serviceAccount: "reader@synthetic.iam.gserviceaccount.com",
};
const date = "2027-01-14";
const sample = {
  id: "one", organizer: { self: true, email: source.calendarId }, eventType: "default", status: "confirmed",
  summary: "[TEAM] Walkthrough", start: { dateTime: date + "T15:30:00Z" }, end: { dateTime: date + "T16:00:00Z" },
  description: "do not return", location: "do not return", hangoutLink: "do not return",
};
const expected = { title: "Walkthrough", start: "10:30", end: "11:00", audience: "TEAM" };
function platform() {
  return {
    ok: true, actor: { ...user, status: "active", profile: {
      userId: user.id, primaryTeamId: teamId, primaryOrganizationId: organizationId, status: "active",
    } },
    scope: {
      teams: [{ id: teamId, organizationId, status: "active" }],
      organizations: [{ id: organizationId, status: "active" }],
      memberships: [{ scope: "team", teamId, organizationId, relationship: "staff", status: "active", role: "medical" }],
    },
  };
}

test.beforeEach(() => rateLimitBuckets.clear());

async function invoke({ method = "GET", query = "date=" + date, actor = user, identity = platform(),
  config = () => source, list = async () => [expected] } = {}) {
  const calls = [];
  const handle = createScheduleAgendaHandler({
    readActor: async () => actor, readScope: async () => identity, config,
    list: async (...args) => { calls.push(args); return list(...args); },
  });
  const res = { headers: {}, calls, setHeader(k, v) { this.headers[k] = v; },
    end(value) { this.data = value && JSON.parse(value); } };
  await handle({ method, url: "/api/schedule-agenda?" + query, headers: {} }, res);
  return res;
}

test("Agenda defaults off, has no Preview credentials, and uses only a read-only Calendar token", async () => {
  const env = { NC_COURAGE_AGENDA: JSON.stringify(source) };
  expect(agendaConfig({ VERCEL_ENV: "production" })).toBeNull();
  expect(agendaConfig({ ...env, VERCEL_ENV: "preview" })).toBeNull();
  const production = { ...env, VERCEL_ENV: "production" };
  const configured = agendaConfig(production);
  expect(configured).toEqual(source);
  expect(createAgendaClient(configured).scopes).toEqual(["https://www.googleapis.com/auth/calendar.events.readonly"]);
  for (const invalid of [{ calendarId: "primary" }, { provider: "https://invalid.example" },
    { serviceAccount: "a@invalid.example" }, { teamId: "" }]) {
    expect(() => agendaConfig({ ...production, NC_COURAGE_AGENDA: JSON.stringify({ ...source, ...invalid }) })).toThrow();
  }
  const res = await invoke({ config: () => null });
  expect(res.data).toEqual({ ok: true, enabled: false });
  expect(res.calls).toHaveLength(0);
});

test("Agenda only allows one date and authenticated reads from the configured staff team", async () => {
  expect(apiRouteSecurity["/api/schedule-agenda"].actions).toEqual({ GET: "read" });
  const response = await invoke();
  expect(response.headers["Cache-Control"]).toBe("private, no-store");
  expect(response.calls).toEqual([[source, date]]);
  expect(response.data).toEqual({ ok: true, enabled: true, entries: [expected], date });
  for (const [opts, status] of [
    [{ actor: null }, 401], [{ actor: { ...user, playerOnly: true } }, 403],
    [{ actor: { ...user, role: "guest" } }, 403], [{ method: "POST" }, 405],
    [{ query: "date=2027-02-29" }, 400], [{ query: "date=" + date + "&calendarId=primary" }, 400],
    [{ query: "date=" + date + "&date=" + date }, 400], [{ query: "date=" + date + "&teamId=" + teamId }, 400],
  ]) {
    const res = await invoke(opts);
    expect(res.statusCode).toBe(status);
    expect(res.calls).toHaveLength(0);
  }
});

test("Agenda fails closed on stale or cross-tenant identity, even for bootstrap admins", async () => {
  for (const change of [
    p => p.actor.id = teamId, p => p.actor.status = "paused", p => p.actor.profile.status = "removed",
    p => p.actor.profile.primaryTeamId = user.id, p => p.actor.profile.primaryOrganizationId = user.id,
    p => p.scope.teams[0].organizationId = user.id, p => p.scope.organizations[0].status = "paused",
    p => p.scope.teams[0].status = "archived", p => p.scope.memberships[0].relationship = "player",
    p => p.scope.memberships[0].scope = "organization", p => p.scope.memberships[0].role = "guest",
    p => p.scope.memberships[0].teamId = user.id, p => p.scope.memberships[0].organizationId = user.id,
    p => p.scope.memberships[0].status = "paused", p => p.scope.memberships = [],
  ]) {
    const identity = platform();
    change(identity);
    const res = await invoke({ identity, actor: { ...user, role: "admin" } });
    expect(res.statusCode).toBe(403);
    expect(res.calls).toHaveLength(0);
  }
  const failed = await invoke({ list: () => { throw new Error(source.calendarId); } });
  expect(failed.statusCode).toBe(503);
  expect(failed.data).toEqual({ ok: false, reason: "Team agenda unavailable." });
});

function calendar(items, extra = {}) {
  return Response.json({ items, accessRole: "reader", timeZone: "America/New_York", ...extra });
}

function load(items, day = date, request = async () => calendar(items)) {
  return readAgenda(source, day, { request, getToken: async () => "synthetic" });
}

test("Only explicitly published, confirmed group events survive; never infer audience from text or public visibility", async () => {
  const excluded = [
    { summary: "All team training" }, { summary: "Staff", visibility: "public" }, { summary: "[TEAM]" },
    { summary: "[ALL] Clinic" }, { summary: "Individual [STAFF] Call" }, { summary: "[TEAM] https://invalid.example" },
    { summary: "[STAFF] Person@example.com" }, { visibility: "private" }, { visibility: "confidential" },
    { privateCopy: true }, { status: "cancelled" }, { status: "tentative" }, { eventType: "outOfOffice" },
    { organizer: { self: true, email: "other@example.com" } }, { organizer: { self: false, email: source.calendarId } },
    { attendees: [{ responseStatus: "accepted" }] }, { attendeesOmitted: true }, { start: {} },
    { start: { dateTime: date + "T11:00:00" } }, { start: { date: "2027-01-13" }, end: { date } },
  ];
  expect(await load(excluded.map((entry, id) => ({ ...sample, id: String(id), ...entry })))).toEqual([]);
});

test("Calendar pages are complete, chronological, deduplicated and reduced to Week fields", async () => {
  const calls = [];
  const result = await load([], date, async (url, init) => {
    expect(url.origin).toBe("https://www.googleapis.com");
    expect(url.pathname).toBe("/calendar/v3/calendars/" + encodeURIComponent(source.calendarId) + "/events");
    expect(init.headers.Authorization).toBe("Bearer synthetic");
    expect(init.redirect).toBe("error");
    expect(url.searchParams.get("singleEvents")).toBe("true");
    expect(url.searchParams.get("showDeleted")).toBe("false");
    expect(url.searchParams.get("fields")).not.toMatch(/location|description|hangoutLink/);
    calls.push(url.searchParams.get("pageToken"));
    if (calls.length === 1) return calendar([sample], { nextPageToken: "more" });
    return calendar([sample, { ...sample, id: "two", summary: "[STAFF] Review",
      start: { dateTime: "2027-01-13T23:30:00-05:00" }, end: { dateTime: date + "T01:30:00-05:00" } },
    { ...sample, id: "three", summary: "[ORG] Club day", start: { date }, end: { date: "2027-01-15" } }]);
  });
  expect(calls).toEqual([null, "more"]);
  expect(result).toEqual([
    { title: "Club day", start: null, end: null, audience: "ORG" },
    { title: "Review", start: "00:00", end: "01:30", audience: "STAFF" }, expected,
  ]);
  for (const accessRole of ["freeBusyReader", "writer", "owner"]) {
    await expect(load([], date, () => calendar([sample], { accessRole }))).rejects.toThrow();
  }
  await expect(load([], date, () => calendar([sample], { nextPageToken: "loop" }))).rejects.toThrow();
});

test("NC days use both local midnight boundaries over DST and exclude a midnight finish", async () => {
  for (const [day, hours] of [["2027-03-14", 23], ["2027-11-07", 25]]) {
    const result = await load([], day, url => {
      const from = url.searchParams.get("timeMin");
      const until = url.searchParams.get("timeMax");
      expect(Date.parse(until) - Date.parse(from)).toBe(hours * 3600000);
      return calendar([{ ...sample, start: { dateTime: from }, end: { dateTime: until } },
        { ...sample, id: "earlier", start: { dateTime: day + "T00:00:00Z" }, end: { dateTime: from } }]);
    });
    expect(result).toEqual([{ ...expected, start: "00:00", end: "24:00" }]);
  }
});
