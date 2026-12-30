import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";

const require = createRequire(import.meta.url);
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
const key = "football-dashboard-presentation-mode-v1";
const hub = "football-workspace-hub-v3";
const base = "https://example.supabase.co";
const bucket = "footballscience-presentation-media";
const date = "2027-01-03", next = "2027-01-04";
const id = n => "a81c4ac6-93b4-4c8e-9453-" + String(n).padStart(12, "0");
const [owner, viewer, editor, blocked, outsider, player, org, team, club] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id);
const stamp = "2026-12-28T12:00:00.000Z";
const png = { kind: "image", mime: "image/png", size: 12345 };
const clip = { kind: "video", mime: "video/mp4", size: 50 * 1024 * 1024 };
const mediaId = "shared-v1-" + id(99);
const prefix = (day = date, type = "technical") => [org, team, type, day].join("/") + "/";
const ref = (mediaId, file = png) => ({ mediaId, mediaMimeType: file.mime, mediaSize: file.size });
const access = () => ({ policy: "presentation-access-v1", ownerId: owner, teamId: team, organizationId: org, version: id(21),
  grants: [viewer, editor].map((user, i) => ({ id: user, membershipId: id(i + 101), role: "coach",
    permission: user === viewer ? "viewer" : "editor", updatedAt: stamp })) });

function privateStorage(db, path, opts) {
  db.calls.push(path);
  if (path === "/storage/v1/bucket/" + bucket) return Response.json(db.bucket);
  if (path === "/storage/v1/object/copy") {
    const { bucketId, sourceKey, destinationKey } = JSON.parse(opts.body);
    db.copy = { bucketId, sourceKey, destinationKey };
    db.files.set(destinationKey, db.files.get(sourceKey));
    return Response.json({ Key: bucketId + "/" + destinationKey });
  }
  const relative = path.split("/" + bucket + "/")[1];
  if (path.startsWith("/storage/v1/object/authenticated/")) {
    const file = db.files.get(relative);
    if (!file) return Response.json({}, { status: 404 });
    if (opts.headers.Range !== "bytes=0-31") throw Error("Missing range");
    const sample = Buffer.alloc(32);
    sample.write(file.magic || (file.kind === "image" ? "89504e470d0a1a0a" : "000000206674797069736f6d"), "hex");
    return new Response(sample, { status: db.full ? 200 : 206,
      headers: { "Content-Range": "bytes 0-31/" + file.size, "Content-Type": file.mime } });
  }
  if (path.includes("/sign/")) {
    db.expiry = JSON.parse(opts.body).expiresIn;
    return Response.json({ signedURL: db.badUrl || path.slice("/storage/v1".length) + "?token=synthetic" });
  }
  return Response.json({}, { status: 404 });
}

// Exercise real app-state routing, authentication, active membership, ACLs
// and Storage URL construction. Replace only the external network boundary.
async function exercise(run) {
  const env = { APP_STATE_DATABASE_MODE: "database", PLATFORM_PREVIEW_OWNER_USER_ID: owner,
    SUPABASE_URL: base, SUPABASE_ANON_KEY: "synthetic", SUPABASE_SECRET_KEY: "server-only" };
  const before = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  const originalFetch = global.fetch;
  const members = [owner, viewer, editor, blocked, outsider, player].map((user_id, i) => ({
    id: id(i + 100), user_id, role: user_id === owner ? "admin" : "coach", scope: "team",
    status: "active", relationship: "staff", updated_at: stamp, organization_id: org, club_id: club,
    team_id: user_id === outsider ? id(98) : team,
  }));
  const tables = {
    platform_memberships: members,
    platform_user_profiles: members.map(({ user_id }, i) => ({ user_id, display_name: "Member " + i, status: "active" })),
    performance_player_accounts: [{ user_id: player }],
    platform_organizations: [{ id: org, status: "active" }],
    platform_clubs: [{ id: club, organization_id: org, status: "active" }],
    platform_teams: [{ id: team, club_id: club, organization_id: org, legacy_team_id: "team-north-carolina-courage", status: "active" }],
    platform_module_migration_checkpoints: [],
  };
  const deck = { access: access(), textBoxes: { cover: [{ kind: "image", ...ref(mediaId) }] } };
  const db = { members, deck, calls: [], files: new Map([[prefix() + mediaId, png]]),
    store: { decks: {}, meetingDecks: { technical: { [date]: deck } } },
    bucket: { public: false, file_size_limit: clip.size, allowed_mime_types: [png.mime, clip.mime] } };
  Object.assign(process.env, env);
  rateLimitBuckets.clear();
  global.fetch = async (input, opts = {}) => {
    const { origin, pathname, searchParams } = new URL(input);
    if (origin !== base) throw Error("Unexpected origin");
    if (pathname.startsWith("/auth/v1/")) {
      const user = pathname.endsWith("/user") ? new Headers(opts.headers).get("authorization")?.slice(7) : pathname.split("/").at(-1);
      const member = members.find(m => m.user_id === user);
      return member ? Response.json({ id: user, app_metadata: { status: "active", role: member.role } })
        : Response.json({}, { status: 401 });
    }
    if (pathname === "/rest/v1/platform_app_state_records") {
      const state_key = searchParams.get("state_key")?.includes(key) ? key : hub;
      const value = JSON.stringify(state_key === key ? db.store : { workspaceAccess: db.permissions || {} });
      if (!value) return Response.json([]);
      return Response.json([{ state_key, organization_id: "global", module_id: "home", removed: false,
        revision: 7, value, value_hash: createHash("sha256").update(value).digest("hex"), updated_at: stamp, updated_by: owner }]);
    }
    if (pathname.startsWith("/storage/v1/")) return privateStorage(db, pathname, opts);
    const table = pathname.split("/").at(-1);
    const who = searchParams.get("user_id");
    if (tables[table]) return Response.json(tables[table].filter(row => (!who || who.includes(row.user_id)) &&
      (!searchParams.has("status") || row.status === "active")));
    throw Error("Unexpected request " + pathname);
  };
  const path = require.resolve("../api/app-state.js");
  const previous = require.cache[path];
  delete require.cache[path];
  try {
    const handler = require(path);
    const call = async (user, action, body, { day = date, type = "technical", file = mediaId,
      extra = "", method = action === "read" ? "GET" : "POST" } = {}) => {
      const params = new URLSearchParams({ presentationMedia: action, date: day, meetingType: type });
      if (action === "read") params.set("mediaId", file);
      const req = { method, url: "/api/app-state?" + params + extra,
        headers: { authorization: user ? "Bearer " + user : "", "content-type": "application/json" },
        async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
      const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(str) { this.data = JSON.parse(str); } };
      await handler(req, res);
      expect(res.headers["cache-control"]).toContain("no-store");
      expect(JSON.stringify(res.data)).not.toContain("server-only");
      return { status: res.statusCode, data: res.data };
    };
    await run(db, call);
  } finally {
    global.fetch = originalFetch;
    delete require.cache[path];
    if (previous) require.cache[path] = previous;
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("authorized staff get short-lived media, viewer writes and revoked grants never reach Storage", async () => {
  await exercise(async (db, call) => {
    const url = base + "/storage/v1/object/sign/" + bucket + "/" + prefix() + mediaId + "?token=synthetic";
    for (const actor of [owner, editor, viewer]) {
      expect(await call(actor, "read")).toEqual({ status: 200, data: { ok: true, kind: "image", expiresIn: 120, url } });
      expect(db.expiry).toBe(120);
    }
    db.calls = [];
    expect((await call(null, "read")).status).toBe(401);
    for (const user of [blocked, player, outsider]) expect((await call(user, "read")).status).toBe(403);
    expect((await call(viewer, "upload", png)).status).toBe(403);
    expect((await call(viewer, "verify", { ...png, mediaId })).status).toBe(403);
    expect((await call(viewer, "copy", { mediaId, targetDate: next })).status).toBe(403);
    db.members[1].updated_at = "2027-01-03T09:00:00.000Z";
    expect((await call(viewer, "read")).status).toBe(403);
    db.deck.access.grants = [];
    expect((await call(editor, "read")).status).toBe(403);
    expect(db.calls).toEqual([]);
  });
});

test("an editor uploads a video to one meeting, verify checks bytes, read requires a committed reference", async () => {
  await exercise(async (db, call) => {
    const upload = await call(editor, "upload", clip);
    expect(upload.status).toBe(200);
    const file = upload.data.mediaId;
    expect(file).toMatch(/^shared-v1-[0-9a-f-]{36}$/);
    expect(upload.data.url).toBe(base + "/storage/v1/object/upload/sign/" + bucket + "/" + prefix() + file + "?token=synthetic");
    db.files.set(prefix() + file, clip);
    expect(await call(editor, "verify", { ...clip, mediaId: file })).toEqual({ status: 200, data: { ok: true } });
    expect((await call(viewer, "read", null, { file })).status).toBe(404);
    db.deck.infoSlides = [{ mediaKind: "video", ...ref(file, clip) }];
    expect(await call(viewer, "read", null, { file })).toMatchObject({ status: 200, data: { kind: "video" } });
    for (const bad of [{ size: 440 }, { mime: "video/webm" }, { magic: "3c7363726970743e" }]) {
      db.files.set(prefix() + file, { ...clip, ...bad });
      expect((await call(editor, "verify", { ...clip, mediaId: file })).status).toBe(422);
      expect((await call(viewer, "read", null, { file })).status).toBe(422);
    }
    db.full = true;
    expect((await call(viewer, "read", null, { file })).status).toBe(503);
  });
});

test("new meetings use verified staff, workspace policies and exact calendar dates", async () => {
  await exercise(async (db, call) => {
    db.store = undefined;
    expect((await call(outsider, "upload", png)).status).toBe(403);
    expect((await call(player, "upload", png)).status).toBe(403);
    expect((await call(viewer, "upload", png, { type: "team" })).status).toBe(200);
    db.permissions = { home: { rules: { roles: { coach: "view" }, people: {} } } };
    expect((await call(viewer, "upload", png)).status).toBe(403);
    expect((await call(viewer, "read")).status).toBe(404);
    db.permissions = {};
    db.members[1].status = "paused";
    expect((await call(viewer, "upload", png)).status).toBe(403);
  });
});

test("a fabricated reference cannot read another meeting or copy across a restricted date", async () => {
  await exercise(async (db, call) => {
    db.store.decks[date] = { textBoxes: db.deck.textBoxes };
    const technical = db.store.meetingDecks.technical;
    technical[next] = { textBoxes: db.deck.textBoxes };
    for (const request of [{ type: "team" }, { day: next }]) {
      expect((await call(blocked, "read", null, request)).status).toBe(422);
    }
    expect(db.calls.some(path => path.includes(prefix()) || path.includes("/sign/"))).toBe(false);
    technical[next] = { access: { ...access(), grants: [] } };
    const copy = { mediaId, targetDate: next };
    expect((await call(editor, "copy", copy)).status).toBe(403);
    expect(db.copy).toBeUndefined();
    db.bucket.file_size_limit = String(clip.size);
    const copied = await call(owner, "copy", copy);
    expect(copied.status).toBe(200);
    expect(copied.data.mediaId).not.toBe(mediaId);
    expect(db.copy).toEqual({ bucketId: bucket, sourceKey: prefix() + mediaId,
      destinationKey: prefix(next) + copied.data.mediaId });
    const target = { day: next, file: copied.data.mediaId };
    expect((await call(owner, "read", null, target)).status).toBe(404);
    technical[next].infoSlides = [{ ...ref(target.file), mediaKind: "image" }];
    expect((await call(owner, "read", null, target)).status).toBe(200);
    expect((await call(editor, "read", null, target)).status).toBe(403);
    db.deck.textBoxes = {};
    expect((await call(owner, "read")).status).toBe(404);
    expect((await call(owner, "read", null, target)).status).toBe(200);
  });
});

test("invalid scope, untrusted paths, unsafe files and unsafe storage settings fail closed", async () => {
  await exercise(async (db, call) => {
    for (const request of [{ day: "2027-02-30" }, { type: "staff" }, { file: "../" + mediaId }, { extra: "&date=" + next }]) {
      expect((await call(owner, "read", null, request)).status).toBe(400);
    }
    expect((await call(owner, "upload", png, { method: "GET" })).status).toBe(405);
    for (const fields of [{ path: "foreign" }, { teamId: team }, { mime: "image/svg+xml" }, { size: 0 }, { kind: "video" }]) {
      expect((await call(owner, "upload", { ...png, ...fields })).status).toBe(400);
    }
    expect((await call(owner, "upload", { ...clip, size: clip.size + 1 })).status).toBe(413);
    expect((await call(owner, "copy", { mediaId, targetDate: date })).status).toBe(400);
    expect(db.calls).toEqual([]);
    db.bucket.public = true;
    expect((await call(owner, "upload", png)).status).toBe(503);
    db.bucket.public = false;
    db.bucket.file_size_limit = 0;
    expect((await call(owner, "upload", png)).status).toBe(503);
    db.bucket.file_size_limit = clip.size;
    db.bucket.allowed_mime_types.push("text/html");
    expect((await call(owner, "upload", png)).status).toBe(503);
    expect(db.calls.some(path => path.includes("/sign/"))).toBe(false);
    db.badUrl = "https://bad.example/path?token=test";
    expect((await call(owner, "read")).status).toBe(503);
  });
});
