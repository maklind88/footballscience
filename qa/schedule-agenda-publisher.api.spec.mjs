import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const { agendaConfig } = require("../api/_lib/schedule-agenda.js");
const { snapshotRequest, readApprovedAgenda, readApprovedWindow, validSnapshot } = require("../api/_lib/schedule-agenda-snapshot.js");
const { createAgendaPublisher, identifyPublisher } = require("../api/schedule-agenda-publish.js");
const { createScheduleAgendaHandler } = require("../api/schedule-agenda.js");
const { currentStaffTeam } = require("../api/_lib/schedule-agenda-staff.js");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
const hash = value => createHash("sha256").update(value).digest("hex");
const calendarId = "example@group.calendar.google.com";
const source = {
  type: "approved", timeZone: "Etc/UTC", calendarHash: hash(calendarId),
  clientId: "123456-abc.apps.googleusercontent.com", publisherHash: hash("owner"),
  teamId: "11111111-1111-4111-8111-111111111111", organizationId: "22222222-2222-4222-8222-222222222222",
  publisherId: "33333333-3333-4333-8333-333333333333",
};
const other = { ...source, teamId: "44444444-4444-4444-8444-444444444444",
  organizationId: "55555555-5555-4555-8555-555555555555", calendarHash: hash("other"),
  clientId: "456.apps.googleusercontent.com", publisherHash: hash("someone else") };
const date = new Date().toISOString().slice(0, 10);
const start = date + "T14:00:00.000Z";
const end = date + "T15:00:00.000Z";
const entry = { start, end, title: "Briefing", audience: "STAFF" };
const event = {
  created: "2026-01-01T14:00:00Z", status: "confirmed", eventType: "default", organizer: { email: calendarId, self: true },
  id: "event1", start: { dateTime: start }, end: { dateTime: end }, summary: "Briefing",
  location: "sensitive", description: "sensitive", privateLink: "sensitive",
};
const body = { timeZone: source.timeZone, calendarHash: source.calendarHash, capturedMs: Date.now(), entries: [entry] };
const settings = (...sources) => agendaConfig({ VERCEL_ENV: "production", SCHEDULE_TEAM_AGENDAS: JSON.stringify(sources) });

function script(events, { allowLocations = false } = {}) {
  const state = new Map();
  const posts = [];
  const reads = [];
  const store = {
    setProperty: (key, value) => state.set(key, value), getProperty: key => state.get(key),
    deleteProperty: key => state.delete(key),
  };
  const globals = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: key => key === "TIME_ZONE" ? source.timeZone : calendarId }),
      getUserProperties: () => store,
    },
    Utilities: {
      Charset: {}, DigestAlgorithm: {}, computeDigest: (_, s) => Array.from(Buffer.from(hash(s), "hex")),
      parseDate: value => new Date(value), formatDate: () => date, base64DecodeWebSafe: () => "",
      newBlob: () => ({ getDataAsString: () => JSON.stringify({ aud: source.clientId, sub: "owner" }) }),
    },
    Calendar: { Events: { list(id, options) {
      reads.push(options.fields);
      expect(id).toBe(calendarId);
      expect(options.singleEvents).toBe(true);
      expect(options.fields).not.toMatch(/description|hangoutLink/);
      if (!allowLocations) expect(options.fields).not.toContain("location");
      return { accessRole: "owner", timeZone: source.timeZone, items: events };
    } } },
    ScriptApp: {
      getIdentityToken: () => "test.id.token", getProjectTriggers: () => [],
      newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    UrlFetchApp: { fetch(url, init) {
      expect(url).toBe("https://footballscience.xyz/api/schedule-agenda-publish");
      expect(init.followRedirects).toBe(false);
      const next = JSON.parse(init.payload);
      expect(validSnapshot(next, source, Date.now())).toBe(true);
      posts.push(next);
      return { getResponseCode: () => 200, getContentText: () => '{"ok":true}' };
    } },
  };
  vm.runInNewContext(readFileSync(new URL("../scripts/schedule-agenda-google/Code.gs", import.meta.url), "utf8"), globals);
  return { apps: globals, posts, state, reads };
}

test("Calendar-wide sharing requires an active owner opt-in, follows edits and never sends guest data", () => {
  const events = [event, { ...event, id: "second", summary: "Lift @ Gym", visibility: "private",
    attendees: [{ email: "sensitive" }], organizer: { self: false } },
    { ...event, id: "third", summary: "All day", start: { date: "2027-01-04" }, end: { date: "2027-01-05" } }];
  const { apps, posts, state, reads } = script(events);
  expect(() => apps.shareAllBookings_()).toThrow(/Not connected/);
  apps.connect_();
  expect(posts.at(-1).entries).toEqual([]);
  apps.shareAllBookings_();
  expect(reads.at(-1)).not.toMatch(/attendees|organizer|description|location/);
  expect(posts.at(-1).entries).toEqual([entry, { ...entry, title: "Lift at Gym" },
    { ...entry, title: "All day", start: "2027-01-04", end: "2027-01-05" }]);
  expect(JSON.stringify(posts)).not.toMatch(/sensitive|event1|guest/);
  const review = apps.reviewDay(date);
  expect(review.automatic).toBe(true);
  expect(() => apps.setSharing(date, review.rows[0].fingerprint, "TEAM")).toThrow(/sharing is enabled/);
  events[0] = { ...event, status: "cancelled" };
  events[1].summary = "Revised";
  events[1].start = { dateTime: date + "T13:00:00Z" };
  events.pop();
  events.push({ ...event, id: "fourth", summary: "New booking" });
  apps.refresh_();
  expect(posts.at(-1).entries).toEqual([{ ...entry, title: "Revised", start: date + "T13:00:00.000Z" },
    { ...entry, title: "New booking" }]);
  expect(JSON.stringify([...state])).not.toMatch(/Briefing|Revised|sensitive/);
  apps.resumeApprovals_();
  expect(posts.at(-1).entries).toEqual([]);
  expect(posts.at(-1).allowDelayedDisplay).toBe(false);
  expect(apps.reviewDay(date).automatic).toBe(false);
});

test("Only an opted-in automatic publisher shares eligible venue labels through the approved day feed", async () => {
  const events = [{ ...event, location: "  Pitch 1 " }, { ...event, id: "room", visibility: "public", location: "Locker room" }];
  const { apps, posts, state, reads } = script(events, { allowLocations: true });
  expect(() => apps.shareLocations_()).toThrow(/Not connected/);
  apps.connect_();
  expect(() => apps.shareLocations_()).toThrow(/requires automatic/);
  apps.shareAllBookings_();
  expect(reads.every(fields => !fields.includes("location"))).toBe(true);
  expect(posts.at(-1).entries).toEqual([entry, entry]);
  apps.shareLocations_();
  expect(reads.at(-1)).toContain("visibility,privateCopy,eventType,location");
  expect(reads.at(-1)).not.toMatch(/attendees|organizer/);
  const latest = posts.at(-1);
  const locations = ["Pitch 1", "Locker room"];
  expect(latest.entries).toEqual(locations.map(location => ({ ...entry, location })));
  const load = async () => ({ captured_ms: latest.capturedMs, entries: latest.entries });
  const day = await readApprovedAgenda(source, date, { load, now: () => latest.capturedMs });
  expect(day.entries).toEqual(locations.map(location => ({ ...entry, start: "14:00", end: "15:00", location })));
  expect(apps.reviewDay(date).rows.map(row => row.location)).toEqual(locations);
  expect(JSON.stringify([...state])).not.toMatch(/Pitch 1|Locker room/);
  delete events[1].location;
  events[0].location = "Pitch 2";
  apps.refresh_();
  expect(posts.at(-1).entries).toEqual([{ ...entry, location: "Pitch 2" }, entry]);
  apps.stopSharingLocations_();
  expect(reads.at(-1)).not.toContain("location");
  expect(posts.at(-1).entries).toEqual([entry, entry]);
  expect(apps.reviewDay(date).automatic).toBe(true);
});

test("Location sharing suppresses private copies, unsafe text, links and contact details without hiding time slots", () => {
  const invalid = [null, 15, "", "   ", "x".repeat(121), "Room\nPhone", "<img>", "https://example.org/meet",
    "meet.google.com", "host@example.org", "(919) 555-1234", "+1 800 555 0199", "Cary\u200b"];
  const changes = [{ visibility: "private" }, { visibility: "confidential" }, { privateCopy: true },
    { visibility: "unknown" }, { eventType: "focusTime" }, { location: undefined }, ...invalid.map(location => ({ location }))];
  const events = changes.map((edit, i) => ({ ...event, id: String(i), ...edit }));
  const { apps, posts } = script(events, { allowLocations: true });
  apps.connect_();
  apps.shareAllBookings_();
  apps.shareLocations_();
  expect(posts.at(-1).entries).toEqual(events.map(() => entry));
  expect(JSON.stringify(apps.reviewDay(date))).not.toContain("sensitive");
  for (const location of [...invalid, " Untrimmed "]) {
    expect(validSnapshot({ ...body, entries: [{ ...entry, location }] }, source, body.capturedMs)).toBe(false);
  }
  for (const extra of [{ audience: "TEAM" }, { notes: "secret" }]) {
    expect(validSnapshot({ ...body, entries: [{ ...entry, location: "Pitch 1", ...extra }] }, source, body.capturedMs)).toBe(false);
  }
});

test("Location consent is paired, requires successful activation and ends when revoked, disconnected or set to manual", () => {
  const { apps, posts, state, reads } = script([{ ...event, location: "Pitch 1" }], { allowLocations: true });
  apps.connect_();
  apps.shareAllBookings_();
  const send = apps.UrlFetchApp.fetch;
  apps.UrlFetchApp.fetch = () => ({ getResponseCode: () => 403 });
  expect(() => apps.shareLocations_()).toThrow(/not confirmed/);
  expect(apps.reviewDay(date).locations).toBe(false);
  apps.UrlFetchApp.fetch = send;
  apps.shareLocations_();
  state.set("shareLocations", "another-pair");
  apps.refresh_();
  expect(posts.at(-1).entries).toEqual([entry]);
  expect(reads.at(-1)).not.toContain("location");
  apps.shareLocations_();
  apps.UrlFetchApp.fetch = () => ({ getResponseCode: () => 403 });
  expect(() => apps.stopSharingLocations_()).toThrow(/not confirmed/);
  apps.UrlFetchApp.fetch = send;
  apps.refresh_();
  expect(posts.at(-1).entries).toEqual([entry]);
  apps.shareLocations_();
  apps.resumeApprovals_();
  apps.shareAllBookings_();
  expect(posts.at(-1).entries).toEqual([entry]);
  apps.shareLocations_();
  apps.disconnect_();
  apps.connect_();
  apps.shareAllBookings_();
  expect(posts.at(-1).entries).toEqual([entry]);
});

test("Automatic sharing does not carry over to another pairing, a failed activation or a reconnect", () => {
  const { apps, posts, state } = script([event]);
  apps.connect_();
  const send = apps.UrlFetchApp.fetch;
  apps.UrlFetchApp.fetch = () => ({ getResponseCode: () => 403 });
  expect(() => apps.shareAllBookings_()).toThrow(/not confirmed/);
  expect(apps.reviewDay(date).automatic).toBe(false);
  apps.UrlFetchApp.fetch = send;
  apps.shareAllBookings_();
  const active = state.get("active");
  state.set("active", "another-pair");
  expect(apps.reviewDay(date).automatic).toBe(false);
  expect(() => apps.refresh_()).toThrow(/Not connected/);
  state.set("active", active);
  apps.disconnect_();
  expect(posts.at(-1).entries).toEqual([]);
  apps.connect_();
  expect(apps.reviewDay(date).automatic).toBe(false);
  expect(posts.at(-1).entries).toEqual([]);
});

test("Automatic sharing keeps unsafe titles neutral and never publishes a partial calendar", () => {
  const events = Array.from({ length: 110 }, (_, i) => ({ ...event, id: "entry" + i,
    summary: ["https://private.example", "person@example.com", "meet.google.com/secret", "", "Draft"][i] ?? "Meeting" }));
  const { apps, posts } = script(events);
  apps.connect_();
  apps.shareAllBookings_();
  expect(posts.at(-1).entries).toHaveLength(110);
  expect(posts.at(-1).allowDelayedDisplay).toBe(true);
  expect(posts.at(-1).entries.slice(0, 4).every(row => row.title === "Calendar event")).toBe(true);
  for (let i = 110; i < 2501; i++) events.push({ ...event, id: "entry" + i });
  expect(() => apps.refresh_()).toThrow(/limit/);
  expect(posts).toHaveLength(2);
});

test("Private Google owner approves an instance, time follows, content changes require fresh consent", () => {
  const events = [{ ...event, recurringEventId: "series", originalStartTime: event.start },
    { ...event, id: "event2", recurringEventId: "series", originalStartTime: event.end }];
  const { apps, posts, state } = script(events);
  const view = apps.reviewDay(date);
  expect(JSON.stringify(view)).not.toMatch(/sensitive|test.id.token|event1/);
  const approval = view.rows[0].fingerprint;
  expect(() => apps.setSharing(date, approval, "STAFF")).toThrow();
  expect(posts).toHaveLength(0);
  apps.connect_();
  expect(posts.at(-1).entries).toEqual([]);
  apps.setSharing(date, approval, "STAFF");
  expect(posts.at(-1).entries).toEqual([entry]);
  events[0].start = { dateTime: date + "T13:45:00Z" };
  apps.refresh_();
  expect(posts.at(-1).entries).toEqual([{ ...entry, start: date + "T13:45:00.000Z" }]);
  events[0].summary = "Private change";
  expect(() => apps.setSharing(date, approval, "ORG")).toThrow();
  apps.refresh_();
  events[0].summary = event.summary;
  apps.refresh_();
  expect(posts.slice(-2).map(p => p.entries)).toEqual([[], []]);
  expect(JSON.stringify([...state])).not.toMatch(/Briefing|Private change|test.id.token|sensitive/);
});

test("Cancellation, private details, ineligible bookings and withdrawal remove previously shared items", () => {
  const events = [event];
  const { apps, posts } = script(events);
  apps.connect_();
  const approval = apps.reviewDay(date).rows[0].fingerprint;
  for (const change of [{ visibility: "private" }, { visibility: "confidential" }, { privateCopy: true },
    { status: "cancelled" }, { status: "tentative" }, { attendees: [{}] }, { attendeesOmitted: true },
    { organizer: { self: false } }, { eventType: "focusTime" }, { recurrence: ["weekly"] }, { summary: "person@example.com" }]) {
    apps.setSharing(date, approval, "TEAM");
    events[0] = { ...event, ...change };
    apps.refresh_();
    expect(posts.at(-1).entries).toEqual([]);
    expect(apps.reviewDay(date).rows).toHaveLength(0);
    events[0] = event;
  }
  apps.setSharing(date, approval, "ORG");
  apps.setSharing(date, approval, "");
  expect(posts.at(-1).entries).toEqual([]);
  apps.setSharing(date, approval, "TEAM");
  events.pop();
  apps.refresh_();
  expect(posts.at(-1).entries).toEqual([]);
  apps.disconnect_();
  expect(() => apps.refresh_()).toThrow();
});

test("Independent Google audiences cannot pair to another team or reuse a calendar", async () => {
  const config = settings(source, other);
  for (const field of ["teamId", "clientId", "calendarHash", "publisherHash"]) {
    expect(() => settings(source, { ...other, [field]: source[field] })).toThrow();
  }
  const verify = claims => identifyPublisher("Bearer synthetic", config, { verifyIdToken: async args => {
    expect(args.audience).toEqual([source.clientId, other.clientId]);
    return { getPayload: () => ({ sub: "owner", aud: source.clientId, exp: 3000000000, ...claims }) };
  } });
  expect(await verify()).toEqual(source);
  for (const claims of [{ aud: other.clientId }, { sub: "someone else" }, { exp: 1 }]) expect(await verify(claims)).toBeNull();
  expect(await identifyPublisher("Bearer invalid", config, { verifyIdToken: async () => { throw new Error(); } })).toBeNull();
});

function identity({ teamId, organizationId, publisherId: id } = source, role = "coach") {
  return {
    ok: true, actor: { id, bootstrapRole: role, status: "active", profile: {
      userId: id, primaryTeamId: teamId, primaryOrganizationId: organizationId, status: "active",
    } },
    scope: {
      teams: [{ id: teamId, organizationId, status: "active", name: "Home" }],
      organizations: [{ id: organizationId, status: "active" }],
      memberships: [{ scope: "team", teamId, organizationId, relationship: "staff", status: "active", role }],
    },
  };
}

function response() {
  return { setHeader() {}, end(value) { this.data = JSON.parse(value); } };
}

function organizationPublisher() {
  const context = identity(source, "admin");
  const clubId = "66666666-6666-4666-8666-666666666666";
  context.actor.profile.primaryClubId = clubId;
  context.scope.clubs = [{ id: clubId, organizationId: source.organizationId, status: "active" }];
  context.scope.teams[0].clubId = clubId;
  Object.assign(context.scope.memberships[0], { scope: "organization", teamId: "", clubId: "" });
  return context;
}

test("An organization admin needs an explicit publisher pairing, matching primary club and active staff scope", () => {
  const actor = { id: source.publisherId, role: "admin" };
  expect(currentStaffTeam(actor, organizationPublisher(), [source])?.team.id).toBe(source.teamId);
  for (const pair of [other, { ...source, publisherId: other.teamId }, { ...source, type: undefined }]) {
    expect(currentStaffTeam(actor, organizationPublisher(), [pair])).toBeNull();
  }
  for (const change of [
    p => p.actor.bootstrapRole = "coach", p => p.actor.profile.primaryClubId = other.teamId,
    p => p.scope.clubs[0].status = "paused", p => p.scope.memberships[0].organizationId = other.organizationId,
    p => p.scope.memberships[0].role = "medical", p => p.scope.memberships[0].relationship = "guest",
    p => p.scope.memberships[0].status = "removed", p => p.scope.memberships[0].teamId = other.teamId,
  ]) {
    const context = organizationPublisher();
    change(context);
    expect(currentStaffTeam(actor, context, [source])).toBeNull();
  }
});

test("Only the paired active writer can publish an exact, recent snapshot. Staff read through Week.", async () => {
  const saves = [];
  async function publish(value, actor = identity(), authorized = true) {
    rateLimitBuckets.clear();
    const handler = createAgendaPublisher({
      config: () => [source], identify: async () => authorized ? source : null,
      now: () => body.capturedMs, readScope: async () => actor,
      save: async (config, item) => {
        saves.push([config, item]);
        return { captured_ms: item.capturedMs };
      },
    });
    const res = response();
    const req = Object.assign(Readable.from([JSON.stringify(value)]), { headers: {}, method: "POST", url: "/api/schedule-agenda-publish" });
    await handler(req, res);
    return res;
  }
  expect((await publish(body, identity(), false)).statusCode).toBe(401);
  for (const p of [identity(other), identity(source, "medical"), { ok: false }]) {
    expect((await publish(body, p)).statusCode).toBe(403);
  }
  for (const edit of [{ teamId: other.teamId }, { calendarHash: other.calendarHash }, { capturedMs: 0 },
    { entries: Array(2501).fill(entry) }, { allowDelayedDisplay: "false" },
    { allowDelayedDisplay: true, entries: [{ ...entry, audience: "TEAM" }] },
    { entries: [{ ...entry, description: "secret" }] }, { entries: [{ ...entry, audience: "EVERYONE" }] },
    { entries: [{ ...entry, title: "https://private.invalid" }] }, { entries: [{ ...entry, end: start }] }]) {
    expect((await publish({ ...body, ...edit })).statusCode).toBe(400);
  }
  expect(saves).toHaveLength(0);
  expect((await publish(body)).data).toEqual({ ok: true });
  expect(saves).toEqual([[source, body]]);
  const large = { ...body, allowDelayedDisplay: true, entries: Array(2500).fill(entry) };
  expect((await publish(large)).statusCode).toBe(200);
  expect(saves.at(-1)[1].entries).toHaveLength(2500);
  expect((await publish({ ...body, extra: "x".repeat(4194304) })).statusCode).toBe(413);
  expect((await publish(body, organizationPublisher())).statusCode).toBe(200);
  const load = async () => ({ captured_ms: body.capturedMs, entries: saves[0][1].entries });
  for (const role of ["coach", "medical", "admin"]) {
    const viewer = role === "admin" ? source : { ...source, publisherId: other.teamId };
    const handler = createScheduleAgendaHandler({
      readAccess: async () => ({}),
      config: () => [source], readActor: async () => ({ id: viewer.publisherId, role }),
      readScope: async () => role === "admin" ? organizationPublisher() : identity(viewer, role),
      readApproved: (s, d) => readApprovedAgenda(s, d, { load, now: () => body.capturedMs }),
    });
    const res = response();
    await handler({ method: "GET", url: "/api/schedule-agenda?date=" + date, headers: {} }, res);
    expect(res.data.entries).toEqual([{ ...entry, start: "14:00", end: "15:00" }]);
    expect(JSON.stringify(res.data)).not.toContain(source.publisherId);
  }
  await expect(readApprovedAgenda(source, date, { load, now: () => body.capturedMs + 900000 })).rejects.toThrow();
});

test("Only age-aware staff displays may read a delayed automatic agenda; expiry is absolute", async () => {
  const snapshot = { captured_ms: body.capturedMs, entries: [entry], allow_delayed_display: true };
  let age = 900000;
  const deps = { load: async () => snapshot, now: () => body.capturedMs + age };
  const handler = createScheduleAgendaHandler({
    readAccess: async () => ({}), readScope: async () => organizationPublisher(),
    config: () => [source], readActor: async () => ({ id: source.publisherId, role: "admin" }),
    readApproved: (s, d, options) => readApprovedAgenda(s, d, { ...deps, ...options }),
  });
  async function get(headers = { "x-agenda-display": "delayed-v1" }) {
    rateLimitBuckets.clear();
    const res = response();
    await handler({ method: "GET", url: "/api/schedule-agenda?date=" + date, headers }, res);
    return res;
  }
  await expect(readApprovedWindow(source, deps)).rejects.toThrow();
  expect((await get({})).statusCode).toBe(503);
  expect((await get()).data).toMatchObject({ freshForMs: 0, capturedMs: body.capturedMs,
    remainingMs: 85500000, entries: [{ title: "Briefing" }] });
  snapshot.allow_delayed_display = false;
  expect((await get()).statusCode).toBe(503);
  snapshot.allow_delayed_display = true;
  age = 86400000;
  expect((await get()).statusCode).toBe(503);
  age = -10001;
  expect((await get()).statusCode).toBe(503);
  age = 1000;
  snapshot.entries = [];
  expect((await get()).data).toMatchObject({ freshForMs: 899000, entries: [] });
});

test("Writes use a strict freshness predicate on the paired row only; no insert or tenant override", async () => {
  const result = await snapshotRequest(source, body, {
    credentials: { url: "https://test.invalid", serviceRoleKey: "test" },
    request: (url, options) => {
      const query = new URL(url).searchParams;
      expect(options.method).toBe("PATCH");
      expect(query.get("captured_ms")).toBe("lt." + body.capturedMs);
      expect(query.get("organization_id")).toBe("eq." + source.organizationId);
      expect(query.get("team_id")).toBe("eq." + source.teamId);
      expect(query.get("publisher_id")).toBe("eq." + source.publisherId);
      expect(query.get("calendar_hash")).toBe("eq." + source.calendarHash);
      expect(JSON.parse(options.body)).toEqual({
        captured_ms: body.capturedMs, entries: body.entries, allow_delayed_display: false,
      });
      return Response.json([]);
    },
  });
  expect(result).toBeUndefined();
});
