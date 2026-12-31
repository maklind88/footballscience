import { test, expect } from "@playwright/test";
import { createHandler, collect } from "../api/home-notices.js";
import { staffContext } from "../api/_lib/home-staff-context.js";
import { createPlatformActorScopePayload } from "../api/_lib/platform-identity.js";

const id = "7f647ad1-4d87-412c-8938-29fced662f61";
const teamId = "bb218f08-c983-4ba6-aa30-be7269718f21";
const clubId = "935bd2fc-c199-43a3-8148-af046dbfcabc";
const organizationId = "6ebfc8b5-e105-4e7e-a02d-7e9a1b7f5faf";
const date = "2027-01-21";
const stamp = Date.parse("2027-01-22T01:05:00.000Z");
const source = { type: "approved", teamId, organizationId, timeZone: "America/New_York" };
const agenda = { entries: [], remainingMs: 85000, timeZone: source.timeZone };
const actor = role => ({ role, id, status: "active" });
const denied = async () => { throw new Error("Private data unavailable"); };
const revision = expect.stringMatching(/^[a-f0-9]{64}$/);

// Use the real identity projector and workspace defaults. Only persistence and
// authenticated external sources are replaced by local fixtures.
function scope(role) {
  return createPlatformActorScopePayload(actor(role), { id, app_metadata: { role, status: "active" } }, {
    memberships: [{ organization_id: organizationId, club_id: clubId, team_id: teamId,
      role, status: "active", scope: "team", relationship: "staff" }],
    profile: { user_id: id, primary_team_id: teamId, primary_organization_id: organizationId,
      primary_club_id: clubId, status: "active" },
    teams: [{ id: teamId, organization_id: organizationId, club_id: clubId, status: "active",
      legacy_team_id: "team-north-carolina-courage" }],
    organizations: [{ id: organizationId, status: "active" }],
    clubs: [{ id: clubId, organization_id: organizationId, status: "active" }],
  });
}

function context(role, options = {}, selected = teamId) {
  return staffContext(actor(role), selected, {
    readScope: async () => scope(role), now: () => stamp, config: () => [source],
    loadAgenda: async () => agenda, resolve: async () => ({ teamId, organizationId, actor: actor(role) }),
    read: async (key, org) => {
      const value = key === "football-schedule-v1"
        ? { events: [{ date, type: "training", title: "NCC Training", time: "11:00–12:30" }] }
        : { workspaceAccess: {} };
      return { ok: true, entry: { key, organizationId: org, value: JSON.stringify(value) } };
    },
    ...options,
  });
}

test("Staff context resolves only a single active team and the paired approved agenda in its local time", async () => {
  const seen = [];
  const ctx = await context("medical", {
    config: () => [{ ...source, teamId: id }, { ...source, organizationId: id }, { ...source, type: undefined }, source],
    loadAgenda: async paired => { seen.push(paired); return agenda; },
  }, "team-ncc-first");
  expect(ctx).toMatchObject({ team: { id: teamId, organizationId }, date, role: "medical", agenda });
  expect(seen).toEqual([source]);
  const other = scope("medical");
  other.actor.profile.primaryTeamId = id;
  const hidden = await context("medical", { readScope: async () => other, loadAgenda: denied });
  expect(hidden?.agenda).toBeUndefined();
  expect(hidden?.agendaUnavailable).toBeFalsy();
  const invalid = await context("medical", { config: () => { throw new Error("Missing calendar settings"); } });
  expect(invalid).toMatchObject({ role: "medical", date, agendaUnavailable: true });
  expect(await context("medical", {}, id)).toBeNull();
  const ambiguous = scope("medical");
  ambiguous.scope.teams.push({ ...ambiguous.scope.teams[0] });
  expect(await context("medical", { readScope: async () => ambiguous })).toBeNull();
});

test("IDP notice readers share a lazy Squad snapshot only within the same authenticated request", async () => {
  const calls = [];
  const readRoster = async (_, options) => { calls.push(options); return [{ id: calls.length }]; };
  const first = await context("coach", { readRoster });
  const second = await context("coach", { readRoster });
  expect(calls).toHaveLength(0);
  const reads = await Promise.all([first.deps.readIdpRoster(), first.deps.readIdpRoster(), second.deps.readIdpRoster()]);
  expect(reads).toEqual([[{ id: 1 }], [{ id: 1 }], [{ id: 2 }]]);
  expect(calls).toEqual([{ squadOnly: true }, { squadOnly: true }]);
});

test("Revoked, role-mismatched, player and cross-tenant accounts cannot start reading staff data", async () => {
  for (const mutate of [
    p => { p.actor.id = teamId; }, p => { p.actor.bootstrapRole = "coach"; },
    p => { p.actor.profile.userId = teamId; }, p => { p.actor.profile.status = "suspended"; },
    p => { p.scope.organizations[0].status = "inactive"; }, p => { p.scope.clubs[0].organizationId = id; },
    p => { p.scope.teams[0].status = "inactive"; }, p => { p.scope.memberships[0].role = "medical"; },
    p => { p.scope.memberships[0].relationship = "player"; }, p => { p.scope.memberships[0].organizationId = id; },
    p => { p.scope.memberships[0].status = "revoked"; },
  ]) {
    const platform = scope("performance");
    mutate(platform);
    expect(await context("performance", { readScope: async () => platform, getAccess: denied })).toBeNull();
  }
  for (const account of [actor("guest"), { ...actor("coach"), playerOnly: true }, { ...actor("medical"), status: "inactive" }]) {
    expect(await staffContext(account, teamId, { readScope: denied })).toBeNull();
  }
});

test("Only the selected staff audience and authorized notice fields survive projection", async () => {
  const kinds = {
    coach: ["reflections", "idp-reviews", "availability"],
    medical: ["body-medical", "medical-followup", "rtp-review"],
    performance: ["body-performance", "rpe-missing", "session-load", "wellness-complete", "participation"],
  };
  const mixed = [...Object.values(kinds).flat(), "training", "match"].map(kind => ({
    kind, count: 1, playerName: "Private", note: "Private", bodyReport: "Private", value: 9,
  }));
  for (const role of ["coach", "admin", "medical", "performance", "analyst"]) {
    const ctx = await context(role);
    const audience = role === "admin" ? "coach" : role;
    const calls = [];
    const sources = {
      coach: async () => { calls.push("coach"); return mixed; },
      health: async () => { calls.push("health"); return mixed; },
      access: async () => false, completed: denied, training: denied,
      schedule: async () => [{ kind: "schedule-change", title: "Briefing", start: "12:00", previous: "11:30" }],
    };
    const feed = await collect(ctx, sources);
    expect(feed).toMatchObject({ partial: false, canReflect: false });
    expect(feed.notices.map(row => row.kind)).toEqual(["schedule-change", ...(kinds[audience] || [])]);
    expect(calls).toEqual(audience === "coach" ? ["coach"] : audience === "analyst" ? [] : ["health"]);
    expect(JSON.stringify(feed)).not.toContain("Private");
    expect(feed.notices.filter(n => n.value)).toHaveLength(role === "performance" ? 1 : 0);
    for (const notice of feed.notices) expect(notice).toMatchObject({ date, revision });
  }
});

test("Leadership notice counts active players returned by the assignment check only", async () => {
  const ctx = await context("performance");
  ctx.platform.actor.profile.title = "Head of Leadership";
  const sources = { health: async () => [], schedule: async () => [] };
  ctx.deps.rpc = async (name, args) => {
    expect(name).toBe("pending_idp_leadership_players");
    expect(args).toEqual({ p_actor_id: id, p_team_id: teamId, p_organization_id: organizationId });
    return ["a", "a", "b", "unknown"];
  };
  ctx.deps.readIdpRoster = async () => [{ id: "a" }, { id: "b", archived: true }, { id: "c" }];
  expect(await collect(ctx, sources)).toMatchObject({
    partial: false, notices: [{ kind: "leadership", count: 1 }],
  });
  ctx.deps.rpc = async () => [];
  expect((await collect(ctx, sources)).notices).toEqual([]);
});

test("A failed agenda cannot suppress an outstanding training review, and completion removes it", async () => {
  const ctx = await context("coach", { loadAgenda: denied });
  ctx.deps.checkCoach = async () => ({ ok: false, status: 403 });
  const completed = new Set();
  const personal = new Set();
  const sources = { coach: async () => [], schedule: denied, completed: async () => completed, personal: async () => personal };
  const pending = await collect(ctx, sources);
  expect(pending).toMatchObject({ canReflect: true, partial: true,
    notices: [{ kind: "training-review", date, start: "11:00", end: "12:30", revision }] });
  expect(await collect(ctx, sources)).toEqual(pending);
  completed.add(date);
  expect((await collect(ctx, sources)).notices).toMatchObject([{ teamPending: false, personalPending: true }]);
  personal.add(date);
  expect((await collect(ctx, sources)).notices).toEqual([]);
});

test("Player Board notices require IDP, Squad and Schedule and contain no exercise or personal details", async () => {
  const notice = { kind: "idp-training", date, playerId: "one", time: "17:30", title: "Private", activityId: "private" };
  const sources = {
    coach: () => [notice, { ...notice, playerId: "" }, { ...notice, date: "2027-02-31" }],
    schedule: () => [], access: () => false,
  };
  const ctx = await context("coach");
  expect((await collect(ctx, sources)).notices).toEqual([
    { kind: notice.kind, date, playerId: "one", time: "17:30", revision },
  ]);
  for (const hidden of ["idp", "player-profiles", "schedule"]) {
    expect((await collect({ ...ctx, canView: key => key !== hidden }, sources)).notices).toEqual([]);
  }
  expect((await collect(await context("admin"), sources)).notices).toHaveLength(1);
});

test("Hidden workspaces withhold private links and disallow reads from their role-specific source", async () => {
  const ctx = await context("coach", { config: () => [] });
  const results = await collect({ ...ctx, canView: module => module === "idp" }, {
    coach: async (_, deps) => {
      expect(deps.includeFeedbackLinks).toBe(false);
      expect(await deps.participation()).toBeNull();
      return [{ kind: "reflections", count: 1, playerIds: ["private"] }, { kind: "availability", count: 1 }];
    },
    access: denied, training: denied, schedule: denied,
  });
  expect(results).toEqual({ partial: false, canReflect: false, notices: [{ kind: "reflections", count: 1, date, revision }] });
  for (const role of ["medical", "performance"]) {
    const hidden = await context(role, { getAccess: async () => ({}), loadAgenda: denied });
    expect(await collect(hidden, { health: denied, schedule: denied })).toEqual({ partial: false, canReflect: false, notices: [] });
  }
});

async function request(options = {}, query = "teamId=" + teamId, method = "GET") {
  const handler = createHandler({
    readActor: async () => actor("medical"), context: (account, selected) => context(account.role, {}, selected), ...options,
  });
  const res = { headers: {}, setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value) { this.data = value && JSON.parse(value); } };
  await handler({ url: "/api/home-notices?" + query, method, headers: {} }, res);
  expect(res.headers["cache-control"]).toContain("no-store");
  return res;
}

test("A coach's open Home refreshes at training end, accounting for the time spent reading sources", async () => {
  const end = Date.parse(date + "T12:30:00-05:00");
  const poll = (started, sent) => request({
    readActor: async () => actor("coach"), readers: async () => false, now: () => sent,
    context: async () => {
      const ctx = await context("coach", { now: () => started });
      ctx.deps.checkCoach = async () => ({ ok: false, status: 403 });
      return ctx;
    },
    sources: { schedule: () => [], coach: () => [], completed: () => new Set(), personal: () => new Set() },
  });
  const before = await poll(end - 3000, end - 1500);
  expect(before.data).toMatchObject({ notices: [], canReflect: true, trainingRefreshMs: 1500, partial: false });
  expect((await poll(end - 10, end + 100)).data.trainingRefreshMs).toBe(250);
  const finished = await poll(end, end + 100);
  expect(finished.data.notices).toMatchObject([{ kind: "training-review", date, personalPending: true, teamPending: false }]);
  expect(finished.data.trainingRefreshMs).toBeUndefined();
});

test("Home notices require an authenticated staff GET scoped to exactly one team", async () => {
  expect((await request({ readActor: denied }, "", "POST")).statusCode).toBe(405);
  expect((await request({ readActor: async () => null })).statusCode).toBe(401);
  expect((await request({ readActor: async () => ({ ...actor("coach"), playerOnly: true }) })).statusCode).toBe(403);
  expect((await request({}, "teamId=" + id)).statusCode).toBe(403);
  for (const query of ["", "teamId=", "teamId=x&teamId=y", "teamId=x&role=medical", "teamId=x&date=" + date]) {
    expect((await request({ context: denied }, query)).statusCode).toBe(400);
  }
  const failure = await request({ context: denied });
  expect(failure.statusCode).toBe(503);
  expect(JSON.stringify(failure.data)).not.toContain("Private");
});

test("One unavailable source keeps the verified notices, scoped identity and short refresh interval", async () => {
  const res = await request({
    context: async () => ({ ...await context("medical"), now: Date.now() }),
    sources: { schedule: denied, health: async () => [{ kind: "body-medical", count: 2, playerName: "Private" }] },
  });
  expect(res.statusCode).toBe(200);
  expect(res.headers["cache-control"]).toContain("private");
  expect(res.data).toMatchObject({ ok: true, role: "medical", userId: id, teamId, today: date, partial: true,
    notices: [{ kind: "body-medical", count: 2, revision }] });
  expect(JSON.stringify(res.data)).not.toContain("Private");
  expect(res.data.refreshMs).toBeGreaterThan(0);
  expect(res.data.refreshMs).toBeLessThanOrEqual(agenda.remainingMs);
});

test("An agenda expiring during source reads withholds calendar details without losing the medical queue", async () => {
  const res = await request({
    context: async () => ({ ...await context("medical"), now: Date.now() - agenda.remainingMs - 1 }),
    sources: {
      schedule: async () => [{ kind: "schedule-change", title: "Expired", start: "13:00", previous: "12:30" }],
      health: async () => [{ kind: "body-medical", count: 1 }],
    },
  });
  expect(res.statusCode).toBe(200);
  expect(res.data).toMatchObject({ ok: true, partial: true, refreshMs: 0,
    notices: [{ kind: "body-medical", count: 1, date, revision }] });
  expect(JSON.stringify(res.data)).not.toContain("Expired");
});
