import { test, expect } from "@playwright/test";
import { Readable } from "node:stream";
import { createAgendaPublisher } from "../api/schedule-agenda-publish.js";
import { recordScheduleChanges, scheduleNotices } from "../api/_lib/home-schedule-notices.js";

const zone = "America/New_York";
const date = "2027-01-21";
const now = Date.parse(date + "T14:00:00.000Z");
const source = {
  type: "approved", timeZone: zone, calendarHash: "a".repeat(64),
  teamId: "11111111-1111-4111-8111-111111111111", organizationId: "22222222-2222-4222-8222-222222222222",
  publisherId: "33333333-3333-4333-8333-333333333333",
};
const team = { id: source.teamId, organizationId: source.organizationId, status: "active" };
const actor = { id: source.publisherId, role: "coach", status: "active" };
const event = {
  title: "NCC Training", location: "Pitch 1", audience: "STAFF",
  start: date + "T16:00:00.000Z", end: date + "T18:00:00.000Z",
};
const later = { ...event, start: date + "T16:30:00.000Z", location: "Locker room" };
const snapshot = (entries, capturedMs = now) => ({ entries, capturedMs, timeZone: zone, calendarHash: source.calendarHash });

function fixture() {
  let saved = null;
  const deps = {
    readRecord: async () => ({ ok: true, entry: saved }),
    writeRecord: async (entry, revision) => {
      expect(revision).toBe(saved?.revision || 0);
      expect(entry.organizationId).toBe(team.organizationId);
      expect(entry.key).toContain(team.id);
      expect(entry.value).not.toMatch(/NCC|Training|Pitch|Locker room|STAFF/);
      saved = entry;
      return { ok: true, entry };
    },
  };
  return {
    record: (entries, capturedMs) => recordScheduleChanges(source, snapshot(entries, capturedMs), deps),
    read: (entries, overrides) => scheduleNotices({
      actor, team, source, zone, now, date, deps, agenda: { entries, remainingMs: 1000, timeZone: zone }, ...overrides,
    }),
    saved: () => saved,
  };
}

test("Only changes to an approved event produce a notice, with stable revision across unchanged refreshes", async () => {
  const { record, read, saved } = fixture();
  await record([event], now - 60000);
  expect(await read([event])).toEqual([]);
  const match = { ...event, title: "Match", start: "2027-01-22T16:00:00.000Z", end: "2027-01-22T18:00:00.000Z" };
  await record([match, later], now - 30000);
  const updates = await read([later, match]);
  expect(updates).toEqual([{
    kind: "schedule-change", date, title: event.title, previous: "11:00", start: "11:30",
    location: later.location, venueChanged: true, time: "08:59", revision: expect.stringMatching(/^[a-f0-9]{64}$/),
  }]);
  await record([later, match]);
  await record([event], now - 50000);
  expect(saved().revision).toBe(2);
  expect(await read([later, match])).toEqual(updates);
  expect(await read([event])).toEqual([]);
  expect(await read([match])).toEqual([]);
  expect(await read([later], { team: { ...team, id: team.organizationId } })).toEqual([]);
  expect(await read([later], { actor: { ...actor, playerOnly: true } })).toEqual([]);
  expect(await read([later], { source: { ...source, calendarHash: "b".repeat(64) } })).toEqual([]);
  expect(await read([later], { agenda: { entries: [later], remainingMs: 0, timeZone: zone } })).toEqual([]);
  expect(await read([later], { now: Date.parse(later.end) })).toEqual([]);
});

test("A calendar larger than 100 still detects a changed start time", async () => {
  const { record, read } = fixture();
  const others = Array.from({ length: 109 }, (_, i) => ({ ...event, title: "Event " + i }));
  await record([...others, event], now - 60000);
  await record([...others, later], now);
  expect(await read([...others, later])).toMatchObject([{ title: event.title, previous: "11:00", start: "11:30" }]);
});

test("Venue-only changes are actionable, withdrawal, duplicate titles and sharing toggles are silent", async () => {
  const { record, read } = fixture();
  const changed = { ...event, location: later.location };
  const noLocation = { ...event };
  delete noLocation.location;
  await record([event], now - 8000);
  await record([changed], now - 7000);
  const [notice] = await read([changed]);
  expect(notice).toMatchObject({ venueChanged: true, location: later.location, start: "11:00" });
  expect(notice).not.toHaveProperty("previous");
  expect(await read([changed, event])).toEqual([]);
  await record([noLocation], now - 6000);
  expect(await read([noLocation])).toEqual([]);
  await record([changed], now - 5000);
  expect(await read([changed])).toEqual([]);
  await record([changed, later], now - 4000);
  await record([later], now - 3000);
  expect(await read([later])).toEqual([]);
  await record([], now - 2000);
  await record([event], now - 1000);
  expect(await read([event])).toEqual([]);
});

test("A time change across UTC midnight still belongs to one team day, without fabricating a venue", async () => {
  const { read, record } = fixture();
  const initial = {
    title: "Meeting", audience: "TEAM", start: date + "T23:30:00.000Z", end: "2027-01-22T01:30:00.000Z",
  };
  const shifted = { ...initial, start: "2027-01-22T00:00:00.000Z" };
  await record([initial], now - 3000);
  await record([shifted], now - 2000);
  expect(await read([shifted])).toEqual([{
    kind: "schedule-change", title: "Meeting", date, start: "19:00", previous: "18:30", time: "08:59",
    revision: expect.stringMatching(/^[a-f0-9]{64}$/),
  }]);
  const differentAudience = { ...initial, audience: "STAFF" };
  await record([differentAudience], now - 1000);
  expect(await read([differentAudience])).toEqual([]);
});

test("The paired publisher calls the Home consumer only after a confirmed save and isolates errors", async () => {
  const { teamId, organizationId } = source;
  const identity = {
    ok: true, actor: { ...actor, bootstrapRole: actor.role, profile: {
      userId: actor.id, primaryTeamId: teamId, primaryOrganizationId: organizationId, status: "active",
    } },
    scope: { teams: [team], organizations: [{ id: organizationId, status: "active" }], memberships: [
      { scope: "team", teamId, organizationId, relationship: "staff", status: "active", role: actor.role },
    ] },
  };
  const published = [];
  const body = snapshot([event]);
  for (const confirmed of [false, true]) {
    const handler = createAgendaPublisher({
      identify: async () => source, config: () => [source], readScope: async () => identity, now: () => now,
      save: async () => confirmed ? { captured_ms: body.capturedMs } : null,
      onSaved: async (paired, item) => { published.push([paired, item]); throw Error("Downstream timeout"); },
    });
    const req = Object.assign(Readable.from([JSON.stringify(body)]), {
      headers: {}, method: "POST", url: "/api/schedule-agenda-publish",
    });
    const res = { setHeader() {}, end() {} };
    await handler(req, res);
    expect(res.statusCode).toBe(confirmed ? 200 : 409);
    expect(published).toEqual(confirmed ? [[source, body]] : []);
  }
});
