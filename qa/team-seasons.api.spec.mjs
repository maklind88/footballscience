import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const { createTeamSeasonsHandler } = require("../api/team-seasons.js");
const { createTeamSeason, listTeamSeasons, renameTeamSeason, setTeamHomeSeason } = require("../api/_lib/team-seasons-database.js");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
const { apiRouteSecurity } = require("../src/core/permission-matrix.cjs");

const actorId = "11111111-1111-4111-8111-111111111111";
const organizationId = "22222222-2222-4222-8222-222222222222";
const teamId = "33333333-3333-4333-8333-333333333333";
const otherTeamId = "44444444-4444-4444-8444-444444444444";
const otherOrganizationId = "55555555-5555-4555-8555-555555555555";
const squadTeam = { id: "66666666-6666-4666-8666-666666666666", organizationId };
const season = { label: "2027/28", startsOn: "2027-08-09", endsOn: "2028-05-17" };
const savedSeason = { id: "77777777-7777-4777-8777-777777777777", ...season };
const clubId = "88888888-8888-4888-8888-888888888888";
const staff = { organizationId, teamId, scope: "team", role: "coach", relationship: "staff", status: "active" };
const rename = { teamId, seasonId: savedSeason.id, label: "2027/28 First Team" };
const admin = { actor: { id: actorId, role: "admin", canPreviewWorkspaces: true }, membership: { ...staff, role: "team-admin" } };
const selection = { teamId, homeSeasonId: savedSeason.id };

test.beforeEach(() => rateLimitBuckets.clear());

function setup({ membership = staff, actor = { id: actorId, role: "admin" }, primaryTeamId = teamId, preference = {},
  extraTeams = [], extraMemberships = [], readSquadTeam, scopeStatus = "active", operations = {}, access = {} } = {}) {
  const calls = [];
  const handler = createTeamSeasonsHandler({
    readAccess: async () => access,
    readActor: async () => actor,
    readScope: async (_, options) => ({
      ok: true,
      actor: { id: actorId, status: scopeStatus, bootstrapRole: "admin", profile: { primaryTeamId } },
      scope: {
        teams: [{ id: teamId, organizationId, clubId, status: "active", name: "First team",
          ...(options?.includeHomeSeason && preference) }, ...extraTeams],
        memberships: [membership, ...extraMemberships],
      },
    }),
    readSquadTeam: async (scope) => {
      calls.push(["mapping", scope]);
      return readSquadTeam ? readSquadTeam(scope) : { ok: true, squadTeam };
    },
    listSeasons: async (scope) => {
      calls.push(["read", scope]);
      return operations.listSeasons?.() || { ok: true, seasons: [savedSeason] };
    },
    setHomeSeason: async (team, user, homeSeasonId) => {
      calls.push(["setHomeSeason", team.id, team.organizationId, user, homeSeasonId]);
      if (operations.setHomeSeason) return operations.setHomeSeason();
      preference.homeSeasonId = homeSeasonId;
      return { ok: true, teamId: team.id, homeSeasonId };
    },
    saveSeason: async (scope, user, payload) => {
      calls.push(["write", scope, user, payload]);
      return operations.saveSeason?.() || { ok: true, season: savedSeason };
    },
    renameSeason: async (scope, payload) => {
      calls.push(["rename", scope, payload]);
      return operations.renameSeason?.() || { ok: true, season: { ...savedSeason, label: payload.label } };
    },
  });
  return { calls, handler };
}

async function request(handler, method = "GET", body = undefined) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method,
    url: "/api/team-seasons",
    headers: { authorization: "Bearer synthetic" },
  });
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(text) { this.payload = text ? JSON.parse(text) : undefined; },
  };
  await handler(req, response);
  return response;
}

test("Team seasons registers private GET, POST and PATCH with Schedule permissions", () => {
  expect(apiRouteSecurity["/api/team-seasons"]).toMatchObject({
    moduleId: "schedule", enforcePermission: true,
    actions: { GET: "read", POST: "write", PATCH: "write" }, rateLimits: { read: 60, write: 12 },
  });
});

test("A Home restriction stops season changes but preserves the shared season catalogue", async () => {
  for (const level of ["view", "none"]) {
    const { calls, handler } = setup({
      actor: { id: actorId, role: "team-admin", appMetadataRole: "team-admin", status: "active" },
      membership: { ...staff, role: "team-admin" },
      access: { home: { rules: { roles: { "team-admin": level }, people: {} } } },
    });
    expect((await request(handler, "POST", { teamId, ...season })).statusCode).toBe(403);
    expect((await request(handler, "PATCH", rename)).statusCode).toBe(403);
    expect(calls).toEqual([]);
    expect((await request(handler)).statusCode).toBe(200);
  }
});

test("The current team's view and create permission come from active staff membership", async () => {
  const reader = setup({ membership: { ...staff, role: "analyst" } });
  const response = await request(reader.handler);
  expect(response.statusCode).toBe(200);
  expect(response.headers["Cache-Control"]).toBe("private, no-store");
  expect(response.payload).toEqual({
    ok: true, team: { id: teamId, name: "First team" }, canCreate: false, canRename: false, seasons: [savedSeason],
    canSetHomeSeason: false, homeSeasonId: null,
  });
  expect(reader.calls).toEqual([["mapping", { teamId, organizationId }], ["read", squadTeam]]);

  const coach = setup({ primaryTeamId: null });
  expect((await request(coach.handler)).payload.canCreate).toBe(true);
  const received = await request(coach.handler, "POST", { teamId, ...season });
  expect(received.statusCode).toBe(201);
  expect(received.payload).toEqual({ ok: true, season: savedSeason });
  expect(coach.calls.at(-1)).toEqual(["write", squadTeam, actorId, { teamId, ...season }]);
});

test("Admin selects or clears a platform team's Home season shared by staff in the mapped catalogue", async () => {
  const preference = {};
  const owner = setup({ ...admin, preference });
  expect((await request(owner.handler)).payload.canSetHomeSeason).toBe(true);
  for (const homeSeasonId of [savedSeason.id, null]) {
    owner.calls.length = 0;
    const response = await request(owner.handler, "PATCH", { teamId, homeSeasonId });
    expect(response.statusCode).toBe(200);
    expect(response.payload).toEqual({ ok: true, teamId, homeSeasonId });
    expect(owner.calls).toEqual([
      ["mapping", { teamId, organizationId }],
      ...(homeSeasonId ? [["read", squadTeam]] : []),
      ["setHomeSeason", teamId, organizationId, actorId, homeSeasonId],
    ]);
    for (const role of ["coach", "medical", "analyst", "performance", "scout"]) {
      const reader = setup({ membership: { ...staff, role }, actor: { id: actorId, role }, preference });
      expect((await request(reader.handler)).payload).toMatchObject({ ok: true, canSetHomeSeason: false, homeSeasonId });
    }
    expect((await request(setup().handler)).payload.homeSeasonId).toBeNull();
  }
});

test("Sharing a Home season requires the account grant and active admin membership covering this team", async () => {
  for (const overrides of [
    { actor: { id: actorId, role: "admin" } },
    { actor: { id: actorId, role: "admin", canPreviewWorkspaces: "true" } },
    { membership: staff },
    { membership: staff, extraMemberships: [{ ...admin.membership, teamId: otherTeamId }] },
    { membership: staff, extraMemberships: [{ ...admin.membership, role: "admin", scope: "organization", organizationId: otherOrganizationId }] },
    { membership: staff, extraMemberships: [{ ...admin.membership, status: "paused" }] },
  ]) {
    const app = setup({ ...admin, ...overrides });
    expect((await request(app.handler)).payload.canSetHomeSeason).toBe(false);
    app.calls.length = 0;
    expect((await request(app.handler, "PATCH", selection)).statusCode).toBe(403);
    expect((await request(app.handler, "PATCH", { teamId, homeSeasonId: null })).statusCode).toBe(403);
    expect(app.calls).toEqual([]);
  }
});

test("Invalid, mixed or cross-team Home choices cannot write either team preferences or Squad seasons", async () => {
  const app = setup(admin);
  for (const invalid of [
    { homeSeasonId: "" }, { homeSeasonId: [savedSeason.id] }, { homeSeasonId: "invalid" },
    { teamId: [teamId] }, rename, { status: "active" }, { startsOn: season.startsOn },
  ]) {
    expect((await request(app.handler, "PATCH", { ...selection, ...invalid })).statusCode).toBe(400);
  }
  expect((await request(app.handler, "POST", { ...selection, ...season })).statusCode).toBe(403);
  expect((await request(app.handler, "PATCH", { ...selection, teamId: otherTeamId })).statusCode).toBe(403);
  expect(app.calls).toEqual([]);

  for (const seasons of [[], [{ ...savedSeason, endsOn: null }], [{ ...savedSeason, startsOn: "2029-01-01" }]]) {
    const invalid = setup({ ...admin, preference: { homeSeasonId: savedSeason.id },
      operations: { listSeasons: () => ({ ok: true, seasons }) } });
    expect((await request(invalid.handler)).payload.homeSeasonId).toBeNull();
    expect((await request(invalid.handler, "PATCH", selection)).statusCode).toBe(404);
    expect(invalid.calls.at(-1)).toEqual(["read", squadTeam]);
  }
});

test("Failed Home updates keep the previous team choice and return the public failure", async () => {
  for (const [operation, status] of [["setHomeSeason", 409], ["listSeasons", 503]]) {
    const preference = { homeSeasonId: null };
    const app = setup({ ...admin, preference, operations: { [operation]: () => ({ ok: false, status, reason: "Public failure" }) } });
    const response = await request(app.handler, "PATCH", selection);
    expect(response.statusCode).toBe(status);
    expect(response.payload).toEqual({ ok: false, reason: "Public failure" });
    expect(preference.homeSeasonId).toBeNull();
    if (operation === "listSeasons") expect(app.calls.at(-1)).toEqual(["read", squadTeam]);
  }
});

test("Only active staff administrator memberships covering the current team can rename a season", async () => {
  for (const membership of [
    { ...staff, role: "admin", scope: "organization", teamId: null },
    { ...staff, role: "club-admin", scope: "club", clubId, teamId: null },
    { ...staff, role: "team-admin" },
  ]) {
    const app = setup({ actor: { id: actorId, role: "coach" }, extraMemberships: [membership] });
    expect((await request(app.handler)).payload.canRename).toBe(true);
    const response = await request(app.handler, "PATCH", { ...rename, label: ` ${rename.label} `, status: "archived", startsOn: "2028-01-01" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["Cache-Control"]).toBe("private, no-store");
    expect(response.payload).toEqual({ ok: true, season: { ...savedSeason, label: rename.label } });
    expect(app.calls.at(-1)).toEqual(["rename", squadTeam, { seasonId: rename.seasonId, label: rename.label }]);
  }

  for (const extraMemberships of [
    [],
    [{ ...staff, role: "team-admin", teamId: otherTeamId }],
    [{ ...staff, role: "club-admin", scope: "club", clubId: otherTeamId, teamId: null }],
    [{ ...staff, role: "admin", scope: "organization", organizationId: otherOrganizationId }],
    [{ ...staff, role: "admin", status: "paused" }],
    [{ ...staff, role: "admin", relationship: "contractor" }],
  ]) {
    const app = setup({ extraMemberships });
    expect((await request(app.handler)).payload.canRename).toBe(false);
    app.calls.length = 0;
    expect((await request(app.handler, "PATCH", rename)).statusCode).toBe(403);
    expect(app.calls).toEqual([]);
  }
});

test("Renaming rejects stale teams and invalid names or IDs before any catalogue request", async () => {
  const app = setup({ membership: { ...staff, role: "team-admin" } });
  expect((await request(app.handler, "PATCH", { ...rename, teamId: otherTeamId })).statusCode).toBe(403);
  for (const invalid of [
    { teamId: "team-id" }, { seasonId: "season-id" }, { seasonId: [savedSeason.id] },
    { label: "   " }, { label: "x".repeat(81) }, { label: "name\u0000" }, { label: "\tname" }, { label: "name\u0085" },
  ]) {
    expect((await request(app.handler, "PATCH", { ...rename, ...invalid })).statusCode).toBe(400);
  }
  expect((await request(app.handler, "PATCH", { ...rename, label: "x".repeat(4200) })).statusCode).toBe(413);
  expect(app.calls).toEqual([]);
});

test("Renaming returns a public failure when the name is taken or the scoped season is missing", async () => {
  for (const status of [409, 404]) {
    const app = setup({
      membership: { ...staff, role: "team-admin" },
      operations: { renameSeason: () => ({ ok: false, status, reason: "Public reason" }) },
    });
    const response = await request(app.handler, "PATCH", rename);
    expect(response.statusCode).toBe(status);
    expect(response.payload).toEqual({ ok: false, reason: "Public reason" });
  }
});

test("Unauthenticated, player, inactive and non-staff accounts cannot reach the team catalogue", async () => {
  for (const { owner, status } of [
    { owner: setup({ actor: null }), status: 401 },
    { owner: setup({ actor: { id: actorId, playerOnly: true } }), status: 403 },
    { owner: setup({ scopeStatus: "paused" }), status: 403 },
    { owner: setup({ membership: { ...staff, relationship: "contractor" } }), status: 403 },
    { owner: setup({ membership: { ...staff, role: "guest" } }), status: 403 },
    { owner: setup({ membership: { ...staff, status: "paused" } }), status: 403 },
    { owner: setup({ membership: { ...staff, organizationId: otherOrganizationId } }), status: 403 },
  ]) {
    expect((await request(owner.handler)).statusCode).toBe(status);
    expect(owner.calls).toEqual([]);
  }
});

test("The API rejects stale team IDs, unverified mappings and permissions inherited from a different team", async () => {
  const secondTeam = { id: otherTeamId, organizationId, status: "active", name: "Second team" };
  const coachInOtherTeam = { ...staff, teamId: otherTeamId };
  const stale = setup({ extraTeams: [secondTeam], extraMemberships: [coachInOtherTeam] });
  expect((await request(stale.handler, "POST", { teamId: otherTeamId, ...season })).statusCode).toBe(403);
  expect(stale.calls).toEqual([]);

  const reader = setup({ membership: { ...staff, role: "analyst" }, extraTeams: [secondTeam], extraMemberships: [coachInOtherTeam] });
  expect((await request(reader.handler, "POST", { teamId, ...season })).statusCode).toBe(403);
  expect(reader.calls).toEqual([]);

  const foreignFallback = setup({ readSquadTeam: () => ({ ok: true, squadTeam: { id: teamId, organizationId: otherOrganizationId } }) });
  expect((await request(foreignFallback.handler)).statusCode).toBe(409);
  expect(foreignFallback.calls).toEqual([["mapping", { teamId, organizationId }]]);

  const ambiguous = setup({ primaryTeamId: null, extraTeams: [secondTeam], extraMemberships: [coachInOtherTeam] });
  expect((await request(ambiguous.handler)).statusCode).toBe(403);
  expect(ambiguous.calls).toEqual([]);
});

test("Only real date boundaries in ascending or same-day order reach the season insert", async () => {
  const app = setup();
  for (const updates of [
    { startsOn: "2027-02-29" }, { startsOn: "2027-02-30" }, { startsOn: "0000-08-09" },
    { startsOn: "2027-8-9" }, { startsOn: "2027-08-09T00:00Z" }, { startsOn: "2029-01-01" },
    { endsOn: "" }, { endsOn: "2028-05- 17" }, { label: "  " }, { label: "x".repeat(81) },
  ]) {
    expect((await request(app.handler, "POST", { teamId, ...season, ...updates })).statusCode).toBe(400);
  }
  expect(app.calls).toEqual([]);
  expect((await request(app.handler, "POST", { teamId, ...season, startsOn: "2028-02-29", endsOn: "2028-02-29" })).statusCode).toBe(201);
  expect((await request(app.handler, "PUT", {})).statusCode).toBe(405);
  expect((await request(app.handler, "POST", { teamId, ...season, label: "x".repeat(4200) })).statusCode).toBe(413);
});

test("Home selection updates one active platform team at the verified version and preserves other settings", async () => {
  const team = { id: teamId, organizationId };
  const metadata = { legacyTeamId: squadTeam.id, source: { imported: true } };
  for (const homeSeasonId of [savedSeason.id, null]) {
    const calls = [];
    const result = await setTeamHomeSeason(team, actorId, homeSeasonId, {
      config: { url: "https://synthetic.supabase.co", serviceRoleKey: "synthetic-key" },
      fetchImpl: async (value, init) => {
        calls.push({ url: new URL(value), init });
        return init.method === "PATCH"
          ? Response.json([{ id: teamId, home_season_id: homeSeasonId }])
          : Response.json([{ row_version: 17, metadata }]);
      },
    });
    expect(result).toEqual({ ok: true, teamId, homeSeasonId });
    expect(calls.map(({ init }) => init.method ?? "GET")).toEqual(["GET", "PATCH"]);
    for (const { url } of calls) {
      expect(url.pathname).toBe("/rest/v1/platform_teams");
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        id: `eq.${teamId}`, organization_id: `eq.${organizationId}`, status: "eq.active", deleted_at: "is.null",
      });
    }
    const write = calls[1];
    expect(write.url.searchParams.get("row_version")).toBe("eq.17");
    expect(write.init.headers.Prefer).toBe("return=representation");
    expect(JSON.parse(write.init.body)).toEqual({ metadata: { ...metadata, homeSeasonId }, updated_by: actorId });
    metadata.homeSeasonId = team.homeSeasonId = homeSeasonId;
  }
});

test("Conflicts and unconfirmed writes never return a successful Home selection or expose database details", async () => {
  const row = { row_version: 4, metadata: {} };
  for (const { current, saved, status } of [
    { current: [], status: 409 },
    { current: [{ ...row, metadata: { homeSeasonId: otherTeamId } }], status: 409 },
    { current: [{ ...row, metadata: null }], status: 503 },
    { current: [row], saved: [], status: 409 },
    { current: [row], saved: [{ id: teamId, home_season_id: null }], status: 503 },
    { current: [row], saved: [{ id: otherTeamId, home_season_id: savedSeason.id }], status: 503 },
    { current: [row], saved: { message: "private failure" }, status: 503 },
  ]) {
    const methods = [];
    const result = await setTeamHomeSeason({ id: teamId, organizationId }, actorId, savedSeason.id, {
      config: { url: "https://synthetic.supabase.co", serviceRoleKey: "synthetic-key" },
      fetchImpl: async (_, init) => {
        methods.push(init.method ?? "GET");
        if (init.method !== "PATCH") return Response.json(current);
        return Response.json(saved, { status: Array.isArray(saved) ? 200 : 500 });
      },
    });
    expect(methods).toEqual(saved ? ["GET", "PATCH"] : ["GET"]);
    expect(result).toMatchObject({ ok: false, status });
    expect(JSON.stringify(result)).not.toContain("private failure");
  }
});

test("The catalogue reads the mapped tenant and only inserts planned seasons, without replacing a conflicting name", async () => {
  const calls = [];
  const row = { id: savedSeason.id, label: season.label, starts_on: season.startsOn, ends_on: season.endsOn };
  const options = {
    config: { url: "https://synthetic.supabase.co", serviceRoleKey: "synthetic-key" },
    fetchImpl: async (value, init) => {
      calls.push({ url: new URL(value), init });
      if (calls.length === 3) return Response.json({ code: "23505", details: "private" }, { status: 409 });
      return Response.json([row]);
    },
  };
  expect(await listTeamSeasons(squadTeam, options)).toEqual({ ok: true, seasons: [savedSeason] });
  expect(await createTeamSeason(squadTeam, actorId, season, options)).toEqual({ ok: true, season: savedSeason });
  expect(await createTeamSeason(squadTeam, actorId, season, options)).toEqual({
    ok: false, status: 409, reason: "A season with that name already exists for this team.",
  });
  expect(calls.map(({ init }) => init.method)).toEqual(["GET", "POST", "POST"]);
  for (const { url } of calls) {
    expect(url.pathname).toBe("/rest/v1/squad_seasons");
    expect(url.searchParams.get("organization_id")).toBe(`eq.${organizationId}`);
    expect(url.searchParams.get("team_id")).toBe(`eq.${squadTeam.id}`);
  }
  expect(calls[1].init.headers.Prefer).toBe("return=representation");
  expect(JSON.parse(calls[1].init.body)).toEqual({
    organization_id: organizationId, team_id: squadTeam.id, label: season.label,
    starts_on: season.startsOn, ends_on: season.endsOn, status: "planned", created_by: actorId,
  });
});

test("A year-only name cannot block Squad's legacy season creation for a team with no active season", async () => {
  const methods = [];
  const options = {
    config: { url: "https://synthetic.supabase.co", serviceRoleKey: "synthetic-key" },
    fetchImpl: async (url, init) => {
      methods.push(init.method);
      expect(new URL(url).searchParams.get("status")).toBe("eq.active");
      return Response.json([]);
    },
  };
  const result = await createTeamSeason(squadTeam, actorId, { ...season, label: "2027" }, options);
  expect(result).toMatchObject({ ok: false, status: 400 });
  const renamed = await renameTeamSeason(squadTeam, { seasonId: rename.seasonId, label: "2027" }, options);
  expect(renamed).toEqual(result);
  expect(methods).toEqual(["GET", "GET"]);
});

test("The catalogue updates only the label of one season in the mapped tenant", async () => {
  const calls = [];
  const row = { id: savedSeason.id, label: "2027", starts_on: season.startsOn, ends_on: season.endsOn };
  const options = {
    config: { url: "https://synthetic.supabase.co", serviceRoleKey: "synthetic-key" },
    fetchImpl: async (value, init) => {
      calls.push({ url: new URL(value), init });
      if (calls.length === 1) return Response.json([{ id: savedSeason.id }]);
      if (calls.length === 3) return Response.json({ code: "23505", details: "private" }, { status: 409 });
      if (calls.length === 4) return Response.json([]);
      return Response.json([row]);
    },
  };
  expect(await renameTeamSeason(squadTeam, { seasonId: rename.seasonId, label: "2027" }, options)).toEqual({
    ok: true, season: { ...savedSeason, label: "2027" },
  });
  const next = { seasonId: rename.seasonId, label: rename.label };
  expect(await renameTeamSeason(squadTeam, next, options)).toEqual({
    ok: false, status: 409, reason: "A season with that name already exists for this team.",
  });
  expect(await renameTeamSeason(squadTeam, next, options)).toEqual({
    ok: false, status: 404, reason: "The season could not be found for this team.",
  });
  expect(calls.map(({ init }) => init.method)).toEqual(["GET", "PATCH", "PATCH", "PATCH"]);
  expect(calls[0].url.searchParams.get("status")).toBe("eq.active");
  for (const { url } of calls) {
    expect(url.pathname).toBe("/rest/v1/squad_seasons");
    expect(url.searchParams.get("organization_id")).toBe(`eq.${organizationId}`);
    expect(url.searchParams.get("team_id")).toBe(`eq.${squadTeam.id}`);
  }
  for (const { url, init } of calls.slice(1)) {
    expect(url.searchParams.get("id")).toBe(`eq.${savedSeason.id}`);
    expect(init.headers.Prefer).toBe("return=representation");
    expect(JSON.parse(init.body)).toEqual({ label: init === calls[1].init ? "2027" : rename.label });
  }
});
