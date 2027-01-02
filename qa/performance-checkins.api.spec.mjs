import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import playerEndpoint from "../api/performance-rpe.js";
import staffContracts from "../api/_lib/performance-checkins.js";

const user = "5fde923a-69d6-4806-ba5c-c6a47cef514f";
const week = "2026-11-23";
const now = () => new Date("2026-11-25T23:00:00Z");
const session = { id: "pm-training", date: "2026-11-24", title: "Afternoon training", time: "15:00" };
const future = { id: "future", date: "2026-11-25", title: "Evening training", time: "20:00" };
const players = [{ id: "athlete-a", name: "Example A" }, { id: "athlete-b", name: "Example B" }];
const sources = { players, subjectKeys: new Set(players.map(({ id }) => `player:${id}`)),
  activities: [session, future], activityIds: new Set([session.id, future.id]) };
const validWellness = { date: session.date, score: 82, sleepDuration: "7-8", privateNotes: "exclude" };
const scope = { actor: { id: user, role: "performance" }, canEdit: true, organizationId: "org", teamId: "team" };

async function send(handler, method, body, token = "valid", view = "") {
  const req = Readable.from(body ? [JSON.stringify(body)] : []);
  req.method = method;
  req.url = `/api/performance-rpe?week=${week}&player=athlete-b&view=${view}`;
  req.headers = token ? { authorization: `Bearer ${token}` } : {};
  const headers = {};
  const res = {
    setHeader(key, value) { headers[key.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers };
}

function playerFixture({
  status = "saved", roster = sources, linked = true, modules, historicalRating = null, standalone = false, profileImageUrl,
} = {}) {
  const calls = [];
  const handler = playerEndpoint.createRpeResponseHandler({
    standalone,
    readActor: async (auth) => auth ? {
      id: user, role: auth === "Bearer staff" ? "performance" : "guest", status: "active",
      playerOnly: standalone, profileImageUrl,
    } : null,
    readSources: async () => roster,
    now,
    rpc: async (name, fields) => {
      calls.push({ name, fields });
      if (name === "submit_performance_rpe") return status;
      if (name === "read_courage_player_profile_modules") return modules;
      return linked ? { playerId: players[0].id,
        rpe: [{ activityId: session.id, date: session.date, rating: historicalRating },
          { activityId: future.id, date: future.date }, { activityId: "removed", date: session.date }],
        wellness: [validWellness, { date: "2026-11-19", score: 70 }],
      } : null;
    },
  });
  return { handler, calls };
}

test("the player portal requires a linked sign-in and projects only its week and valid assigned activities", async () => {
  const { handler, calls } = playerFixture();
  expect((await send(handler, "GET", undefined, "")).status).toBe(401);
  expect((await send(handler, "GET", undefined, "staff")).status).toBe(403);
  expect(calls).toEqual([]);
  const player = await send(handler, "GET");
  expect(player.status).toBe(200);
  expect(player.headers["cache-control"]).toBe("private, no-store");
  expect(player.body).toEqual({ ok: true, week, rpe: [{
    activityId: session.id, date: session.date, title: session.title, rating: null,
  }], wellness: [{ date: session.date, score: 82, sleepDuration: "7-8" }] });
  expect(calls).toEqual([{ name: "read_performance_player_portal", fields: { p_user_id: user, p_week: week } }]);
  expect((await send(playerFixture({ linked: false }).handler, "GET")).status).toBe(403);
  expect((await send(playerFixture({ roster: { ...sources, subjectKeys: new Set() } }).handler, "GET")).status).toBe(403);
});

test("RPE accepts 1 to 10 and uses only the server's player and activity binding", async () => {
  const { handler, calls } = playerFixture();
  const submit = { week, activityId: session.id, rating: 1, userId: "other-user", playerId: "athlete-b", date: "forged" };
  for (const rating of [0, 1.5, 11]) {
    expect((await send(handler, "POST", { ...submit, rating })).status).toBe(400);
  }
  expect((await send(handler, "POST", { ...submit, activityId: future.id })).status).toBe(404);
  expect(calls.every(({ name }) => name === "read_performance_player_portal")).toBe(true);
  expect((await send(handler, "POST", submit)).body).toEqual({ ok: true, rating: 1 });
  expect(calls.at(-1)).toEqual({ name: "submit_performance_rpe", fields: {
    p_user_id: user, p_activity_id: session.id, p_activity_date: session.date, p_rating: 1,
  } });
  expect((await send(handler, "POST", { ...submit, rating: 10 })).status).toBe(200);
  expect((await send(playerFixture({ status: "answered" }).handler, "POST", submit)).status).toBe(409);
});

const scheduledTraining = { id: "morning-training", date: "2026-11-25", title: "Morning training", time: "09:00", type: "training" };
const scheduledMatch = { id: "afternoon-match", date: scheduledTraining.date, title: "Courage match", time: "14:00", type: "match" };
const scheduledRecovery = { id: "recovery", date: scheduledTraining.date, title: "Recovery", time: "09:00", type: "recovery" };
const scheduledLate = { ...scheduledMatch, id: "still-playing", time: "17:00" };

function scheduledFixture({ squad = true, stored = [], status = "saved", calls = [] } = {}) {
  const activities = [scheduledTraining, scheduledMatch, scheduledRecovery, scheduledLate];
  const handler = playerEndpoint.createRpeResponseHandler({
    standalone: true,
    now,
    readActor: async () => ({ id: user, role: "guest", status: "active", playerOnly: true }),
    readSources: async () => ({ ...sources, activities, squadPlayerIds: new Set(squad ? [players[0].id] : []) }),
    rpc: async (name, fields) => {
      calls.push({ name, fields });
      if (name === "read_performance_player_portal") return { playerId: players[0].id, wellness: [], rpe: [
        { activityId: scheduledRecovery.id, date: scheduledRecovery.date, rating: null },
      ] };
      if (name === "read_courage_player_profile_modules") return { playerId: players[0].id, development: null, gps: [] };
      if (name === "read_performance_scheduled_rpe") {
        if (stored instanceof Error) throw stored;
        return stored;
      }
      return status;
    },
  });
  return { handler, calls };
}

test("the app derives completed training and matches independently without writing assignments on read", async () => {
  const { handler, calls } = scheduledFixture();
  const response = await send(handler, "GET");
  expect(response.status).toBe(200);
  expect(response.body.rpe).toEqual([
    { activityId: scheduledRecovery.id, date: scheduledRecovery.date, title: scheduledRecovery.title, type: "recovery", rating: null },
    { activityId: scheduledTraining.id, date: scheduledTraining.date, title: scheduledTraining.title, type: "training", rating: null },
    { activityId: scheduledMatch.id, date: scheduledMatch.date, title: scheduledMatch.title, type: "match", rating: null },
  ]);
  expect(calls).toContainEqual({ name: "read_performance_scheduled_rpe", fields: {
    p_user_id: user, p_player_id: players[0].id, p_week: week,
    p_activity_ids: [scheduledTraining.id, scheduledMatch.id],
  } });
  expect(calls.every(({ name }) => name.startsWith("read_"))).toBe(true);
  const restricted = scheduledFixture({ squad: false });
  expect((await send(restricted.handler, "GET")).body.rpe.map(({ activityId }) => activityId)).toEqual([scheduledRecovery.id]);
  expect(restricted.calls.some(({ name }) => name === "read_performance_scheduled_rpe")).toBe(false);
});

test("a completed schedule pass saves once under the active binding and rejects stale or early answers", async () => {
  const { handler, calls } = scheduledFixture();
  const body = { week, activityId: scheduledTraining.id, activityDate: scheduledTraining.date, rating: 7,
    playerId: players[1].id, activityType: "recovery", activityTitle: "Forged" };
  expect((await send(handler, "POST", { ...body, activityDate: "2026-11-24" })).status).toBe(409);
  expect((await send(handler, "POST", { ...body, activityDate: undefined })).status).toBe(409);
  expect((await send(handler, "POST", { ...body, activityId: scheduledLate.id })).status).toBe(404);
  expect(calls.every(({ name }) => name.startsWith("read_"))).toBe(true);
  expect((await send(handler, "POST", body)).body).toEqual({ ok: true, rating: 7 });
  expect(calls.at(-1)).toEqual({ name: "submit_performance_scheduled_rpe", fields: {
    p_user_id: user, p_player_id: players[0].id, p_activity_id: scheduledTraining.id,
    p_activity_date: scheduledTraining.date, p_rating: 7, p_activity_type: "training", p_activity_title: scheduledTraining.title,
  } });
  expect((await send(scheduledFixture({ squad: false }).handler, "POST", body)).status).toBe(404);
  expect((await send(scheduledFixture({ status: "answered" }).handler, "POST", body)).status).toBe(409);
  expect((await send(handler, "POST", { ...body, activityId: scheduledRecovery.id })).status).toBe(200);
  expect(calls.at(-1).name).toBe("submit_performance_rpe");
});

test("an answered session stays in its original history after a schedule change, and missing automatic data is recoverable", async () => {
  const history = { activityId: "removed", date: "2026-11-24", rating: 8, type: "training", title: "Originally saved session" };
  const answerInOtherWeek = { activityId: scheduledMatch.id, date: "2026-11-21", rating: 9, type: "match", title: "Previously rated match" };
  const rpe = (await send(scheduledFixture({ stored: [history, answerInOtherWeek] }).handler, "GET")).body.rpe;
  expect(rpe).toContainEqual(history);
  expect(rpe.some(({ activityId }) => activityId === scheduledMatch.id)).toBe(false);
  const temporary = await send(scheduledFixture({ stored: new Error("RPC unavailable") }).handler, "GET");
  expect(temporary.status).toBe(200);
  expect(temporary.body).toMatchObject({ rpeUnavailable: true, profile: { id: user }, rpe: [{ activityId: scheduledRecovery.id }] });
  expect((await send(scheduledFixture({ stored: null }).handler, "GET")).status).toBe(403);
});

test("the player profile projects only published development and unambiguous GPS from the current binding", async () => {
  const modules = {
    playerId: players[0].id,
    development: { focus: "Scan before receiving", nextStep: "Check both shoulders", staffNotes: "private" },
    gps: [
      { playerId: players[1].id, activityId: session.id, metrics: { distance: 9000 } },
      { playerId: players[0].id, activityId: session.id, metrics: { distance: 0, hsr: 20, maxSpeed: 23, sprint: 300 } },
      { playerId: players[0].id, activityId: future.id, metrics: { distance: 700 } },
      { playerId: players[0].id, activityId: future.id, metrics: { distance: 701 } },
      { playerId: players[0].id, activityId: "unknown", metrics: { distance: 99 } },
    ],
  };
  const { handler, calls } = playerFixture({ modules, historicalRating: 0 });
  const response = await send(handler, "GET", undefined, "valid", "profile");
  expect(response.status).toBe(200);
  expect(response.body.profile).toMatchObject({ id: user, name: "Example A", team: "North Carolina Courage" });
  expect(response.body.development).toEqual({
    focus: "Scan before receiving", nextStep: "Check both shoulders", feedback: "", publishedAt: "",
  });
  expect(response.body.gps).toEqual([{ activityId: session.id, title: session.title, date: session.date,
    distance: 0, hsr: 20, maxSpeed: 23 }]);
  expect(response.body.rpe[0].rating).toBe(0);
  expect(calls.at(-1)).toEqual({ name: "read_courage_player_profile_modules", fields: { p_user_id: user, p_week: week } });
  expect((await send(playerFixture({ modules: null }).handler, "GET", undefined, "valid", "profile")).status).toBe(403);
  expect((await send(playerFixture({ modules: { ...modules, playerId: players[1].id } }).handler,
    "GET", undefined, "valid", "profile")).status).toBe(503);
});

test("the standalone player profile uses the bound Squad photo as a fallback to the player's upload", async () => {
  const photoUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jCioAAAAASUVORK5CYII=";
  const accountPhoto = "https://storage.example.test/avatars/player.webp";
  const otherPlayerPhoto = "https://images.example.test/other-player.jpg";
  const modules = { playerId: players[0].id, gps: [] };
  const roster = { ...sources, players: [{ ...players[0], photoUrl }, { ...players[1], photoUrl: otherPlayerPhoto }] };
  const read = async (profileImageUrl) => {
    const { handler } = playerFixture({ standalone: true, roster, modules, profileImageUrl });
    const response = await send(handler, "GET");
    expect(response.status).toBe(200);
    return response.body.profile;
  };

  await expect(read()).resolves.toMatchObject({ id: user, name: "Example A", team: "North Carolina Courage", imageUrl: photoUrl });
  await expect(read(accountPhoto)).resolves.toMatchObject({ imageUrl: accountPhoto });
  await expect(read("http://images.example.test/insecure.jpg")).resolves.toMatchObject({ imageUrl: photoUrl });
});

test("the standalone player profile rejects unsafe or malformed Squad photo values", async () => {
  const modules = { playerId: players[0].id, gps: [] };
  const read = async (photoUrl) => {
    const roster = { ...sources, players: [{ ...players[0], photoUrl }, players[1]] };
    const { handler } = playerFixture({ standalone: true, roster, modules });
    const response = await send(handler, "GET");
    expect(response.status).toBe(200);
    return response.body.profile.imageUrl;
  };
  const legacyPhoto = "https://images.example.test/player.jpg";
  await expect(read(legacyPhoto)).resolves.toBe(legacyPhoto);
  for (const value of [
    undefined,
    "data:text/html;base64,PGh0bWw+",
    "data:image/svg+xml;base64,PHN2Zz4=",
    "data:image/png;base64,PHN2Zz4=",
    "data:image/png;base64,invalid==",
    "data:image/webp;base64,UklGRldFQlA=",
    `data:image/png;base64,iVBORw0KGgp${"A".repeat(900_000)}`,
    "http://images.example.test/player.jpg",
    "https://name:secret@images.example.test/player.jpg",
  ]) {
    await expect(read(value)).resolves.toBe("");
  }
});

test("staff can review Wellness and open RPE for a completed Schedule pass while account links require an admin", async () => {
  const calls = [];
  const playerWellness = { playerId: players[0].id, date: future.date, source: "player", score: null,
    sleepQuality: "5 / 5", stress: "2 / 5", fatigue: "3 / 5", soreness: "1 / 5" };
  const opts = { now, rpc: async (name, fields) => {
    calls.push({ name, fields });
    if (name === "open_performance_rpe") return [players[0].id, "unrequested-player"];
    if (name === "manage_performance_player_account") return "linked";
    if (name === "read_performance_player_checkin_pain_areas") return [];
    return { linkedPlayerIds: players.map(({ id }) => id), rpe: [], wellness: [
      ...players.map(({ id }) => ({ ...validWellness, playerId: id })),
      { ...playerWellness, sleepDuration: "7-8", privateNotes: "exclude" },
      { ...playerWellness, playerId: players[1].id },
      { ...playerWellness, date: "2026-11-19" },
      { ...playerWellness, date: "2026-11-26", soreness: "6 / 5" },
      { ...playerWellness, date: "2026-11-27", score: 80 },
    ] };
  } };
  const base = { scope, week, sources };
  const read = await staffContracts.handleStaffCheckins({ ...base, playerId: players[0].id }, opts);
  expect(read.payload.wellness).toEqual([
    { playerId: players[0].id, date: session.date, score: 82, sleepDuration: "7-8" }, playerWellness,
  ]);
  expect(read.payload.linkedPlayerIds).toEqual([players[0].id]);
  expect(read.payload.canManageAccounts).toBe(false);
  expect(calls[0].fields.p_player_ids).toEqual([players[0].id]);
  const open = { action: "open-rpe", activityId: session.id, playerIds: [players[0].id] };
  const write = (body, staff = scope) => staffContracts.handleStaffCheckins({ ...base, write: true, body, scope: staff }, opts);
  expect((await write({ ...open, activityId: future.id })).status).toBe(400);
  expect((await write({ ...open, playerIds: ["removed-player"] })).status).toBe(400);
  expect((await write(open)).payload.opened).toEqual([players[0].id]);
  expect(calls.at(-1).fields).toMatchObject({ p_activity_id: session.id, p_activity_date: session.date, p_player_ids: [players[0].id] });
  const link = { action: "link-account", playerId: players[0].id, email: " Player@example.test " };
  expect((await write(link)).status).toBe(403);
  expect((await write(link, { ...scope, actor: { id: user, role: "team-admin" } })).payload.linked).toBe(true);
  expect(calls.at(-1).fields.p_email).toBe("player@example.test");
});

test("Staff loads pain locations only for the selected player and joins only validated areas to that day's player report", async () => {
  const submitted = { playerId: players[0].id, date: future.date, source: "player", score: null,
    sleepQuality: "5 / 5", stress: "2 / 5", fatigue: "3 / 5", soreness: "1 / 5" };
  const calls = [];
  const options = { now, rpc: async (name, fields) => {
    calls.push({ name, fields });
    if (name === "read_performance_player_checkin_pain_areas") return [
      { date: submitted.date, painAreas: ["left-knee", "right-calf", "right-thigh"], bodyReport: { note: "Private" } },
      { date: session.date, painAreas: ["right-knee"] },
      { date: "2026-11-27", painAreas: ["invented-code"] },
    ];
    return { wellness: [
      { ...submitted, painAreaLabels: ["Do not pass raw values through"] },
      { ...submitted, date: "2026-11-27" },
      { ...validWellness, playerId: players[0].id },
    ], linkedPlayerIds: [], rpe: [] };
  } };
  const request = { scope, week, sources };
  const team = await staffContracts.handleStaffCheckins(request, options);
  expect(team.status).toBe(200);
  expect(team.payload.wellness.every(({ painAreaLabels }) => painAreaLabels === undefined)).toBe(true);
  expect(calls.map(({ name }) => name)).toEqual(["read_performance_player_checkins"]);
  expect((await staffContracts.handleStaffCheckins({ ...request, playerId: "unavailable" }, options)).status).toBe(404);
  expect((await staffContracts.handleStaffCheckins({ ...request, playerId: players[0].id,
    scope: { ...scope, canEdit: false } }, options)).status).toBe(403);
  expect(calls).toHaveLength(1);
  const detail = await staffContracts.handleStaffCheckins({ ...request, playerId: players[0].id }, options);
  expect(detail.status).toBe(200);
  expect(calls.at(-1)).toEqual({ name: "read_performance_player_checkin_pain_areas", fields: {
    p_actor_id: user, p_organization_id: "org", p_team_id: "team", p_week: week, p_player_id: players[0].id,
  } });
  expect(detail.payload.wellness.filter((entry) => entry.painAreaLabels)).toEqual([
    { ...submitted, painAreaLabels: ["Left knee", "Right calf", "Right thigh"] },
  ]);
});

test("the expiring practice account can answer its fixture without accessing live Squad data", async () => {
  const writes = [];
  const handler = playerEndpoint.createRpeResponseHandler({
    readActor: async () => ({ id: user, role: "guest", status: "active" }),
    readSources: async () => { throw new Error("Practice account reached live owner sources."); },
    now,
    rpc: async (name, fields) => {
      if (name === "submit_performance_rpe") {
        writes.push(fields);
        return "saved";
      }
      return { demo: true, playerId: `performance-qa-${user}`, wellness: [validWellness], rpe: [
        { activityId: "performance-qa-session", date: session.date, rating: null },
        { activityId: session.id, date: session.date, rating: 8 },
      ] };
    },
  });
  const result = await send(handler, "GET");
  expect(result.body).toEqual({ ok: true, week, demo: true, wellness: [], rpe: [
    { activityId: "performance-qa-session", date: session.date, title: "RPE practice session", rating: null },
  ] });
  expect((await send(handler, "POST", { week, activityId: session.id, rating: 9 })).status).toBe(404);
  expect((await send(handler, "POST", { week, activityId: "performance-qa-session", rating: 9 })).status).toBe(200);
  expect(writes).toEqual([{ p_user_id: user, p_activity_id: "performance-qa-session", p_activity_date: session.date, p_rating: 9 }]);
});

test("only the authorized Performance detail loads individual sleep and season summaries", async () => {
  const row = { playerId: players[0].id, date: session.date, source: "player", score: null,
    sleepQuality: "3 / 5", fatigue: "5 / 5", stress: "4 / 5", soreness: "3 / 5" };
  const summary = { sleepMinutes: 465, sleepSource: "oura_csv", wellnessScore: 3.75, seasonAverage: 3.68, seasonCount: 44,
    editedAt: "2026-11-24T13:36:15.123456+00:00" };
  const result = await staffContracts.handleStaffCheckins({ scope, week, sources, includeWellnessSummary: true }, {
    now, rpc: async name => {
      expect(name).toBe("read_performance_player_checkins_with_sleep");
      return { rpe: [], linkedPlayerIds: [], wellness: [
        { ...row, ...summary, history: ["private"], bodyReport: {}, notes: "private" },
        { ...row, date: future.date, sleepSource: "oura_manual", sleepMinutes: -1, wellnessScore: 4.01, seasonAverage: 7, seasonCount: 2, editedAt: "private" },
        { ...row, ...summary, playerId: "outside-roster" },
      ] };
    },
  });
  expect(result.payload.wellness).toEqual([{ ...row, ...summary }, { ...row, date: future.date }]);
});

test("Performance marks only the corrected player score even without a season average", async () => {
  const { renderPerformanceCheckins } = await import("../src/modules/performance/performance-checkins.mjs");
  const { profileReports } = await import("../src/modules/performance/performance-profile-reports.mjs");
  const date = session.date;
  const editedAt = date + "T12:02:04Z";
  const row = { playerId: players[0].id, date, source: "player", score: null, wellnessScore: 4, editedAt,
    sleepQuality: "4 / 5", fatigue: "3 / 5", stress: "4 / 5", soreness: "5 / 5" };
  const rpc = async () => ({ rpe: [], linkedPlayerIds: [], wellness: [
    { ...row, history: [{ wellnessScore: 3.75 }], originalAnswers: { stress: "3 / 5" } },
    { playerId: players[1].id, date, score: 83, editedAt },
  ] });
  const result = await staffContracts.handleStaffCheckins({ scope, week, sources, includeWellnessSummary: true }, { now, rpc });
  expect(result.payload.wellness).toEqual([row, { playerId: players[1].id, date, score: 83 }]);
  const view = { ...result.payload, phase: "ready", date };
  const team = renderPerformanceCheckins(view, String);
  expect(team).toContain("<strong>4 / 5</strong><small>Edited</small>");
  expect(team.match(/Edited/g)).toHaveLength(1);
  const reviewCheckins = { ...view, playerId: row.playerId };
  expect(profileReports({ reviewCheckins, date, escape: String }, players[0], () => "")).toContain("FS Player · Edited");
});

test("separate phone sleep remains scoped and never counts as a response", async () => {
  const { renderPerformanceCheckins } = await import("../src/modules/performance/performance-checkins.mjs");
  const row = { playerId: players[0].id, date: session.date, sleepSource: "oura_apple_health", sleepMinutes: 462 };
  const rpc = async () => ({ rpe: [], linkedPlayerIds: [row.playerId], wellness: [], deviceSleep: [
    { ...row, raw: "never" }, { ...row, playerId: "former" }, { ...row, sleepSource: "other" }, { ...row, sleepMinutes: 0 }] });
  const result = await staffContracts.handleStaffCheckins({ scope, week, sources, includeWellnessSummary: true }, { now, rpc });
  expect(result.payload.deviceSleep).toEqual([row]);
  expect(result.payload.wellness).toEqual([]);
  const html = renderPerformanceCheckins({ ...result.payload, date: session.date }, String);
  expect(html).toContain("7h 42m");
  expect(html).toContain("Oura via Apple Health");
  expect(html).toContain("0 of ");
  const rpe = await staffContracts.handleStaffCheckins({ scope, week, sources, rpeOnly: true }, { now, rpc });
  expect(rpe.payload.deviceSleep).toBeUndefined();
});

test("Wellness attributes Oura to the confirmed sleep duration only", async () => {
  const { renderPerformanceCheckins } = await import("../src/modules/performance/performance-checkins.mjs");
  const show = (row, playerId = "") => renderPerformanceCheckins({
    phase: "ready", date: session.date, playerId, players, activities: [], rpe: [], linkedPlayerIds: [],
    wellness: [{ playerId: players[0].id, date: session.date, source: "player", sleepMinutes: 462, ...row }],
  }, String);
  expect(show({ sleepSource: "oura_manual" })).toContain("7h 42m<small>Oura · player entry");
  expect(show({ sleepSource: "oura_csv" }, players[0].id)).toContain("7h 42m<small>Oura · player file");
  for (const row of [{}, { sleepSource: "oura_sync" }, { source: "import", sleepSource: "oura_manual" },
    { sleepMinutes: null, sleepSource: "oura_csv" }]) expect(show(row)).not.toContain("Oura");
});
