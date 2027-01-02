import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import phone from "../apps/player/server/phone-sleep.cjs";
import wellness from "../apps/player/server/wellness.cjs";
import painAreaTaxonomy from "../api/_lib/wellness-pain-areas.cjs";
import bodyReportTaxonomy from "../api/_lib/wellness-body-report.cjs";
import platformSecurity from "../api/_lib/platform-security.js";

const actor = { id: "a6fab77f-66aa-4dd0-84d7-b6de00107bcc", role: "guest", status: "active", playerOnly: true };
const playerId = "current-player";
const date = "2026-11-30";
const inputs = { sleepQuality: 4, fatigue: 3, soreness: 2, stress: 5 };
const submittedAt = "2026-12-01T02:45:00Z";
const editWindow = { serverNow: "2026-12-01T02:45:00.000Z", editUntil: "2026-12-01T03:15:00.000Z" };
const edit = { action: "editRatings", date, expectedRevision: submittedAt, ...inputs };
const binding = { actor, playerId };
const noPain = { version: 1, mapVersion: "athlete-v1", mode: "none", sensations: [] };
const sensation = {
  id: "44e5e1b9-6aa5-4774-8e3c-c468fa304e96", region: "left-achilles", view: "back",
  type: "dull-ache", intensity: 4, onset: "after-training", development: "same",
  triggers: ["deceleration", "walking"], impact: "noticeable", status: "new", note: "Self report",
};
const reported = { ...noPain, mode: "reported", sensations: [sensation] };

test.beforeEach(() => platformSecurity.rateLimitBuckets.clear());

async function request(method, options = {}) {
  const calls = [];
  const req = Object.assign(Readable.from(options.body === undefined ? [] : [JSON.stringify(options.body)]), {
    method, url: "/api/player-app?operation=wellness", headers: { authorization: "Bearer fixture" },
  });
  const responseHeaders = {};
  const res = {
    setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  const handler = (options.phone ? phone.createPhoneHandler : wellness.createWellnessHandler)({
    config: () => options.config !== false,
    now: () => new Date(options.now ?? submittedAt),
    bind: async (auth) => {
      expect(auth).toBe("Bearer fixture");
      return options.binding ?? binding;
    },
    readRoster: async () => options.roster ?? [{ id: playerId }],
    bodyReportEnabled: () => options.enabled === true,
    readBodyReportContext: () => {
      if (options.contextError) throw new Error("Context unavailable.");
      return options.context;
    },
    rpc: async (name, fields) => {
      calls.push({ name, fields });
      return options.rpc ? options.rpc() : { date, entry: null };
    },
  });
  await handler(req, res);
  expect(responseHeaders["cache-control"]).toBe("private, no-store");
  return { status: res.statusCode, body: res.body, calls };
}

test("Wellness reads and saves only the bound active player and projects no private fields", async () => {
  const read = await request("GET");
  expect(read.body).toEqual({ ok: true, date, entry: null });
  expect(read.calls).toEqual([{
    name: "access_player_daily_wellness_with_sleep", fields: { p_user_id: actor.id, p_player_id: playerId },
  }]);

  const saved = await request("POST", {
    body: { date, ...inputs }, rpc: () => ({ date, entry: { ...inputs, submittedAt, answeredBy: actor.id }, teamId: "private" }),
  });
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({ ok: true, date, entry: { ...inputs, submittedAt, ...editWindow } });
  expect(saved.calls).toEqual([{
    name: "access_player_daily_wellness_with_sleep", fields: {
      p_user_id: actor.id, p_player_id: playerId, p_expected_day: date,
      p_sleep_quality: 4, p_fatigue: 3, p_soreness: 2, p_stress: 5,
    },
  }]);
});

test("rating edits return a full receipt, keeping the initial deadline and exact revision for subsequent changes", async () => {
  const original = "2026-12-01T02:45:00.04415+00:00";
  const revised = "2026-12-01T02:50:00.123456+00:00";
  const now = "2026-12-01T02:50:01.000Z";
  const history = [{ date: "2026-11-29", bodyReport: noPain }];
  const entry = { ...inputs, fatigue: 4, submittedAt: original, editedAt: revised, wellnessScore: 3.75,
    sleepMinutes: 450, sleepSource: "oura_csv", bodyReport: reported };
  const rpc = () => ({ date, entry: { ...entry, changedBy: "private", previousRatings: inputs }, history });
  const saved = await request("POST", { enabled: true, now, rpc, body: { ...edit, fatigue: 4, expectedRevision: original } });
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({ ok: true, date, bodyReportEnabled: true, history,
    entry: { ...entry, serverNow: now, editUntil: "2026-12-01T03:15:00.044Z" } });
  expect(saved.calls).toEqual([{ name: "edit_player_daily_wellness_ratings", fields: {
    p_user_id: actor.id, p_player_id: playerId, p_expected_day: date, p_expected_revision: original,
    p_sleep_quality: 4, p_fatigue: 4, p_soreness: 2, p_stress: 5, p_body_enabled: true,
  } }]);
  const read = await request("GET", { enabled: true, now, rpc });
  expect(read.body).toEqual(saved.body);
  const again = await request("POST", {
    body: { ...edit, expectedRevision: read.body.entry.editedAt }, now: "2026-12-01T03:00:00.000Z",
    rpc: () => ({ date, entry: { ...inputs, submittedAt: original, editedAt: "2026-12-01T03:00:00Z", wellnessScore: 3.5 } }),
  });
  expect(again.calls[0].fields).toMatchObject({ p_expected_revision: revised, p_body_enabled: false });
  expect(again.body.entry.editUntil).toBe(saved.body.entry.editUntil);
});

test("only the original 30 minutes on the same team day can advertise rating edits", async () => {
  const rpc = () => ({ date, entry: { ...inputs, submittedAt, wellnessScore: 3.5 } });
  const lastMoment = "2026-12-01T03:14:59.999Z";
  expect((await request("GET", { now: lastMoment, rpc })).body.entry)
    .toEqual({ ...rpc().entry, ...editWindow, serverNow: lastMoment });
  for (const now of ["2026-12-01T02:44:59.999Z", editWindow.editUntil, "2026-12-01T04:00:00.000Z"]) {
    expect((await request("GET", { now, rpc })).body.entry).toEqual(rpc().entry);
  }
  for (const [day, start, midnight] of [
    [date, "2026-12-01T04:45:30.000Z", "2026-12-01T05:00:00.000Z"],
    ["2026-06-30", "2026-07-01T03:50:35.000Z", "2026-07-01T04:00:00.000Z"],
  ]) {
    const late = () => ({ date: day, entry: { ...inputs, submittedAt: start } });
    expect((await request("GET", { now: start, rpc: late })).body.entry.editUntil).toBe(midnight);
    expect((await request("GET", { now: midnight, rpc: late })).body.entry).toEqual(late().entry);
  }
});

test("rating edits require an explicit action, valid day and a precise revision", async () => {
  for (const extra of [{ action: "update" }, { action: undefined }, { date: "2026-02-30" },
    { expectedRevision: undefined }, { expectedRevision: null }, { expectedRevision: date },
    { expectedRevision: "2026-02-30T20:10:00Z" }, { expectedRevision: "2026-12-01T24:00:00Z" },
    { expectedRevision: "2026-12-01T02:45:00.1234567Z" }, { expectedRevision: "2026-12-01T02:45:00" },
    { expectedRevision: [submittedAt] }]) {
    expect(await request("POST", { body: { ...edit, ...extra } })).toMatchObject({ status: 400, calls: [] });
  }
});

test("rating edits reject other fields, malformed answers and unbound players before storage", async () => {
  for (const extra of [{ sleepQuality: 0 }, { fatigue: 6 }, { stress: undefined },
    { soreness: "1" }, { fatigue: 3.5 }, { sleepMinutes: 450 }, { sleepSource: "oura_csv" },
    { painAreas: ["left-knee"] }, { bodyReport: reported }, { playerId: "other" }, { teamId: "other" },
    { editedAt: submittedAt }, { submittedAt }, { wellnessScore: 3.5 }, { ...editWindow }]) {
    expect(await request("POST", { body: { ...edit, ...extra }, enabled: true })).toMatchObject({ status: 400, calls: [] });
  }
  for (const options of [{ binding: { ...binding, demo: true } }, { binding: { status: 403 } }, { roster: [] }]) {
    expect(await request("POST", { body: edit, ...options })).toMatchObject({ status: 403, calls: [] });
  }
});

test("rating edits report conflicts and reject unconfirmed ratings or scores", async () => {
  const send = result => request("POST", { body: edit, rpc: () => result });
  for (const [state, reason] of [["edit-expired", /30-minute/], ["edit-conflict", /Refresh/],
    ["day-changed", /new day/], ["checkin-required", /before editing/]]) {
    expect(await send({ state })).toMatchObject({ status: 409, body: { ok: false, reason: expect.stringMatching(reason) } });
  }
  expect((await send({ state: "unavailable" })).status).toBe(403);
  expect((await send({ state: "invalid" })).status).toBe(400);
  const entry = { ...inputs, submittedAt, wellnessScore: 3.5 };
  expect((await send({ date, entry })).status).toBe(200);
  for (const result of [{ date, entry: null }, { date: "2026-11-29", entry },
    { date, entry: { ...entry, stress: 4, fatigue: 4 } }, { date, entry: { ...entry, wellnessScore: 4 } },
    { date, entry: { ...inputs, submittedAt } }]) {
    expect(await send(result)).toMatchObject({ status: 503, body: { ok: false } });
  }
});

test("body reports require explicit eligibility, preserve legacy calls, and return only the normalized receipt", async () => {
  const body = { date, ...inputs, bodyReport: reported };
  expect(await request("POST", { body })).toMatchObject({ status: 403, calls: [] });
  expect(await request("GET", { enabled: true, binding: { ...binding, demo: true } }))
    .toMatchObject({ body: { practice: true }, calls: [] });
  const history = [{ date: "2026-11-29", bodyReport: noPain }];
  const result = { date, entry: { ...inputs, submittedAt, bodyReport: reported, privateNotes: "omit" }, history };
  expect(await request("GET", { enabled: true, rpc: () => result,
    context: { knee: ["walking"], "left-achilles": ["specific-movement"], imaginary: ["walking"], chest: ["fake"] },
  })).toMatchObject({ status: 200, body: { ok: true, date, history, bodyReportEnabled: true,
    bodyReportContext: { knee: ["walking"], "left-achilles": ["specific-movement"] } } });

  const saved = await request("POST", { enabled: true, rpc: () => result, body: {
    ...body, bodyReport: { ...reported, sensations: [{ ...sensation, triggers: ["walking", "deceleration"], note: " Self \n report " }] },
  } });
  expect(saved.body).toEqual({ ok: true, date, entry: { ...inputs, submittedAt, ...editWindow, bodyReport: reported }, history,
    bodyReportEnabled: true });
  expect(saved.calls).toEqual([{ name: "access_player_daily_wellness_with_sleep", fields: {
    p_body_enabled: true,
    p_user_id: actor.id, p_player_id: playerId, p_expected_day: date,
    p_sleep_quality: 4, p_fatigue: 3, p_soreness: 2, p_stress: 5, p_body_report: reported,
  } }]);
  const explicitNone = await request("POST", { enabled: true,
    contextError: true, body: { date, bodyReport: noPain }, rpc: () => ({ date, entry: { ...inputs, submittedAt, bodyReport: noPain } }) });
  expect(explicitNone.status).toBe(200);
  expect(explicitNone.calls[0].fields).toEqual({
    p_body_enabled: true, p_user_id: actor.id, p_player_id: playerId, p_expected_day: date, p_body_report: noPain,
  });
});

test("Wellness keeps the player's model with each report and checks the exact receipt", async () => {
  const history = [{ date: "2026-11-29", bodyReport: { ...reported, modelVariant: "neutral" } }];
  for (const modelVariant of ["female", "neutral"]) {
    const bodyReport = { ...reported, modelVariant };
    const body = { date, ...inputs, bodyReport };
    const rpc = () => ({ date, entry: { ...inputs, submittedAt, bodyReport }, history });
    const saved = await request("POST", { enabled: true, body, rpc });
    expect(saved.status).toBe(200);
    expect(saved.calls[0].fields.p_body_report).toEqual(bodyReport);
    expect(saved.body.entry.bodyReport).toEqual(bodyReport);
    expect(saved.body.history).toEqual(history);
    expect((await request("POST", { enabled: true, body, rpc: () =>
      ({ date, entry: { ...inputs, submittedAt, bodyReport: reported } }) })).status).toBe(503);
  }
});

test("Wellness rejects unknown model variants before storage", async () => {
  for (const modelVariant of ["other", null, ["female"], false]) {
    const bodyReport = { ...reported, modelVariant };
    expect(await request("POST", { enabled: true, body: { date, ...inputs, bodyReport } }))
      .toMatchObject({ status: 400, calls: [] });
  }
});

test("body reports reject out-of-contract details, mixed formats, and revised receipts", async () => {
  const withItem = (item) => ({ ...reported, sensations: [{ ...sensation, ...item }] });
  const invalid = [null, { ...noPain, sensations: [sensation] }, { ...reported, version: 2 },
    { ...reported, mapVersion: "unknown" }, { ...reported, sensations: [] },
    { ...reported, sensations: [sensation, sensation] },
    ...[
      { type: "diagnosis" }, { region: "unknown" }, { id: "not-a-uuid" }, { intensity: 11 }, { intensity: 2.5 },
      { point: { view: "front", x: 0.2, y: 0.5 } }, { point: { view: "back", x: -1, y: 0.5 } },
      { previousId: sensation.id }, { triggers: ["walking", "walking"] }, { status: "cleared" }, { medicalCaseId: "other" },
    ].map(withItem),
  ];
  for (const bodyReport of invalid) {
    expect(await request("POST", { enabled: true, body: { date, ...inputs, bodyReport } }))
      .toMatchObject({ status: 400, calls: [] });
  }
  expect(await request("POST", { enabled: true, body: { date, ...inputs, bodyReport: reported, painAreas: ["left-knee"] } }))
    .toMatchObject({ status: 400, calls: [] });
  expect(await request("POST", { enabled: true, body: { date, bodyReport: "x".repeat(24 * 1024) } }))
    .toMatchObject({ status: 413, calls: [] });
  expect(await request("POST", { enabled: true, body: { date, ...inputs, bodyReport: reported },
    rpc: () => ({ date, entry: { ...inputs, submittedAt, bodyReport: noPain } }) })).toMatchObject({ status: 503 });
  expect(bodyReportTaxonomy.regions.size).toBe(62);
});

test("all 16 reports can carry 200 Unicode characters within the enabled request limit", async () => {
  const accepted = { ...reported, sensations: Array.from({ length: 16 }, (_, index) => ({
    ...sensation, id: `44e5e1b9-6aa5-4774-8e3c-${String(index).padStart(12, "0")}`, note: "🏃".repeat(200),
  })) };
  const body = { date, ...inputs, bodyReport: accepted };
  expect(Buffer.byteLength(JSON.stringify(body), "utf8")).toBeGreaterThan(8192);
  expect(await request("POST", { enabled: true, body,
    rpc: () => ({ date, entry: { ...inputs, submittedAt, bodyReport: accepted } }) }))
    .toMatchObject({ status: 200, body: { entry: { bodyReport: accepted } } });
});

test("Wellness accepts named regions in a new check-in or as a separate same-day supplement", async () => {
  const painAreas = ["right-calf", "left-knee"];
  const normalized = ["left-knee", "right-calf"];
  const entry = { ...inputs, submittedAt, painAreas };
  const supplemented = await request("POST", { body: { date, painAreas }, rpc: () => ({ date, entry }) });
  expect(supplemented).toEqual({
    status: 200,
    body: { ok: true, date, entry: { ...entry, ...editWindow, painAreas: normalized } },
    calls: [{
      name: "access_player_daily_wellness_with_sleep",
      fields: { p_user_id: actor.id, p_player_id: playerId, p_expected_day: date, p_pain_areas: normalized },
    }],
  });

  const allAreas = Object.keys(painAreaTaxonomy.wellnessPainAreaLabels);
  const payload = { date, ...inputs, painAreas: allAreas };
  expect(allAreas).toHaveLength(42);
  expect(Buffer.byteLength(JSON.stringify(payload))).toBeLessThan(1024);
  const saved = await request("POST", {
    body: payload,
    rpc: () => ({ date, entry: { ...entry, painAreas: allAreas, internalNotes: "private" } }),
  });
  const allNormalized = [...allAreas].sort();
  expect(saved).toMatchObject({ status: 200, body: { entry: { ...entry, painAreas: allNormalized } } });
  expect(saved.body.entry).not.toHaveProperty("internalNotes");
  expect(saved.calls[0].fields).toMatchObject({ p_sleep_quality: 4, p_pain_areas: allNormalized });
  expect(await request("GET", { rpc: () => ({ date, entry }) }))
    .toMatchObject({ status: 200, body: supplemented.body });
});

test("rejects malformed pain areas, partial ratings and unconfirmed pain area receipts", async () => {
  for (const overrides of [{ painAreas: [] }, { painAreas: ["left-knee", "left-knee"] },
    { painAreas: ["unknown"] }, { painAreas: ["constructor"] }, { painAreas: ["LEFT-KNEE"] },
    { painAreas: [null] }, { painAreas: null }, { painAreas: "left-knee" },
    { painAreas: ["left-knee"], stress: 3 }]) {
    expect(await request("POST", { body: { date, ...overrides } })).toMatchObject({ status: 400, calls: [] });
  }
  for (const rpcResult of [{ state: "checkin-required" }, { state: "pain-areas-answered" }]) {
    expect(await request("POST", { body: { date, painAreas: ["left-knee"] }, rpc: () => rpcResult }))
      .toMatchObject({ status: 409 });
  }
  for (const painAreas of [undefined, ["unknown"], ["right-calf"]]) {
    expect(await request("POST", {
      body: { date, ...inputs, painAreas: ["left-knee"] },
      rpc: () => ({ date, entry: { ...inputs, submittedAt, painAreas } }),
    })).toMatchObject({ status: 503 });
  }
});

test("only complete 1–5 answers with a valid displayed date reach the database", async () => {
  for (const overrides of [{ fatigue: "3" }, { fatigue: 0 }, { stress: 6 }, { soreness: 2.5 },
    { stress: undefined }, { date: "2026-02-30" }, { playerId: "another-player" }, { organizationId: "another-org" }]) {
    const response = await request("POST", { body: { date, ...inputs, ...overrides } });
    expect(response.status).toBe(400);
    expect(response.calls).toEqual([]);
  }
});

test("Wellness fails closed for missing binding, missing Squad profile and isolated practice accounts", async () => {
  for (const [options, status] of [[{ config: false }, 503], [{ binding: { status: 401 } }, 401],
    [{ binding: { status: 403 } }, 403], [{ roster: [{ id: "other" }] }, 403]]) {
    const response = await request("POST", { body: { date, ...inputs }, ...options });
    expect(response.status).toBe(status);
    expect(response.calls).toEqual([]);
  }
  const demo = { ...binding, demo: true };
  expect(await request("GET", { binding: demo })).toMatchObject({
    status: 200, body: { practice: true, date, entry: null }, calls: [],
  });
  expect(await request("POST", { binding: demo, body: { date, ...inputs } })).toMatchObject({ status: 403, calls: [] });
});

test("midnight, duplicate differences, revoked binding and unconfirmed storage are reported reliably", async () => {
  for (const [result, status] of [[{ state: "day-changed" }, 409], [{ state: "answered" }, 409],
    [{ state: "unavailable" }, 403], [{ date, entry: null }, 503], [null, 503]]) {
    const response = await request("POST", { body: { date, ...inputs }, rpc: () => result });
    expect(response.status).toBe(status);
    expect(response.body.ok).toBe(false);
  }
});

test("optional sleep is bound to the four ratings and returns only the player's summary", async () => {
  for (const sleepMinutes of [0, 435, 1440]) {
    const summary = { sleepMinutes, wellnessScore: 3.5, seasonAverage: 3.63, seasonCount: 12 };
    const entry = { ...inputs, submittedAt, ...summary };
    const result = await request("POST", {
      body: { date, ...inputs, sleepMinutes }, enabled: true,
      rpc: () => ({ date, entry: { ...entry, rawHistory: ["omit"], teamAverage: 2 } }),
    });
    expect(result.status).toBe(200);
    expect(result.calls[0].fields).toMatchObject({ p_body_enabled: true, p_sleep_minutes: sleepMinutes });
    expect(result.body.entry).toEqual({ ...entry, ...editWindow });
  }
  for (const sleepMinutes of [-1, 1441, "450", 1.5, null, false]) {
    expect(await request("POST", { body: { date, ...inputs, sleepMinutes } })).toMatchObject({ status: 400, calls: [] });
  }
  for (const body of [{ date, bodyReport: noPain, sleepMinutes: 480 },
    { date, ...inputs, wellnessScore: 5 }, { date, ...inputs, seasonAverage: 4 }]) {
    expect(await request("POST", { enabled: true, body })).toMatchObject({ status: 400, calls: [] });
  }
  expect(await request("POST", { body: { date, ...inputs, sleepMinutes: 455 },
    rpc: () => ({ date, entry: { ...inputs, submittedAt, sleepMinutes: 450 } }) })).toMatchObject({ status: 503 });
});

test("phone sleep only accepts active accounts and exact versioned commands", async () => {
  const version = "a".repeat(32);
  const source = "oura_health_connect";
  const sync = { action: "sync", version, date, source, minutes: 465 };
  const send = (body, options) => request("POST", { phone: true, body,
    rpc: () => ({ version, date, ...(body.action === "revoke" ? {} : { source, minutes: 465 }), stages: "private" }), ...options });
  const success = await send(sync);
  expect(success.body).toEqual({ ok: true, date, version, source, minutes: 465 });
  expect(success.calls[0]).toEqual({ name: "player_phone_sleep", fields: {
    p_user_id: actor.id, p_player_id: playerId, p_day: date, p_version: version, p_source: source, p_action: "sync", p_minutes: 465,
  } });
  for (const extra of [{ minutes: 0 }, { minutes: 1.2 }, { playerId: "another" }, { stages: [] },
    { source: "oura_csv" }, { version: null }, { date: "not-a-date" }]) {
    expect(await send({ ...sync, ...extra })).toMatchObject({ status: 400, calls: [] });
  }
  expect((await send(sync, { roster: [] })).status).toBe(403);
  expect((await send(sync, { binding: { ...binding, demo: true } })).status).toBe(403);
  expect((await send({ action: "grant", version, source, terms: 1 })).status).toBe(200);
  expect((await send({ action: "revoke", version }, { roster: [] })).status).toBe(200);
  expect((await send(sync, { rpc: () => ({ state: "changed" }) })).status).toBe(409);
});

test("Connected Devices only accepts explicitly player-reported sleep on a full Wellness submission", async () => {
  for (const sleepSource of ["oura_manual", "oura_csv"]) {
    const body = { date, ...inputs, sleepMinutes: 462, sleepSource };
    const entry = { ...inputs, sleepMinutes: 462, sleepSource, submittedAt };
    const sent = await request("POST", { body, rpc: () => ({ date, entry: { ...entry, rawFile: "never" } }) });
    expect(sent.status).toBe(200);
    expect(sent.body.entry).toEqual({ ...entry, ...editWindow });
    expect(sent.calls).toEqual([{ name: "submit_player_device_wellness", fields: expect.objectContaining({
      p_user_id: actor.id, p_player_id: playerId, p_sleep_minutes: 462, p_sleep_source: sleepSource,
    }) }]);
    expect((await request("POST", { body, rpc: () => ({ date, entry: { ...entry, sleepSource: "unknown" } }) })).status).toBe(503);
  }
  for (const extra of [{ sleepSource: "oura_manual" }, { sleepMinutes: 462, sleepSource: "oura_sync" },
    { sleepMinutes: 462, sleepSource: null }, { sleepMinutes: 462, sleepSource: ["oura_csv"] },
    { sleepMinutes: 462, sleepSource: "oura_csv", file: "data" }, { sleepMinutes: 462, playerId: "other" }]) {
    expect(await request("POST", { body: { date, ...inputs, ...extra } })).toMatchObject({ status: 400, calls: [] });
  }
});
