import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import staffEndpoint from "../api/performance-load-plan.js";
import playerEndpoint from "../api/player-app.js";
import liftStorage from "../api/_lib/performance-lift-media.cjs";
import { playerHandler } from "../api/_lib/performance-lift.cjs";
import { resolvePerformanceTeam, readPerformanceActivities, readPerformanceRoster } from "../api/_lib/performance-load-sources.js";
import { readBoundPlayer } from "../apps/player/server/player-access.cjs";
import { rateLimitBuckets } from "../api/_lib/platform-security.js";

const staffId = "5fde923a-69d6-4806-ba5c-c6a47cef514f";
const userId = "1741b560-fbe1-4101-9f96-71f8af17fa81";
const teamId = "c42c5d9e-d78b-4267-9ad8-1663360a84fe";
const organizationId = "8065153f-58c1-4955-a0ee-361a4255431b";
const week = "2026-12-21";
const today = "2026-12-27"; // Sunday in New York, already Monday in UTC.
const playerId = "0019";
const players = [{ id: playerId, name: "Sample" }, { id: "squad-22", name: "Other" }];
const exercise = { id: "aab6cf25-2051-420b-9201-d50b0872afde", name: "Squat", sets: 3, reps: "8",
  load: "30 kg", rest: "60 s", note: "Control the descent" };
const plan = { title: "Lower body", note: "Round 1\nRound 2", exercises: [exercise] };
const draft = { action: "draft", playerId, day: today, revision: 0, ...plan };
const published = { ...plan, day: today, revision: 2, exercises: [{ ...exercise, done: false }] };
const stored = { ...published, playerId, status: "published" };
const complete = { action: "complete", day: today, revision: 2, exerciseId: exercise.id };
const staffUrl = "/api/performance-load-plan?view=lift&week=" + week;
const playerUrl = "/api/player-app?operation=lift";

test.beforeEach(() => rateLimitBuckets.clear());

async function request(handler, url, body, { method = body === undefined ? "GET" : "POST",
  signedIn = true, type = "application/json" } = {}) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method, url, headers: { "content-type": type, ...(signedIn && { authorization: "Bearer fixture" }) },
  });
  const headers = {};
  const res = { setHeader(key, value) { headers[key.toLowerCase()] = value; },
    end(value) { this.body = JSON.parse(value); } };
  await handler(req, res);
  expect(headers["cache-control"]).toBe("private, no-store");
  return { status: res.statusCode, body: res.body, headers };
}

function fixture({ store, role = "performance", tenant = true, active = true, demo = false, linked = true,
  now = () => new Date("2026-12-28T02:59:00Z"),
  readRows = async () => ({ ok: true, rows: [] }), readActivities, scheduleTimeout,
  result = { today, sessions: [stored] }, error } = {}) {
  const calls = [];
  const roster = () => readPerformanceRoster(async () => ({ value: JSON.stringify({
    players: [...players.map(p => ({ ...p, private: "hidden" })), { id: "guest", countsInSquad: false },
      { id: "removed" }, { id: "archived", archivedAt: today }, { id: "duplicate" }, { id: "duplicate" }],
    removedPlayerIds: ["removed", ...active ? [] : [playerId]],
  }) }), { squadOnly: true });
  const rpc = async (name, fields) => {
    calls.push({ name, fields });
    if (error) throw Object.assign(new Error("private database error"), { code: error });
    return result;
  };
  const staff = staffEndpoint.createPerformanceLoadPlanHandler({
    readAccess: async () => ({}),
    readActor: async auth => auth && { id: staffId, status: "active", role: "admin" },
    readScope: async actor => ({ ok: true, actor, scope: {
      teams: [{ id: teamId, organizationId, status: "active" }],
      memberships: [{ status: "active", scope: "team", organizationId, teamId, role }],
    } }),
    resolveTeam: (platform, action) => resolvePerformanceTeam(platform, action, async () => ({
      ok: true, rows: tenant ? [{ id: teamId, organization_id: organizationId }] : [],
    })),
    liftMedia: store, liftRpc: rpc, readHistoryRoster: roster, liftToday: () => today,
  });
  const player = playerHandler({
    readRows, readActivities, scheduleTimeout,
    config: () => ({}), rpc, store, readRoster: roster, now,
    bind: auth => readBoundPlayer(auth, {
      readActor: async token => token && { id: userId, status: "active", role: "guest", playerOnly: true },
      rpc: async () => linked ? { playerId: demo ? "performance-qa-" + userId : playerId, demo } : null,
    }),
  });
  return { calls,
    staff: (body, options = {}) => request(staff, options.url ?? staffUrl, body, options),
    player: (body, options = {}) => request(player, options.url ?? playerUrl, body, options),
  };
}

test("Lift requires verified team Performance or admin access, including for reads", async () => {
  for (const role of ["performance", "admin", "club-admin", "team-admin"]) {
    const { staff, calls } = fixture({ role });
    expect((await staff()).body).toEqual({ ok: true, today, week, players, sessions: [stored] });
    expect(calls).toEqual([{ name: "performance_lift_access", fields: {
      p_actor: staffId, p_team: teamId, p_player: null, p_mode: "staff", p_first: week, p_last: today, p_change: null,
    } }]);
  }
  for (const options of [{ role: "coach" }, { role: "medical" }, { role: "guest" }, { tenant: false }]) {
    const { staff, calls } = fixture(options);
    expect((await staff()).status).toBe(403);
    expect((await staff(draft)).status).toBe(403);
    expect(calls).toEqual([]);
  }
  const { staff, calls } = fixture();
  expect((await staff(undefined, { signedIn: false })).status).toBe(401);
  for (const id of ["guest", "removed", "archived", "duplicate", "unknown"]) {
    expect((await staff({ ...draft, playerId: id })).status).toBe(403);
  }
  expect(calls).toEqual([]);
});

test("Draft, explicit publish and withdrawal use revisioned changes and return the active team's whole week", async () => {
  const other = { ...stored, playerId: players[1].id, status: "draft" };
  for (const [action, revision, status] of [["draft", 0, "draft"], ["publish", 1, "published"], ["withdraw", 2, "withdrawn"]]) {
    const row = { ...stored, status, revision: revision + 1 };
    const { staff, calls } = fixture({ result: { today, internal: "hidden", sessions: [
      { ...row, savedBy: "hidden" }, other, { ...stored, playerId: "removed" }, { ...stored, day: "2026-12-28" },
    ] } });
    const command = { action, revision, day: today, ...(action !== "withdraw" && plan) };
    const response = await staff({ ...command, playerId });
    expect(response.body).toEqual({ ok: true, today, week, players, sessions: [row, other] });
    expect(calls[0].fields).toEqual({
      p_actor: staffId, p_team: teamId, p_player: playerId, p_first: week, p_last: today, p_mode: "staff", p_change: command,
    });
  }
});

test("Archive is a separate staff action, accepts past sessions and never accepts content overrides", async () => {
  const row = { ...stored, day: week, revision: 3, status: "archived" };
  const change = { day: week, revision: 2, action: "archive" };
  const { staff, player, calls } = fixture({ result: { today, sessions: [row] } });
  const command = { ...change, playerId };
  for (const extra of [{ revision: 0 }, { note: "New" }, { exercises: [] }, { recipient: userId }]) {
    expect((await staff({ ...command, ...extra })).status).toBe(400);
  }
  expect((await fixture({ role: "coach" }).staff(command)).status).toBe(403);
  expect((await player({ ...change, day: today })).status).toBe(400);
  expect(calls).toEqual([]);
  expect((await staff(command)).body.sessions).toEqual([row]);
  expect(calls[0].fields).toMatchObject({ p_mode: "staff", p_player: playerId, p_change: change });
  expect((await player()).body.sessions).toEqual([]);
  expect((await fixture({ result: { conflict: true } }).staff(command)).status).toBe(409);
});

test("Rejects week, identity, completion, revision and content overrides before writing", async () => {
  const { staff, calls } = fixture();
  for (const url of [staffUrl + "&teamId=x", staffUrl + "&week=" + week, staffUrl.replace(week, today),
    staffUrl.replace(week, "2026-02-30"), "/api/performance-load-plan?view=lift"]) {
    expect((await staff(undefined, { url })).status).toBe(400);
  }
  for (const change of [{ revision: -1 }, { action: "complete" }, { teamId }, { playerId: 19 },
    { day: week }, { day: "2026-12-28" }, { title: " " }, { note: "n".repeat(501) }, { exercises: [] },
    { exercises: [exercise, { ...exercise, id: exercise.id.toUpperCase() }] }, { exercises: Array(25).fill(exercise) },
    { action: "withdraw", revision: 1 }]) {
    expect((await staff({ ...draft, ...change })).status).toBe(400);
  }
  for (const fields of [{ done: true }, { id: "invalid" }, { name: "n".repeat(101) }, { sets: 100 }, { sets: 1.5 },
    { reps: " " }, { load: 50 }, { rest: "s".repeat(41) }, { note: null }]) {
    expect((await staff({ ...draft, exercises: [{ ...exercise, ...fields }] })).status).toBe(400);
  }
  expect((await staff(draft, { type: "text/plain" })).status).toBe(415);
  expect((await staff({ ...draft, title: "x".repeat(100_000) })).status).toBe(413);
  expect(calls).toEqual([]);
});

test("FS Player projects only the bound player's published current and next week, including at the year boundary", async () => {
  const next = { ...stored, day: "2027-01-03" };
  const { player, calls } = fixture({ result: { today, staff: "hidden", sessions: [
    { ...stored, recipient: userId, exercises: [{ ...stored.exercises[0], private: "hidden" }] },
    { ...stored, status: "draft" }, { ...stored, status: "withdrawn" }, { ...stored, playerId: "squad-22" },
    { ...stored, day: "2026-12-20" }, next, { ...stored, day: "2027-01-04" },
  ] } });
  const response = await player();
  expect(response.body).toEqual({ ok: true, today, sessions: [published, { ...published, day: next.day }] });
  expect(response.headers["x-ratelimit-limit"]).toBe("60");
  expect(calls).toEqual([{ name: "performance_lift_access", fields: {
    p_actor: userId, p_team: null, p_player: playerId, p_first: week, p_last: next.day, p_mode: "player", p_change: null,
  } }]);
});

const account = { organization_id: organizationId, team_id: teamId, player_id: playerId };
const scheduleRows = async table => ({ ok: true, rows: table === "performance_player_accounts" ? [account] : [{ id: teamId }] });

test("Lift history returns one past club week with the player's recorded checks and visible Schedule days", async () => {
  const first = "2026-12-28", last = "2027-01-03", current = "2027-01-04";
  const done = { ...exercise, done: true };
  const monday = { ...stored, day: first, exercises: [done], recipient: userId };
  const reads = [];
  const { player, calls } = fixture({
    now: () => new Date(current + "T05:01:00Z"),
    result: { today: current, sessions: [
      stored, monday, { ...stored, day: "2026-12-29", status: "withdrawn" },
      { ...stored, day: "2026-12-30", playerId: players[1].id }, { ...stored, day: "2026-12-31", status: "draft" },
      { ...stored, day: last }, { ...stored, day: current },
    ] },
    readRows: scheduleRows,
    readActivities: async (from, end) => {
      reads.push([from, end]);
      return [{ date: today }, { date: first }, { date: "2026-12-29", private: true },
        { date: "2027-01-01" }, { date: last }, { date: current }]
        .map((fields, i) => ({ id: "lift-" + i, type: "training", title: "Lift", ...fields }));
    },
  });
  const response = await player(undefined, { url: playerUrl + "&week=" + first });
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ ok: true, today: current, week: first, scheduledDays: [first, "2027-01-01", last],
    sessions: [{ ...published, day: first, exercises: [done] }, { ...published, day: last }] });
  expect(reads).toEqual([[first, current]]);
  expect(calls).toEqual([{ name: "performance_lift_access", fields: {
    p_actor: userId, p_team: null, p_player: playerId, p_mode: "player", p_first: first, p_last: last, p_change: null,
  } }]);
});

test("Lift history accepts only past Mondays and never writes or reads another player's data", async () => {
  const { player, calls } = fixture();
  for (const date of ["", "invalid", "2026-02-30", "2026-12-15", week, "2026-12-28"]) {
    expect((await player(undefined, { url: playerUrl + "&week=" + date })).status).toBe(400);
  }
  expect(calls).toEqual([]);
  const url = playerUrl + "&week=2026-12-14";
  expect((await request(playerEndpoint, url, complete)).status).toBe(400);
  for (const variant of [{ demo: true }, { active: false }, { linked: false }]) {
    const account = fixture(variant);
    const result = await account.player(undefined, { url });
    if (variant.linked === false) expect(result.status).toBe(403);
    else expect(result.body.sessions).toEqual([]);
    expect(account.calls).toEqual([]);
  }
});

test("Lift includes only distinct player-visible Schedule dates in the current and next club weeks", async () => {
  const lift = { type: "training", title: "Lift", date: "2026-12-22", privateNote: "staff only" };
  const events = [
    { date: "2027-01-03" }, { date: week, title: "  lIfT ", visibility: "team" }, { date: week },
    { date: "2026-12-20" }, { date: "2027-01-04" }, { title: "Gym" }, { title: "Training" },
    { type: "match" }, { title: "Lifted" }, { type: "other" }, { status: "draft" }, { status: "cancelled" },
    { deletedAt: today }, { archived: true }, { hidden: true }, { private: true }, { staffOnly: true },
    { playerId }, { playerIds: [playerId] }, { visibleToPlayers: false }, { teamId: "other" },
    { id: "invalid " }, { id: "duplicate" }, { id: "duplicate" }, { visibility: "private" },
  ].map((entry, id) => ({ id: "event-" + id, ...lift, ...entry }));
  const reads = [];
  const { player } = fixture({
    readRows: scheduleRows,
    readActivities: (from, end) => {
      reads.push([from, end]);
      return readPerformanceActivities(from, end, async () => ({ value: JSON.stringify({ events }) }));
    },
  });
  expect((await player()).body).toEqual({ ok: true, today, sessions: [published], scheduledDays: [week, "2027-01-03"] });
  expect((await player(complete)).body).not.toHaveProperty("scheduledDays");
  expect(reads).toEqual([[week, "2027-01-04"]]);
});

test("Lift skips Schedule for unverified player scope, practice, writes and inactive accounts", async () => {
  let reads = 0;
  const options = { readRows: scheduleRows, readActivities: async () => { reads++; return []; } };
  for (const variant of [{ demo: true }, { active: false }, { linked: false },
    { readRows: async () => ({ ok: true, rows: [{ ...account, player_id: "other" }] }) },
    { readRows: async () => ({ ok: true, rows: [account] }) }]) {
    expect((await fixture({ ...options, ...variant }).player()).body).not.toHaveProperty("scheduledDays");
  }
  let writesRead = false;
  await fixture({ ...options, readRows: async () => { writesRead = true; } }).player(complete);
  expect(writesRead).toBe(false);
  expect(reads).toBe(0);
});

test("Schedule failures and timeouts do not hide the player's program or imply an empty calendar", async () => {
  const empty = fixture({ readRows: scheduleRows, readActivities: async () => [] });
  expect((await empty.player()).body.scheduledDays).toEqual([]);
  const stalled = () => new Promise(() => {});
  for (const options of [{ readActivities: async () => { throw Error("unavailable"); } },
    { readActivities: stalled }, { readRows: stalled }]) {
    const { player } = fixture({ readRows: scheduleRows, ...options, scheduleTimeout: 25 });
    expect((await player()).body).toEqual({ ok: true, today, sessions: [published] });
  }
});

test("FS Player can complete or undo only today's exercise with its current revision", async () => {
  const { player, calls } = fixture();
  for (const fields of [{ playerId }, { teamId }, { note: "override" }, { action: "publish" },
    { exerciseId: [] }, { day: "2026-12-28" }, { day: "2026-12-26" }, { revision: 0 }]) {
    expect((await player({ ...complete, ...fields })).status).toBe(400);
  }
  expect(calls).toEqual([]);
  for (const change of [complete, { ...complete, action: "undo", revision: 3 }]) {
    const response = await player(change);
    expect(response.status).toBe(200);
    expect(response.headers["x-ratelimit-limit"]).toBe("20");
    expect(calls.at(-1).fields).toEqual({
      p_actor: userId, p_team: null, p_player: playerId, p_first: week,
      p_last: "2027-01-03", p_mode: "player", p_change: change,
    });
  }
});

test("FS Player rejects identity overrides, inactive players, missing links and demo writes", async () => {
  for (const suffix of ["&playerId=other", "&teamId=x", "&week=2026-12-14&week=" + week, "&operation=lift"]) {
    expect((await request(playerEndpoint, playerUrl + suffix)).status).toBe(400);
  }
  expect((await request(playerEndpoint, playerUrl, complete, { type: "text/plain" })).status).toBe(415);
  expect((await request(playerEndpoint, playerUrl, undefined, { method: "DELETE" })).status).toBe(405);
  expect((await fixture().player(undefined, { signedIn: false })).status).toBe(401);
  for (const options of [{ active: false }, { demo: true }, { linked: false }]) {
    const { player, calls } = fixture(options);
    const read = await player();
    if (options.linked === false) expect(read.status).toBe(403);
    else expect(read.body).toEqual({ ok: true, today, sessions: [] });
    expect((await player(complete)).status).toBe(403);
    expect(calls).toEqual([]);
  }
});

test("Missing player link, concurrent edits, denied access and malformed responses fail without exposing details", async () => {
  const unlinked = await fixture({ result: { unlinked: true } }).staff({ ...draft, action: "publish" });
  expect(unlinked.status).toBe(409);
  expect(unlinked.body.reason).toMatch(/draft/);
  for (const [options, status] of [[{ result: { conflict: true } }, 409],
    [{ error: "42501" }, 403], [{ error: "22023" }, 400], [{ error: "other" }, 503],
    [{ result: { today, sessions: [{ ...stored, exercises: [exercise] }] } }, 503]]) {
    const { staff, player } = fixture(options);
    for (const response of [await staff(draft), await player(complete)]) {
      expect(response.status).toBe(status);
      expect(response.body.ok).toBe(false);
      expect(response.body.reason).not.toContain("private");
    }
  }
});

test("Lift upload and storage checks use only the authenticated team and an active Squad player", async () => {
  const media = { id: exercise.id, kind: "image" };
  const ticket = { media, url: "https://qa.supabase.co/signed" };
  const upload = { action: "upload", playerId, day: today, mime: "image/png", size: 1600 };
  const checks = [];
  const store = { upload: async (...args) => { checks.push(args); return ticket; },
    verify: async file => { checks.push(file); return file.kind === "image"; } };
  const { staff, player, calls } = fixture({ store });
  for (const extra of [{ mime: "text/html" }, { mime: "image/svg+xml" }, { size: 0 }, { size: 8388609 },
    { mime: "video/mp4", size: 52428801 }, { teamId }, { day: week }]) {
    expect((await staff({ ...upload, ...extra })).status).toBe(400);
  }
  expect((await player(upload)).status).toBe(400);
  expect((await fixture({ store, role: "coach" }).staff(upload)).status).toBe(403);
  expect((await fixture({ store, active: false }).staff(upload)).status).toBe(403);
  expect(checks).toEqual([]);
  expect((await staff(upload)).body).toEqual({ ok: true, ...ticket });
  expect((await staff({ ...upload, mime: "video/mp4" })).status).toBe(200);
  expect(checks).toEqual([[teamId, "image"], [teamId, "video"]]);
  const save = value => staff({ ...draft, exercises: [{ ...exercise, media: value }] });
  for (const value of [null, { ...media, teamId }, { ...media, id: "../abc" }, { ...media, kind: "other" },
    { kind: "youtube", id: "invalid" }, { ...media, url: "injected" }]) expect((await save(value)).status).toBe(400);
  expect((await save({ ...media, kind: "video" })).status).toBe(422);
  expect(calls).toHaveLength(0);
  expect((await save(media)).status).toBe(200);
  expect(checks.at(-1)).toEqual({ ...media, teamId });
  expect(calls[0].fields.p_change.exercises[0].media).toEqual({ ...media, teamId });
  const youtube = { kind: "youtube", id: "QaSample_X1" };
  expect((await save(youtube)).status).toBe(200);
  expect(calls[1].fields.p_change.exercises[0].media).toEqual(youtube);
});

test("Lift playback checks the bound player's latest published revision before signing one file", async () => {
  const media = { kind: "video", id: teamId, teamId };
  const file = { ...stored, exercises: [{ ...exercise, done: false, media }] };
  const request = { ...complete, action: "media" };
  const signed = [];
  const store = { sign: async value => { signed.push(value); return "https://qa.supabase.co/signed"; } };
  const setup = (row, options) => fixture({ store, ...options, result: { today, sessions: [row] } });
  const { staff, player, calls } = setup(file);
  expect((await player()).body.sessions[0].exercises[0].media).toEqual({ kind: "video" });
  expect((await staff()).body.sessions[0].exercises[0].media).toEqual({ kind: "video", id: teamId });
  for (const extra of [{ status: "draft" }, { status: "withdrawn" }, { status: "archived" }, { revision: 3 }, { playerId: "squad-22" }, { day: week }]) {
    expect((await setup({ ...file, ...extra }).player(request)).status).toBe(409);
  }
  expect((await player({ ...request, playerId })).status).toBe(400);
  expect((await player({ ...request, id: exercise.id })).status).toBe(400);
  expect((await player({ ...request, exerciseId: teamId })).status).toBe(403);
  expect((await setup(file, { demo: true }).player(request)).status).toBe(403);
  expect((await setup(file, { active: false }).player(request)).status).toBe(403);
  expect(signed).toEqual([]);
  expect((await staff({ ...request, playerId })).status).toBe(200);
  expect((await player(request)).body.kind).toBe("video");
  expect(calls.at(-1).fields).toMatchObject({ p_actor: userId, p_player: playerId, p_change: null, p_first: today, p_last: today });
  expect(signed).toEqual([media, media]);
});

test("Lift storage restricts signing, validates uploaded bytes and reads only a bounded range", async () => {
  const { mediaStore } = liftStorage;
  const config = { SUPABASE_URL: "https://qa.supabase.co", SUPABASE_SECRET_KEY: "test-only" };
  const before = process.env;
  const original = globalThis.fetch;
  const prefix = "/storage/v1/object/";
  const bucket = "footballscience-lift-media/" + teamId + "/";
  try {
    process.env = { ...before, ...config };
    let mime = "image/png", length = 2048, redirect = false;
    let bytes = Buffer.from("89504e470d0a1a0a00000000", "hex");
    globalThis.fetch = async (url, options) => {
      expect(url.startsWith(config.SUPABASE_URL + prefix)).toBe(true);
      expect(options.redirect).toBe("error");
      const path = new URL(url).pathname;
      if (options.method === "POST") {
        const uploading = path.includes("upload/sign/");
        expect(path.startsWith(prefix + (uploading ? "upload/sign/" : "sign/") + bucket)).toBe(true);
        expect(JSON.parse(options.body)).toEqual(uploading ? {} : { expiresIn: 300 });
        return Response.json({ url: (redirect ? "https://example.invalid" + path : path.slice(11)) + "?token=fixture" });
      }
      expect(path).toBe(prefix + "authenticated/" + bucket + exercise.id);
      expect(options.headers.Range).toBe("bytes=0-31");
      return new Response(bytes, { status: 206, headers: { "Content-Range": "bytes 0-31/" + length, "Content-Type": mime } });
    };
    const result = await mediaStore.upload(teamId, "image");
    expect(result.url).toContain(bucket + result.media.id);
    const file = { teamId, kind: "image", id: exercise.id };
    expect(await mediaStore.sign(file)).toContain(bucket + exercise.id);
    redirect = true;
    await expect(mediaStore.sign(file)).rejects.toThrow();
    expect(await mediaStore.verify(file)).toBe(true);
    length = 8388609;
    expect(await mediaStore.verify(file)).toBe(false);
    length = 1024;
    mime = "video/mp4";
    file.kind = "video";
    expect(await mediaStore.verify(file)).toBe(false);
    bytes = Buffer.from("000000206674797069736f6d", "hex");
    expect(await mediaStore.verify(file)).toBe(true);
    expect(await mediaStore.verify({ ...file, kind: "image" })).toBe(false);
  } finally {
    globalThis.fetch = original;
    process.env = before;
  }
});

test("Program library is staff-only, team bound and separate from player sessions", async () => {
  const title = "Strength block";
  const id = "11111111-2222-3333-4444-555555555555";
  const save = { action: "save-program", title, exercises: [exercise] };
  const url = staffUrl + "&program=list";
  for (const opts of [{ role: "coach" }, { role: "medical" }, { tenant: false }]) {
    const denied = fixture(opts);
    expect((await denied.staff(undefined, { url })).status).toBe(403);
    expect((await denied.staff(save)).status).toBe(403);
    expect(denied.calls).toEqual([]);
  }
  const { staff, calls, player } = fixture({ result: { id, title, exercises: published.exercises } });
  for (const bad of [{ playerId }, { day: today }, { note: "private" }, { exercises: published.exercises },
    { title: "" }, { exercises: [] }, { exercises: [{ ...exercise, media: { id, teamId, kind: "video" } }] }]) {
    expect((await staff({ ...save, ...bad })).status).toBe(400);
  }
  expect((await player(save)).status).toBe(400);
  expect((await staff(undefined, { url: url + "&team=x" })).status).toBe(400);
  expect(calls).toEqual([]);
  expect((await staff(save)).body).toEqual({ ok: true, id, title });
  expect(calls).toEqual([{ name: "performance_lift_library", fields: { p_actor: staffId, p_team: teamId,
    p_request: { action: "save", title, exercises: [exercise] } } }]);
  expect((await staff(undefined, { url: staffUrl + "&program=" + id })).body)
    .toEqual({ ok: true, program: { id, title, exercises: [exercise] } });
  const summary = { id, title, names: [exercise.name] };
  const list = fixture({ result: { programs: [{ ...summary, secret: "hidden", exercises: [exercise] }] } });
  expect((await list.staff(undefined, { url })).body).toEqual({ ok: true, programs: [summary] });
  expect((await fixture({ result: { conflict: true } }).staff(save)).status).toBe(409);
});

test("Program demos are verified on save and previewed through the team program", async () => {
  const id = "11111111-2222-3333-4444-555555555555";
  const media = { kind: "video", id: "aabbccdd-1234-5678-90ab-111111111111" };
  const file = { ...media, teamId };
  const result = { id, title: "Lower body", exercises: [{ ...exercise, done: false, media: file }] };
  const preview = { action: "program-media", programId: id, exerciseId: exercise.id };
  const save = { action: "save-program", title: result.title, exercises: [{ ...exercise, media }] };
  const signed = [];
  const store = { verify: async f => f.teamId === teamId, sign: async f => { signed.push(f); return "signed"; },
    upload: async team => ({ url: "upload", media: { ...media, id: team } }) };
  const { staff, calls } = fixture({ store, result });
  expect((await staff({ action: "program-upload", mime: "video/mp4", size: 128 })).body.media.id).toBe(teamId);
  expect((await staff(save)).status).toBe(200);
  expect(calls[0].fields.p_request.exercises[0].media).toEqual(file);
  expect((await staff({ ...preview, id: media.id })).status).toBe(400);
  expect((await staff({ ...preview, exerciseId: id })).status).toBe(403);
  expect((await staff(preview)).body).toEqual({ ok: true, kind: "video", url: "signed" });
  const foreign = { ...result, exercises: [{ ...exercise, done: false, media: { ...file, teamId: id } }] };
  expect((await fixture({ store, result: foreign }).staff(preview)).status).toBe(503);
  expect(signed).toEqual([file]);
  expect((await fixture({ store: { verify: async () => false } }).staff(save)).status).toBe(422);
});
