import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const admin = require("../api/admin-users.js");
const { videoActor } = require("../api/_lib/video-analysis-staff-library.js");
const { normalizePlatformUser } = require("../api/_lib/supabase-admin.js");
const { playlistSharing } = require("../api/_lib/video-analysis-playlist-sharing.js");
const uuid = () => crypto.randomUUID();

test("Admin library assignments never determine who can receive one playlist in the verified team", async () => {
  const original = global.fetch;
  const env = { SUPABASE_URL: "https://library.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "test" };
  const before = Object.keys(env).map(key => [key, process.env[key]]);
  Object.assign(process.env, env);
  const alt = { clubId: "club-north-carolina-courage", teamId: "team-north-carolina-courage" };
  const user = (role, status = "active") => ({ id: uuid(), email: "private@example.org",
    app_metadata: { role, status }, user_metadata: { ...alt, fsPlayerLibrary: "ncc-first" } });
  const manager = { ...user("admin"), user_metadata: { teamId: "team-ncc-first", clubId: "club-ncc" } };
  const coach = user("coach"), analyst = user("analyst"), paused = user("coach", "paused");
  const outsider = { ...user("analyst"), user_metadata: { ...alt, teamId: "unrelated" } };
  const accounts = [manager, coach, analyst, paused, outsider, user("guest"), user("player-portal"), user("team-admin")];
  const team = { id: uuid(), club_id: uuid(), organization_id: uuid(), legacy_team_id: alt.teamId, status: "active" };
  const org = { id: team.organization_id, status: "active", metadata: { legacyOrganization: "football-science-live" } };
  const writes = [];
  let current = manager, accepted = true, eligible = true, failUpdate = false;
  global.fetch = async (url, options = {}) => {
    const { pathname, searchParams } = new URL(url);
    const table = pathname.split("/").pop();
    if (pathname === "/auth/v1/user") return Response.json(current);
    if (pathname.startsWith("/auth/v1/admin/users/")) {
      const target = accounts.find(person => person.id === table);
      if (options.method === "PUT") {
        if (failUpdate) return Response.json({}, { status: 500 });
        const body = JSON.parse(options.body);
        writes.push({ id: table, body });
        Object.assign(target.app_metadata, body.app_metadata);
      }
      return Response.json(target);
    }
    if (pathname.includes("/storage/")) return Response.json({});
    const filter = searchParams.get("user_id");
    const rows = {
      platform_memberships: accounts.filter(person => (!filter || filter === "eq." + person.id) && (eligible || person !== coach))
        .map(person => ({ id: uuid(), organization_id: org.id, user_id: person.id, role: person.app_metadata.role,
          scope: person === manager ? "organization" : "team", team_id: team.id, club_id: team.club_id,
          status: "active", accepted_at: accepted ? "2026-01-01" : null })),
      platform_user_profiles: accounts.filter(person => filter?.includes(person.id)).map(person => ({
        user_id: person.id, status: "active", display_name: person === coach ? "Alex" : "Sam",
        primary_team_id: team.id, primary_club_id: team.club_id,
      })),
      platform_organizations: [org], platform_teams: [team], platform_module_migration_checkpoints: [],
      platform_clubs: [{ id: team.club_id, organization_id: org.id, status: "active" }],
    };
    if (rows[table]) return Response.json(rows[table]);
    throw new Error("Unexpected path " + pathname);
  };
  const send = async (payload, method = payload ? "PATCH" : "GET") => {
    const req = Readable.from(payload ? [Buffer.from(JSON.stringify(payload))] : []);
    Object.assign(req, { method, url: "/api/admin-users?action=fs-player-library", headers: { authorization: "Bearer " + uuid() } });
    const res = { setHeader(k, v) { this[k] = v; }, end(raw) { this.body = JSON.parse(raw); } };
    await admin(req, res);
    expect(res["Cache-Control"]).toBe("private, no-store");
    return { status: res.statusCode, ...res.body };
  };
  const grant = { actorId: manager.id, id: coach.id, grant: true };
  const actor = user => ({ ...normalizePlatformUser(user), appMetadataRole: user.app_metadata.role });
  const recipients = async () => (await playlistSharing("playlist-staff", actor(manager))).payload.staff;
  const eligibleStaff = [coach, analyst, accounts.at(-1)].map(person => person.id).sort();
  const checkStaff = async () => expect((await recipients()).map(person => person.id).sort()).toEqual(eligibleStaff);
  try {
    const directory = await send();
    expect(directory).toMatchObject({ status: 200, actorId: manager.id });
    expect(directory.staff).toEqual([{ id: coach.id, role: "coach", name: "Alex", hasAccess: false },
      { id: analyst.id, role: "analyst", name: "Sam", hasAccess: false }]);
    await checkStaff();
    expect((await send(grant, "DELETE")).status).toBe(405);
    for (const payload of [{ role: "admin" }, { actorId: uuid() }, { id: manager.id }, { grant: "false" }]) {
      expect((await send({ ...grant, ...payload })).status).toBe(400);
    }
    for (const target of accounts.slice(3)) expect((await send({ ...grant, id: target.id })).status).toBe(403);
    current = coach;
    expect((await send()).status).toBe(403);
    expect((await send({ ...grant, id: analyst.id, actorId: coach.id })).status).toBe(403);
    current = { ...manager, user_metadata: alt };
    expect((await send()).status).toBe(403);
    current = manager;
    accepted = false;
    expect((await send(grant)).status).toBe(403);
    accepted = true;
    eligible = false;
    expect((await send(grant)).status).toBe(403);
    eligible = true;
    failUpdate = true;
    expect((await send(grant)).ok).toBe(false);
    failUpdate = false;
    expect(writes).toHaveLength(0);
    expect(await send(grant)).toMatchObject({ status: 200, member: { id: coach.id, hasAccess: true } });
    expect((await send(grant)).status).toBe(200);
    expect((await send()).staff[0].hasAccess).toBe(true);
    expect(videoActor(actor(coach)).teamId).toBe("team-ncc-first");
    await checkStaff();
    expect(await send({ ...grant, grant: false })).toMatchObject({ status: 200, member: { hasAccess: false } });
    expect(videoActor(actor(coach)).teamId).toBe(alt.teamId);
    await checkStaff();
    expect(writes).toEqual(["ncc-first", null].map(value => ({ id: coach.id, body: { app_metadata: { fs_player_library: value } } })));
  } finally {
    global.fetch = original;
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
