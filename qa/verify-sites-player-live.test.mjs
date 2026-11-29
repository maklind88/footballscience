import assert from "node:assert/strict";
import test from "node:test";
import { cleanupSql, makeFixtures, runPlayerSmoke, seedSql, verifyExecution } from "../scripts/verify-sites-player-live.mjs";

const marker = "a1".repeat(12);
const week = "2026-11-23";
const adminId = "762d2208-c3ca-431c-beee-34ac20ec55d4";
const fixtureIds = ["9e955510-8e78-4b31-bfd4-36523986e204", "1701c248-220d-4d51-9328-2565c29895c2"];
const fixtures = makeFixtures(marker).map((fixture, index) => ({ ...fixture, id: fixtureIds[index] }));
const staffEnv = { LIVE_QA_USERNAME: "fixtures@example.test", LIVE_QA_PASSWORD: "fixture-secret" };
const expectedSha = "a".repeat(40);
const executionEnv = {
  GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: "maklind88/footballscience",
  GITHUB_REF: "refs/heads/main", RUNNER_ENVIRONMENT: "github-hosted", RUNNER_OS: "Linux",
  GITHUB_SHA: expectedSha, PLAYER_QA_EXPECTED_SHA: expectedSha, PLAYER_QA_CONFIRM: "SITES_PLAYER_SMOKE_ONLY",
  SUPABASE_PROJECT_REF: "bustidorxevacosqhkcz", SUPABASE_DB_POOLER_HOST: "aws-1-us-east-1.pooler.supabase.com",
  SUPABASE_DB_PASSWORD: "in-memory-test", ...staffEnv,
};

test("the production runner rejects drifted branch, SHA, credentials, or Supabase target", () => {
  assert.doesNotThrow(() => verifyExecution(executionEnv));
  for (const change of [
    { GITHUB_REF: "refs/heads/player" }, { PLAYER_QA_EXPECTED_SHA: "b".repeat(40) },
    { GITHUB_EVENT_NAME: "push" }, { GITHUB_REPOSITORY: "test-owner/footballscience" },
    { SUPABASE_PROJECT_REF: "pokrksgempkuraueglpu" }, { SUPABASE_DB_PASSWORD: "" },
    { SUPABASE_DB_POOLER_HOST: "test.example.invalid" },
  ]) {
    assert.throws(() => verifyExecution({ ...executionEnv, ...change }));
  }
});

test("fixture SQL targets only two confirmed synthetic guests and their expiring RPE rows", () => {
  assert.throws(() => makeFixtures("synthetic-choice-no"));
  assert.throws(() => seedSql(adminId, [fixtures[0], fixtures[0]], week));
  assert.throws(() => seedSql(adminId, [{ ...fixtures[0], email: "bad'input@example.test" }, fixtures[1]], week));
  const seed = seedSql(adminId, fixtures, week);
  assert.match(seed, /SELECT \* INTO STRICT courage/);
  assert.match(seed, /demo_until\)[\s\S]*interval '20 minutes'/);
  assert.match(seed, /'team-north-carolina-courage'/);
  assert.match(seed, /performance_eligible_account/);
  assert.equal(seed.match(/IF affected <> 2/g)?.length, 2);
  const cleanup = cleanupSql(adminId, fixtures, week);
  for (const fixture of fixtures) {
    assert.ok(seed.includes(fixture.id) && cleanup.includes(fixture.id));
    assert.ok(seed.includes(fixture.email) && cleanup.includes(fixture.email));
  }
  assert.match(cleanup, /account\.demo_until IS NOT NULL/);
  assert.match(cleanup, /rpe\.activity_id = 'performance-qa-session'/);
  assert.match(cleanup, /rpe\.issued_by = /);
  assert.doesNotMatch(cleanup, /DELETE FROM auth\.users/i);
});

function mockProduction({ omitSchema = false, failSecondCreate = false, failDelete = false, crossPlayer = false } = {}) {
  const created = new Map(), ratings = new Map(), deleted = [];
  let seeded = false;
  let cleanup = false;
  const rejected = [];
  const accepted = [];
  const recipient = (token) => {
    const index = token === "fixture-a-token" ? 0 : token === "fixture-b-token" ? 1 : -1;
    assert.notEqual(index, -1);
    return fixtures[index];
  };
  const http = async (path, { token, method = "GET", body } = {}) => {
    if (path === "/api/client-config") return { status: 200, payload: { session: { access_token: "fixture-admin-token" } } };
    if (path === "/api/admin-users?me=1") {
      const user = token === "fixture-admin-token"
        ? { id: adminId, role: "admin", status: "active" } : { ...recipient(token), playerOnly: true };
      return { status: 200, payload: { user } };
    }
    if (path === "/api/admin-users" && method === "POST") {
      const fixture = fixtures[created.size];
      assert.equal(body.email, fixture.email);
      assert.equal(body.role, "guest");
      assert.ok(body.password.length >= 24);
      if (failSecondCreate && created.size === 1) return { status: 503 };
      created.set(fixture.id, { id: fixture.id, email: fixture.email });
      return { status: 201, payload: { user: fixture } };
    }
    if (path.startsWith("/api/admin-users?id=") && method === "DELETE") {
      assert.equal(token, "fixture-admin-token");
      const id = new URL(path, "https://footballscience.xyz").searchParams.get("id");
      if (failDelete) return { status: 503, payload: { ok: false } };
      assert.ok(created.delete(id));
      deleted.push(id);
      return { status: 200, payload: { ok: true } };
    }
    if (path === "/api/app-state") {
      recipient(token);
      return { status: 403, payload: { reason: "Use Player Profile to access your account." } };
    }
    assert.ok(path.startsWith("/api/player-app?"));
    const reply = (status, payload) => ({ playerContract: true, status, payload });
    if (path.endsWith("operation=session")) {
      assert.equal(seeded, true);
      return reply(200, { session: { access_token: body.email === fixtures[0].email ? "fixture-a-token" : "fixture-b-token" } });
    }
    if (!token) return reply(401);
    if (token === "fixture-admin-token") return reply(403);
    const fixture = recipient(token);
    if (method === "POST") {
      const { rating } = body;
      if (rating < 1 || rating > 10) {
        rejected.push(rating);
        return reply(400);
      }
      ratings.set(fixture.id, rating);
      accepted.push(rating);
      return reply(200, { ok: true, rating });
    }
    const profile = crossPlayer ? fixtures.find(({ id }) => id !== fixture.id) : fixture;
    return reply(200, { ok: true, week, demo: true, profile, development: null, gps: [], wellness: [],
      rpe: [{ activityId: "performance-qa-session", date: week, rating: ratings.get(fixture.id) ?? null }] });
  };
  const sql = (query) => {
    if (query.includes("'singleTeam'")) return { singleTeam: true, staffAdmin: true, playerSchema: !omitSchema, freshAccounts: true, week };
    if (query.includes("INSERT INTO public.performance_player_accounts")) {
      assert.equal(created.size, 2);
      seeded = true;
      return null;
    }
    if (query.includes("'answeredBySelf'")) return [...ratings].map(([id, rating]) => ({ id, rating, answeredBySelf: true }));
    if (query.includes("DELETE FROM public.performance_rpe_checkins")) {
      cleanup = true;
      return [...created.values()];
    }
    if (query.includes("SELECT count(*) FROM")) return created.size;
    assert.fail("Unexpected database query");
  };
  return { options: { env: staffEnv, marker, http, sql }, created, accepted, rejected, deleted, cleanup: () => cleanup };
}

test("the smoke proves distinct own-data ratings, denies staff access, and cleans both accounts", async () => {
  const mock = mockProduction();
  await runPlayerSmoke(mock.options);
  assert.deepEqual(mock.accepted, [1, 10]);
  assert.deepEqual(mock.rejected, [0, 11, 0, 11]);
  assert.deepEqual(mock.deleted, fixtureIds);
  assert.equal(mock.created.size, 0);
});

test("no identities are created when the production profile migration is absent", async () => {
  const mock = mockProduction({ omitSchema: true });
  await assert.rejects(runPlayerSmoke(mock.options), /migration/);
  assert.equal(mock.created.size, 0);
  assert.equal(mock.cleanup(), false);
});

test("partial creation still cleans the single owned identity and reports a failed smoke", async () => {
  const mock = mockProduction({ failSecondCreate: true });
  await assert.rejects(runPlayerSmoke(mock.options), /could not be created safely/);
  assert.deepEqual(mock.deleted, fixtureIds.slice(0, 1));
});

test("failed Auth cleanup prevents a passing smoke", async () => {
  const mock = mockProduction({ failDelete: true });
  await assert.rejects(runPlayerSmoke(mock.options), /cleanup could not be verified/);
  assert.equal(mock.cleanup(), true);
});

test("a profile belonging to the other player fails before a response and still cleans both accounts", async () => {
  const mock = mockProduction({ crossPlayer: true });
  await assert.rejects(runPlayerSmoke(mock.options), /incorrect profile/);
  assert.deepEqual(mock.accepted, []);
  assert.deepEqual(mock.deleted, fixtureIds);
});
