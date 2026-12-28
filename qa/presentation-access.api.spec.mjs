import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mergeDashboardPresentationStatePreservingLocalEdits as merge } from "../src/modules/presentation-mode/presentation-deck-merge.mjs";

const require = createRequire(import.meta.url);
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
const key = "football-dashboard-presentation-mode-v1";
const id = n => "98dd332e-8053-4d60-a5e5-" + String(n).padStart(12, "0");
const [owner, viewer, admin, player, other, former] = [1, 2, 3, 4, 5, 6].map(id);
const team = id(10), org = id(11), club = id(12);
const date = "2027-01-03", next = "2027-01-04";
const settings = "presentationAccess=team-ncc-first&date=" + date + "&meetingType=technical";
const gate = "presentationGate=1&date=" + date + "&meetingType=technical";
const scoped = "keys=" + key;
const stamp = "2026-12-28T12:00:00.000Z";
const change = (revision, viewerIds = [viewer], restricted = true) => ({ revision, restricted, viewerIds });
const sha = value => createHash("sha256").update(value).digest("hex");
const readDeck = store => store.meetingDecks.technical[date];
const ordinary = (revision, store) => ({ key, baseRevision: revision, value: JSON.stringify(store) });

// Use the real auth, role, team, membership, storage and projection paths.
// Only the request boundary is synthetic. Never contact a live service.
async function exercise(run, empty = false) {
  const env = { APP_STATE_DATABASE_MODE: "database", PLATFORM_PREVIEW_OWNER_USER_ID: owner,
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "synthetic", SUPABASE_SECRET_KEY: "synthetic" };
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  const originalFetch = global.fetch;
  const value = JSON.stringify({ schema: "footballscience-presentation-mode-v1", version: 1,
    decks: { [date]: { title: "Team meeting" } },
    meetingDecks: { technical: { [date]: { title: "Secret kickoff" }, [next]: { title: "Next day" } } } });
  const db = { row: empty ? null : { state_key: key, organization_id: "global", module_id: "home", removed: false,
    revision: 7, value, value_hash: sha(value), updated_at: stamp, updated_by: owner }, writes: 0 };
  const members = [owner, viewer, admin, player, other, former].map((user_id, i) => ({
    id: id(i + 100), user_id, role: [owner, admin].includes(user_id) ? "admin" : "coach",
    scope: "team", status: user_id === former ? "paused" : "active", relationship: "staff", updated_at: stamp,
    organization_id: org, club_id: club, team_id: user_id === other ? id(99) : team,
  }));
  const tables = {
    platform_memberships: members,
    platform_user_profiles: members.map(({ user_id }, i) => ({ user_id, display_name: "Staff " + i, status: "active" })),
    performance_player_accounts: [{ user_id: player }],
    platform_organizations: [{ id: org, status: "active" }],
    platform_clubs: [{ id: club, organization_id: org, status: "active" }],
    platform_teams: [{ id: team, club_id: club, organization_id: org, legacy_team_id: "team-north-carolina-courage", status: "active" }],
    platform_module_migration_checkpoints: [],
  };
  Object.assign(process.env, env);
  rateLimitBuckets.clear();
  global.fetch = async (input, options = {}) => {
    const { origin, pathname, searchParams } = new URL(input);
    expect(origin).toBe(env.SUPABASE_URL);
    if (pathname.startsWith("/auth/v1/")) {
      const user = pathname.endsWith("/user") ? new Headers(options.headers).get("authorization").slice(7) : pathname.split("/").at(-1);
      const member = members.find(m => m.user_id === user);
      if (!member) return Response.json({}, { status: 401 });
      return Response.json({ id: user, user_metadata: { role: "admin" }, app_metadata: { status: "active", role: member.role } });
    }
    if (pathname === "/rest/v1/platform_app_state_records") {
      const filter = searchParams.get("state_key");
      return Response.json(db.row && (!filter || filter.includes(key)) ? [db.row] : []);
    }
    if (pathname === "/rest/v1/rpc/write_platform_app_state_record") {
      const b = JSON.parse(options.body);
      expect(b.p_state_key).toBe(key);
      expect(b.p_organization_id).toBe("global");
      if (db.race || (db.row?.revision || 0) !== b.p_expected_revision) return Response.json([{ ...db.row, applied: false }]);
      db.writes++;
      db.row = { state_key: key, organization_id: "global", module_id: "home", revision: b.p_next_revision, removed: b.p_removed,
        value: b.p_value, value_hash: b.p_value_hash, updated_by: b.p_updated_by, updated_at: stamp, merge_policy: b.p_merge_policy };
      return Response.json([{ ...db.row, applied: true }]);
    }
    if (pathname.startsWith("/storage/v1/bucket/")) return Response.json({});
    if (pathname.startsWith("/storage/v1/object/"))
      return Response.json({}, { status: options.method === "GET" ? 404 : 200 });
    const table = pathname.split("/").at(-1);
    if (tables[table]) {
      if (table === "platform_teams" && searchParams.has("metadata->>legacyTeamId") && db.wrongTeam)
        return Response.json([]);
      if (table === "performance_player_accounts" && db.failedDirectory) return Response.json({}, { status: 503 });
      const who = searchParams.get("user_id");
      return Response.json(tables[table].filter(row => (!who || who.includes(row.user_id)) &&
        (!searchParams.has("status") || row.status === "active")));
    }
    throw new Error("Unexpected synthetic request " + pathname);
  };
  const path = require.resolve("../api/app-state.js");
  const previousModule = require.cache[path];
  delete require.cache[path];
  try {
    const handler = require(path);
    const call = async (user, query, body, method = body ? "POST" : "GET") => {
      const req = { method, url: "/api/app-state?" + query,
        headers: { authorization: "Bearer " + user, "content-type": "application/json" },
        async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
      const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(str) { this.data = JSON.parse(str); } };
      await handler(req, res);
      expect(res.headers["cache-control"]).toContain("no-store");
      return { status: res.statusCode, data: res.data };
    };
    const store = async user => JSON.parse((await call(user, scoped)).data.entries[key]);
    const saved = () => JSON.parse(db.row.value);
    await run({ db, members, call, store, saved });
  } finally {
    global.fetch = originalFetch;
    delete require.cache[path];
    if (previousModule) require.cache[path] = previousModule;
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
}

test("a new access policy always wins over a newer local copy, including on unlock", () => {
  const bucket = deck => ({ meetingDecks: { technical: { [date]: deck } } });
  const local = { updatedAt: stamp, infoSlides: [{ id: "note", title: "Confidential", body: "Private text" }] };
  for (const mode of ["viewer", "blocked"]) {
    const access = { mode, version: id(101), ...(mode === "viewer" && { userId: viewer }) };
    expect(readDeck(JSON.parse(merge(bucket(local), bucket({ access }))))).toEqual({ access });
  }
  const access = { mode: "owner", userId: owner, version: id(102) };
  const locked = { ...local, access };
  const shared = { infoSlides: [] };
  expect(readDeck(JSON.parse(merge(bucket(locked), bucket(shared)))).infoSlides).toEqual([]);
  expect(readDeck(JSON.parse(merge(bucket(local), bucket({ ...shared, access })))).infoSlides).toEqual([]);
  expect(merge(bucket(locked), {})).not.toContain("Private text");
});

test("only the verified in-team owner can restrict a presentation to current staff", async () => {
  await exercise(async ({ call, db }) => {
    expect(await call(owner, settings)).toEqual({ status: 200, data: { ok: true, revision: 7, restricted: false,
      ownerId: owner, viewerIds: [], people: [
        { id: viewer, role: "coach", name: "Staff 1" }, { id: admin, role: "admin", name: "Staff 2" },
      ] } });
    expect((await call("anonymous", gate)).status).toBe(401);
    for (const user of [admin, viewer, player, other]) {
      expect((await call(user, settings)).status).toBe(403);
      expect((await call(user, settings, change(7))).status).toBe(403);
    }
    for (const ids of [[viewer, viewer], [owner], [other], [player], [former], [id(55)]])
      expect((await call(owner, settings, change(7, ids))).status).toBe(400);
    expect((await call(owner, settings, change(7, [viewer], false))).status).toBe(400);
    expect((await call(owner, settings, change(6))).status).toBe(409);
    expect((await call(owner, settings + "&meetingType=team")).status).toBe(400);
    expect((await call(owner, gate.replace(date, "2027-02-30"))).status).toBe(400);
    expect((await call(owner, gate, change(7))).status).toBe(405);
    db.wrongTeam = true;
    expect((await call(owner, settings, change(7))).status).toBe(403);
    expect(db.writes).toBe(0);
  });
});

test("scoped and full state never disclose a restricted deck or grants, viewer GET is date and meeting bound", async () => {
  await exercise(async ({ call, store, saved, members, db }) => {
    expect(await call(owner, settings, change(7))).toMatchObject({ status: 200, data: { restricted: true, revision: 8, viewerIds: [viewer] } });
    const { version } = readDeck(saved()).access;
    const access = { mode: "viewer", version, userId: viewer };
    expect(readDeck(await store(owner))).toEqual({ title: "Secret kickoff", access: { mode: "owner", version, userId: owner } });
    expect(readDeck(await store(viewer))).toEqual({ access });
    for (const user of [admin, viewer, player, other]) {
      const { data } = await call(user, "");
      expect(JSON.stringify(data)).not.toMatch(/Secret kickoff|membershipId|grants|ownerId/);
      expect(readDeck(JSON.parse(data.entries[key]))).toEqual({ access: user === viewer ? access : { mode: "blocked", version } });
      expect(data.metadata[key]).toMatchObject({ updatedBy: "", hash: sha(data.entries[key]) });
    }
    expect((await call(viewer, gate)).data).toEqual({ ok: true, revision: 8, ...access, deck: { title: "Secret kickoff", access } });
    expect((await call(owner, gate)).data).toEqual({ ok: true, revision: 8, mode: "owner", version, userId: owner });
    expect((await call(admin, gate)).data).toEqual({ ok: true, revision: 8, mode: "blocked", version, userId: admin });
    for (const query of [gate.replace("technical", "team"), gate.replace(date, next)]) {
      expect((await call(admin, query)).data).toEqual({ ok: true, revision: 8, mode: "open", version: "", userId: admin });
    }
    db.failedDirectory = true;
    expect((await call(viewer, gate)).status).toBe(503);
    expect(readDeck(await store(viewer))).toEqual({ access: { mode: "blocked", version } });
    db.failedDirectory = false;
    members[1].updated_at = "2027-01-01T00:00:00.000Z";
    expect((await call(viewer, gate)).data.mode).toBe("blocked");
    expect((await call(owner, settings)).data.viewerIds).toEqual([]);
  });
});

test("sync receipts preserve private content and never accept a forged or stale owner projection", async () => {
  await exercise(async ({ call, store, saved, db }) => {
    await call(owner, settings, change(7));
    const initial = saved();
    const ownerStore = await store(owner);
    const forged = await store(admin);
    readDeck(forged).access = { mode: "owner", version: readDeck(initial).access.version, userId: admin };
    expect((await call(admin, "", ordinary(8, forged))).status).toBe(403);
    expect((await call(owner, "", ordinary(8, initial))).status).toBe(409);
    const fake = await store(viewer);
    fake.decks[date].access = readDeck(fake).access;
    expect((await call(viewer, "", ordinary(8, fake))).status).toBe(403);
    expect((await call(owner, scoped, { key, revision: 8 }, "DELETE")).status).toBe(403);
    const batch = await call(viewer, "", { entries: { [key]: JSON.stringify(fake) }, metadata: { [key]: { revision: 8 } } });
    expect(batch.data.keys).toEqual([]);
    expect(db.writes).toBe(1);
    const updated = await store(viewer);
    updated.decks[date].title = "Updated open deck";
    readDeck(updated).title = "Unauthorized update";
    const receipt = await call(viewer, "", ordinary(8, updated));
    expect(receipt.status).toBe(200);
    expect(JSON.stringify(receipt.data)).not.toMatch(/Secret kickoff|Unauthorized update|membershipId|ownerId|grants/);
    expect(readDeck(saved())).toEqual(readDeck(initial));
    expect(saved().decks[date].title).toBe("Updated open deck");
    expect((await call(owner, "", ordinary(8, ownerStore))).status).toBe(409);
    const newer = await store(owner);
    readDeck(newer).title = "Secret edit";
    expect((await call(owner, "", ordinary(9, newer))).status).toBe(200);
    expect(readDeck(saved()).access).toEqual(readDeck(initial).access);
    expect((await call(viewer, gate)).data.deck.title).toBe("Secret edit");
    delete newer.meetingDecks;
    const hidden = await call(admin, "", ordinary(10, newer));
    expect(JSON.stringify(hidden.data)).not.toContain("Secret edit");
    expect(readDeck(saved()).title).toBe("Secret edit");
    expect((await call(owner, settings, change(11, []))).status).toBe(200);
    expect((await call(viewer, gate)).data.mode).toBe("blocked");
    expect((await call(owner, "", ordinary(12, ownerStore))).status).toBe(409);
    expect((await call(owner, settings, change(12, [], false))).status).toBe(200);
    expect(readDeck(await store(admin))).toEqual({ title: "Secret edit" });
  });
});

test("locks work before a presentation exists and racing writes fail closed", async () => {
  await exercise(async ({ call, db, saved, store }) => {
    expect((await call(owner, gate)).data.mode).toBe("open");
    expect((await call(owner, settings, change(0, []))).data.revision).toBe(1);
    expect(Object.keys(readDeck(saved()))).toEqual(["access"]);
    db.race = true;
    const race = await call(owner, settings, change(1));
    expect(race.status).toBe(409);
    expect(JSON.stringify(race)).not.toContain("grants");
    const stale = await call(owner, "", ordinary(1, await store(owner)));
    expect(stale.status).toBe(409);
    expect(stale.data.currentRevision).toBeUndefined();
    expect(db.writes).toBe(1);
  }, true);
});

test("malformed private state cannot be read, unlocked or re-seeded as an open meeting", async () => {
  await exercise(async ({ call, saved, db }) => {
    await call(owner, settings, change(7));
    const corrupted = saved();
    delete readDeck(corrupted).access.version;
    db.row.value = JSON.stringify(corrupted);
    const response = await call(viewer, scoped);
    expect(response.status).toBe(200);
    expect(response.data.entries).not.toHaveProperty(key);
    expect(response.data.absentKeys).not.toContain(key);
    expect((await call(viewer, gate)).status).toBe(503);
    expect((await call(owner, settings, change(8, [], false))).status).toBe(503);
    expect((await call(owner, "", ordinary(8, {}))).status).toBe(503);
    expect(db.writes).toBe(1);
  });
});
