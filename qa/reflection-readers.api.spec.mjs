import { expect, test } from "@playwright/test";
import { createHandler } from "../api/reflection-readers.js";
import { canReadCoaches, namesForCoaches } from "../api/_lib/reflection-readers.js";
import { createPlatformActorScopePayload } from "../api/_lib/platform-identity.js";
import { staffContext } from "../api/_lib/home-staff-context.js";

const id = n => "81cfc286-4527-4b9f-95c7-" + String(n).padStart(12, "0");
const teamId = id(10), club = id(11), org = id(12);
const actor = (n, role) => ({ id: id(n), role, appMetadataRole: role, status: "active", canPreviewWorkspaces: n === 1 });
const owner = actor(1, "admin"), coach = actor(2, "coach"), admin = actor(3, "admin");
const select = (readerIds = [coach.id], revision = 0) => ({ teamId, revision, readerIds });
const previousOwner = process.env.PLATFORM_PREVIEW_OWNER_USER_ID;
test.beforeEach(() => { process.env.PLATFORM_PREVIEW_OWNER_USER_ID = owner.id; });
test.afterEach(() => {
  if (previousOwner === undefined) delete process.env.PLATFORM_PREVIEW_OWNER_USER_ID;
  else process.env.PLATFORM_PREVIEW_OWNER_USER_ID = previousOwner;
});

// Keep real team resolution, identity projection, request guards and grant checks.
// Supply only synthetic users, directory rows and an in-memory CAS store.
function fixture() {
  const members = [], profiles = [], players = [{ user_id: id(6) }];
  function add(n, name, role, membership = {}, profile = {}) {
    members.push({ id: id(100 + n), user_id: id(n), organization_id: org, team_id: teamId, club_id: club,
      status: "active", relationship: "staff", scope: "team", updated_at: "2026-12-01T00:00:00+00:00", role, ...membership });
    profiles.push({ user_id: id(n), display_name: name, status: "active", email: "private@example.com", ...profile });
  }
  add(1, "Owner", "admin");
  add(2, "", "coach", {}, { first_name: "Alex", last_name: "Patel" });
  add(3, "Ben", "admin", { scope: "organization", team_id: null, club_id: null });
  add(4, "Guest", "guest");
  add(5, "Other team", "coach", { team_id: id(15) });
  add(6, "Player", "coach");
  add(7, "Inactive", "medical", {}, { status: "paused" });
  add(8, "Paused", "coach", { status: "paused" });
  add(9, "Other club", "coach", { scope: "club", club_id: id(16), team_id: null });
  add(20, "Other organization", "coach", { organization_id: id(17) });
  add(21, "  ", "medical");
  add(22, "Contractor", "performance", { relationship: "contractor" });
  add(23, "Carol", "medical", { scope: "club", team_id: null });
  const store = { entry: null, writes: 0, players, members, profiles };
  const tables = { platform_memberships: members, platform_user_profiles: profiles, performance_player_accounts: players };
  async function context(account, selected = "team-ncc-first") {
    const ctx = await staffContext(account, selected, {
      readScope: async () => createPlatformActorScopePayload(account, { id: account.id, app_metadata: { role: account.role } }, {
        profile: profiles.find(row => row.user_id === account.id),
        memberships: members.filter(row => row.user_id === account.id),
        teams: [{ id: teamId, club_id: club, organization_id: org, name: "Team A", status: "active",
          legacy_team_id: "team-north-carolina-courage" }],
        organizations: [{ id: org, status: "active" }],
        clubs: [{ id: club, organization_id: org, status: "active" }],
      }),
      getAccess: async () => ({}), config: () => [],
      read: async (key, organizationId) => {
        expect(organizationId).toBe(org);
        expect(key).toContain(teamId);
        return { ok: true, entry: store.entry };
      },
    });
    if (ctx) ctx.deps.readRows = async (table, params) => {
      if (table === "platform_memberships") {
        expect(params).toMatchObject({ organization_id: "eq." + org, status: "eq.active",
          relationship: "eq.staff", deleted_at: "is.null" });
        expect(params.or).toContain(teamId);
      }
      if (table === "performance_player_accounts" && store.badLinks) return { ok: true, rows: [], data: null };
      return { ok: true, rows: tables[table].filter(row => !params.user_id || params.user_id.includes(row.user_id)) };
    };
    return ctx;
  }
  async function request({ account = owner, query = "teamId=team-ncc-first", body, method = body ? "POST" : "GET" } = {}) {
    const handler = createHandler({ readActor: async () => account, context,
      async write(entry, revision) {
        if (store.race || revision !== (store.entry?.revision || 0)) return { ok: false, status: 409 };
        store.writes++;
        store.entry = entry;
        return { ok: true, entry };
      },
    });
    const res = { headers: {}, setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      end(value) { this.data = value && JSON.parse(value); } };
    await handler({ method, url: "/api/reflection-readers?" + query, headers: { "content-type": "application/json" }, body }, res);
    expect(res.headers["cache-control"]).toContain("no-store");
    return res;
  }
  return { context, request, store };
}

test("Only the verified owner with active team access can list or change readers", async () => {
  const { request, store } = fixture();
  expect((await request({ account: null })).statusCode).toBe(401);
  for (const account of [admin, coach, { ...owner, playerOnly: true }, { ...owner, appMetadataRole: "" },
    { ...owner, status: "paused" }, { ...owner, canPreviewWorkspaces: false }]) {
    expect((await request({ account })).statusCode).toBe(403);
    expect((await request({ account, body: select([account.id]) })).statusCode).toBe(403);
  }
  expect((await request({ method: "DELETE" })).statusCode).toBe(405);
  expect((await request({ query: "teamId=" + id(15) })).statusCode).toBe(403);
  expect((await request({ query: "teamId=x&teamId=y" })).statusCode).toBe(400);
  expect(store.writes).toBe(0);
});

test("Directory limits names and choices to active staff covering the selected team", async () => {
  const { request, context, store } = fixture();
  expect((await request()).data).toEqual({
    ok: true, teamId, teamName: "Team A", userId: owner.id, revision: 0, readerIds: [],
    candidates: [{ id: coach.id, name: "Alex Patel", role: "coach" },
      { id: admin.id, name: "Ben", role: "admin" }, { id: id(23), name: "Carol", role: "medical" }],
  });
  const labels = await namesForCoaches(await context(owner), [owner.id, coach.id, id(5), id(6), id(20)]);
  expect(labels).toEqual(new Map([[owner.id, "Owner"], [coach.id, "Alex Patel"]]));
  for (const body of [select([owner.id]), select([id(4)]), select([id(5)]), select([id(6)]), select([id(7)]),
    select([id(21)]), select([coach.id, coach.id]), { ...select(), teamId: id(15) }, { ...select(), role: "admin" }]) {
    expect((await request({ body })).statusCode).toBe(400);
  }
  expect(store.writes).toBe(0);
});

test("Owner access is implicit, selected readers are read-only and revocation takes effect on the next request", async () => {
  const { context, request, store } = fixture();
  const allowed = async account => canReadCoaches(await context(account));
  expect(await allowed(owner)).toBe(true);
  expect(await allowed(admin)).toBe(false);
  expect(await allowed(coach)).toBe(false);
  const body = select([coach.id, admin.id]);
  const saved = await request({ body });
  expect(saved.data).toMatchObject({ ok: true, revision: 1, readerIds: body.readerIds });
  expect(store.entry).toMatchObject({ organizationId: org, updatedBy: owner.id, revision: 1 });
  expect(store.entry.value).not.toContain("Alex");
  expect(await allowed(coach)).toBe(true);
  expect(await allowed(admin)).toBe(true);
  expect((await request({ account: admin, body: select([], 1) })).statusCode).toBe(403);
  expect((await request({ body: select([]) })).statusCode).toBe(409);
  store.race = true;
  expect((await request({ body: select([], 1) })).statusCode).toBe(409);
  store.race = false;
  expect((await request({ body: select([], 1) })).data).toMatchObject({ revision: 2, readerIds: [] });
  expect(await allowed(coach)).toBe(false);
  expect(await allowed(admin)).toBe(false);
  expect(await allowed(owner)).toBe(true);
});

test("A changed identity, membership, link, owner or invalid grant cannot expose another coach’s history", async () => {
  for (const change of [
    s => { s.members[1].id = id(44); }, s => { s.members[1].updated_at = "2026-12-02T00:00:00+00:00"; },
    s => { s.members[1].status = "paused"; }, s => { s.members[1].team_id = id(15); },
    s => { s.profiles[1].first_name = s.profiles[1].last_name = ""; },
    s => { s.players.push({ user_id: coach.id }); }, s => { s.badLinks = true; },
    s => { s.entry.organizationId = id(17); }, s => { s.entry.updatedBy = admin.id; },
    s => { s.entry.value = "invalid"; }, s => { s.entry.removed = true; },
  ]) {
    const { context, request, store } = fixture();
    expect((await request({ body: select() })).statusCode).toBe(200);
    change(store);
    expect(await canReadCoaches(await context(coach))).toBe(false);
  }
});
