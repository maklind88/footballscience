import { spawnSync } from "node:child_process";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { caFingerprint, productionPooler, productionRef } from "./lib/data-content-recovery-plan.mjs";

const staffOrigin = "https://footballscience.xyz";
const playerApi = "/api/player-app";
const adminApi = "/api/admin-users";
const activityId = "performance-qa-session";
const psqlPath = "/usr/bin/psql";
const caPath = fileURLToPath(new URL("./certs/supabase-prod-ca-2021.crt", import.meta.url));
const firstName = "Player";
const lastName = "QA";
const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const approvedPaths = new Set(["/api/client-config", adminApi, playerApi, "/api/app-state"]);
const authFailure = "Production staff QA sign-in or admin identity verification failed.";
const fixtureFailure = "The synthetic Courage account could not be created safely.";
const cleanupFailure = "Synthetic Courage cleanup could not be verified. Review the QA run before retrying.";
const teamScope = `
  SELECT team.id, team.organization_id
  FROM public.platform_teams AS team
  JOIN public.platform_organizations AS org ON org.id = team.organization_id
  WHERE team.metadata ->> 'legacyTeamId' = 'team-north-carolina-courage'
    AND org.metadata ->> 'legacyOrganization' = 'football-science-live'
    AND team.status = 'active' AND team.deleted_at IS NULL
    AND org.status = 'active' AND org.deleted_at IS NULL`;

class ProofError extends Error {}

function requireProof(condition, message) {
  if (!condition) throw new ProofError(message);
}

export function verifyExecution(env) {
  requireProof(env.GITHUB_ACTIONS === "true" && env.GITHUB_EVENT_NAME === "workflow_dispatch"
    && env.GITHUB_REPOSITORY === "maklind88/footballscience" && env.GITHUB_REF === "refs/heads/main"
    && env.RUNNER_ENVIRONMENT === "github-hosted" && env.RUNNER_OS === "Linux"
    && /^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? "") && env.PLAYER_QA_EXPECTED_SHA === env.GITHUB_SHA
    && env.PLAYER_QA_CONFIRM === "SITES_PLAYER_SMOKE_ONLY",
  "Execution requires the reviewed main SHA and explicit confirmation on a GitHub-hosted Linux runner.");
  requireProof(env.SUPABASE_PROJECT_REF === productionRef && env.SUPABASE_DB_POOLER_HOST === productionPooler,
    "Production Courage database identity could not be verified.");
  requireProof(env.LIVE_QA_USERNAME && env.LIVE_QA_PASSWORD && env.SUPABASE_DB_PASSWORD
    && !/[\r\n\0]/.test(env.SUPABASE_DB_PASSWORD), "Production QA configuration is missing or invalid.");
}

export function makeFixtures(marker) {
  requireProof(/^[a-f0-9]{24}$/.test(marker), "Invalid synthetic QA marker.");
  return [1, 2].map((number) => {
    const username = `fs-player-qa-${marker}-${number}`;
    return { username, email: `${username}@footballscience.xyz`, firstName, lastName, role: "guest", status: "active" };
  });
}

function sqlText(value) {
  requireProof(typeof value === "string" && /^[a-zA-Z0-9+_.@-]{1,254}$/.test(value), "Unsafe QA query identity.");
  return `'${value}'`;
}

function sqlId(value) {
  requireProof(uuidPattern.test(value), "Invalid QA Auth ID.");
  return `${sqlText(value)}::uuid`;
}

function identitySpec(accounts) {
  return accounts.map(({ id, email, username }) => `(${id ? sqlId(id) : "NULL::uuid"}, ${sqlText(email)}, ${sqlText(username)})`).join(", ");
}

function ownedAccounts(accounts) {
  return `
    SELECT auth.id, auth.email
    FROM auth.users AS auth
    JOIN (VALUES ${identitySpec(accounts)}) AS expected(id, email, username)
      ON auth.email = expected.email AND (expected.id IS NULL OR auth.id = expected.id)
    WHERE auth.raw_user_meta_data ->> 'username' = expected.username
      AND auth.raw_user_meta_data ->> 'firstName' = 'Player'
      AND auth.raw_user_meta_data ->> 'lastName' = 'QA'
      AND auth.raw_app_meta_data ->> 'role' = 'guest'
      AND auth.created_at >= now() - interval '1 hour'`;
}

function readinessSql(adminId, accounts) {
  return `SELECT json_build_object(
    'singleTeam', (SELECT count(*) = 1 FROM (${teamScope}) AS courage),
    'staffAdmin', EXISTS (
      SELECT 1 FROM auth.users WHERE id = ${sqlId(adminId)}
        AND raw_app_meta_data ->> 'role' = 'admin'
        AND coalesce(raw_app_meta_data ->> 'status', 'active') = 'active'
        AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until <= now())
    ),
    'playerSchema', to_regprocedure('public.read_courage_player_profile_modules(uuid,date)') IS NOT NULL
      AND to_regprocedure('public.read_performance_player_portal(uuid,date)') IS NOT NULL
      AND to_regprocedure('public.submit_performance_rpe(uuid,text,date,smallint)') IS NOT NULL,
    'freshAccounts', NOT EXISTS (
      SELECT 1 FROM auth.users WHERE email IN (${accounts.map(({ email }) => sqlText(email)).join(", ")})
    ),
    'week', (date_trunc('week', now() AT TIME ZONE 'America/New_York')::date)::text
  );`;
}

export function seedSql(adminId, accounts, week) {
  requireProof(accounts.length === 2 && accounts.every(({ id }) => uuidPattern.test(id))
    && new Set(accounts.map(({ id }) => id)).size === 2 && datePattern.test(week), "Invalid synthetic Courage scope.");
  return `BEGIN;
DO $qa$
DECLARE
  courage record;
  affected integer;
BEGIN
  SELECT * INTO STRICT courage FROM (${teamScope}) AS scope;
  INSERT INTO public.performance_player_accounts
    (organization_id, team_id, player_id, user_id, linked_by, demo_until)
  SELECT courage.organization_id, courage.id, 'performance-qa-' || owned.id::text, owned.id,
    ${sqlId(adminId)}, now() + interval '20 minutes'
  FROM (${ownedAccounts(accounts)}) AS owned
  WHERE app_private.performance_eligible_account(owned.id);
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 2 THEN RAISE EXCEPTION 'QA binding count mismatch'; END IF;
  INSERT INTO public.performance_rpe_checkins
    (organization_id, team_id, player_id, activity_id, activity_date, issued_by)
  SELECT courage.organization_id, courage.id, 'performance-qa-' || owned.id::text,
    '${activityId}', ${sqlText(week)}::date, ${sqlId(adminId)}
  FROM (${ownedAccounts(accounts)}) AS owned;
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 2 THEN RAISE EXCEPTION 'QA fixture count mismatch'; END IF;
END;
$qa$;
COMMIT;`;
}

function fixtureRows(adminId, accounts, week) {
  return `
    FROM public.performance_rpe_checkins AS rpe
    JOIN public.performance_player_accounts AS account USING (organization_id, team_id, player_id)
    JOIN (${ownedAccounts(accounts)}) AS owned ON account.user_id = owned.id
    WHERE account.demo_until IS NOT NULL AND account.player_id = 'performance-qa-' || owned.id::text
      AND account.linked_by = ${sqlId(adminId)}
      AND rpe.activity_id = '${activityId}' AND rpe.activity_date = ${sqlText(week)}::date
      AND rpe.issued_by = ${sqlId(adminId)}`;
}

function savedRatingsSql(adminId, accounts, week) {
  return `SELECT coalesce(json_agg(json_build_object(
    'id', owned.id, 'rating', rpe.rating, 'answeredBySelf', rpe.answered_by = owned.id
  )), '[]') ${fixtureRows(adminId, accounts, week)};`;
}

export function cleanupSql(adminId, accounts, week) {
  return `BEGIN;
DELETE FROM public.performance_rpe_checkins
WHERE (organization_id, team_id, player_id, activity_id)
  IN (SELECT rpe.organization_id, rpe.team_id, rpe.player_id, rpe.activity_id
      ${fixtureRows(adminId, accounts, week)});
UPDATE public.performance_player_accounts AS account
SET revoked_at = now(), revoked_by = ${sqlId(adminId)}
FROM (${ownedAccounts(accounts)}) AS owned
WHERE account.user_id = owned.id AND account.player_id = 'performance-qa-' || owned.id::text
  AND account.linked_by = ${sqlId(adminId)} AND account.demo_until IS NOT NULL AND account.revoked_at IS NULL;
COMMIT;
SELECT coalesce(json_agg(json_build_object('id', owned.id, 'email', owned.email)), '[]')
FROM (${ownedAccounts(accounts)}) AS owned;`;
}

function countOwnedSql(accounts) {
  return `SELECT count(*) FROM (${ownedAccounts(accounts)}) AS owned;`;
}

function runPsql(sql, env) {
  const child = spawnSync(psqlPath, ["--no-psqlrc", "--no-password", "--set=ON_ERROR_STOP=1", "--quiet", "--tuples-only", "--no-align"], {
    encoding: "utf8", input: sql, timeout: 20_000, maxBuffer: 32_768,
    env: {
      PGHOST: productionPooler, PGPORT: "5432", PGUSER: `postgres.${productionRef}`, PGDATABASE: "postgres",
      PGPASSWORD: env.SUPABASE_DB_PASSWORD, PGSSLMODE: "verify-full", PGSSLROOTCERT: caPath,
      PGAPPNAME: "footballscience-sites-player-smoke", PGCONNECT_TIMEOUT: "10",
      PGOPTIONS: "-c statement_timeout=5000 -c lock_timeout=2000",
    },
  });
  requireProof(child.status === 0, "A scoped production database QA query failed.");
  return child.stdout.trim() ? JSON.parse(child.stdout.trim()) : null;
}

function requestUrl(path) {
  const url = new URL(path, staffOrigin);
  requireProof(url.origin === staffOrigin && approvedPaths.has(url.pathname), "An unexpected QA HTTP target was rejected.");
  return url;
}

async function request(path, { method = "GET", token, body } = {}) {
  const response = await fetch(requestUrl(path), {
    method, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(25_000),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: response.status, payload: await response.json().catch(() => null),
    playerContract: response.headers.get("X-Football-Science-Player-Api") === "1",
  };
}

function requirePlayerReply(response, status, message) {
  requireProof(response.playerContract && response.status === status, message);
}

function requireOwnProfile(response, account, week, rating) {
  requirePlayerReply(response, 200, "The scoped player profile request failed.");
  const { payload } = response;
  const entries = payload?.rpe;
  requireProof(payload?.ok === true && payload.demo === true && payload.week === week
    && payload.profile?.id === account.id && payload.profile?.email === account.email
    && payload.development === null && Array.isArray(payload.gps) && payload.gps.length === 0
    && Array.isArray(payload.wellness) && payload.wellness.length === 0
    && Array.isArray(entries) && entries.length === 1 && entries[0].activityId === activityId
    && entries[0].date === week && entries[0].rating === rating, "A player received an incorrect profile or practice response.");
}

export async function runPlayerSmoke({ env, marker, http = request, sql = (input) => runPsql(input, env), interrupted = () => false }) {
  const accounts = makeFixtures(marker);
  const adminLogin = await http("/api/client-config", {
    method: "POST", body: { email: env.LIVE_QA_USERNAME, password: env.LIVE_QA_PASSWORD },
  });
  const adminToken = adminLogin.payload?.session?.access_token;
  requireProof(adminLogin.status === 200 && typeof adminToken === "string" && adminToken.length > 0, authFailure);
  const admin = await http(`${adminApi}?me=1`, { token: adminToken });
  const actor = admin.payload?.user;
  requireProof(admin.status === 200 && uuidPattern.test(actor?.id) && actor.role === "admin" && actor.status === "active"
    && actor.playerOnly !== true, authFailure);

  const readiness = sql(readinessSql(actor.id, accounts));
  requireProof(readiness?.singleTeam && readiness.staffAdmin && readiness.playerSchema && readiness.freshAccounts && datePattern.test(readiness.week),
    "The production Courage migration, exact team scope, or fresh QA identities could not be verified.");
  const { week } = readiness;
  const checkins = `${playerApi}?operation=checkins&view=profile&week=${week}`;
  requirePlayerReply(await http(checkins), 401, "The production player route did not reject an anonymous request.");
  requirePlayerReply(await http(checkins, { token: adminToken }), 403, "The production player route did not deny staff access.");
  requireProof(!interrupted(), "Player smoke interrupted before provisioning.");

  try {
    for (const account of accounts) {
      requireProof(!interrupted(), "Player smoke interrupted during provisioning.");
      account.password = `Aa1!${randomBytes(24).toString("base64url")}`;
      const created = await http(adminApi, { method: "POST", token: adminToken, body: account });
      const user = created.payload?.user;
      requireProof(created.status === 201 && uuidPattern.test(user?.id) && user.email === account.email
        && user.username === account.username && user.role === "guest" && user.status === "active", fixtureFailure);
      account.id = user.id;
    }
    sql(seedSql(actor.id, accounts, week));

    const sessions = [];
    for (const account of accounts) {
      requireProof(!interrupted(), "Player smoke interrupted before sign-in.");
      const signed = await http(`${playerApi}?operation=session`, {
        method: "POST", body: { email: account.email, password: account.password },
      });
      requirePlayerReply(signed, 200, "The synthetic player could not sign in.");
      const token = signed.payload?.session?.access_token;
      requireProof(typeof token === "string" && token.length > 0, "The synthetic player session is missing.");
      sessions.push({ account, token });
      const me = await http(`${adminApi}?me=1`, { token });
      requireProof(me.status === 200 && me.payload?.user?.id === account.id && me.payload.user.role === "guest"
        && me.payload.user.playerOnly === true, "The staff API did not recognize the bound player identity.");
      const blocked = await http("/api/app-state", { token });
      requireProof(blocked.status === 403 && blocked.payload?.reason === "Use Player Profile to access your account.",
        "The staff state API did not enforce the player-account boundary.");
      requireOwnProfile(await http(checkins, { token }), account, week, null);
    }

    for (const [index, { token, account }] of sessions.entries()) {
      requireProof(!interrupted(), "Player smoke interrupted before verification.");
      const rating = index === 0 ? 1 : 10;
      for (const invalid of [0, 11]) {
        const rejected = await http(checkins, { token, method: "POST", body: { activityId, week, rating: invalid } });
        requirePlayerReply(rejected, 400, "An invalid RPE rating was accepted.");
      }
      requireOwnProfile(await http(checkins, { token }), account, week, null);
      const answered = await http(checkins, { token, method: "POST", body: { activityId, week, rating } });
      requirePlayerReply(answered, 200, "The player's RPE response could not be saved.");
      requireProof(answered.payload?.ok === true && answered.payload.rating === rating, "The RPE save confirmation is incorrect.");
    }
    for (const [index, { token, account }] of sessions.entries()) {
      requireOwnProfile(await http(checkins, { token }), account, week, index === 0 ? 1 : 10);
    }
    const ratings = sql(savedRatingsSql(actor.id, accounts, week));
    requireProof(Array.isArray(ratings) && ratings.length === 2
      && accounts.every(({ id }, index) => ratings.some((entry) => entry.id === id && entry.answeredBySelf
        && entry.rating === (index === 0 ? 1 : 10))), "The database did not retain the two independent RPE answers.");
  } finally {
    try {
      const owned = sql(cleanupSql(actor.id, accounts, week));
      requireProof(Array.isArray(owned) && owned.length <= accounts.length
        && new Set(owned.map(({ id }) => id)).size === owned.length
        && new Set(owned.map(({ email }) => email)).size === owned.length
        && owned.every(({ id, email }) => uuidPattern.test(id) && accounts.some((account) =>
          account.email === email && (!account.id || account.id === id))), cleanupFailure);
      const results = await Promise.allSettled(owned.map(({ id }) => http(`${adminApi}?id=${id}`, { method: "DELETE", token: adminToken })));
      requireProof(results.every((result) => result.status === "fulfilled" && result.value.status === 200
        && result.value.payload?.ok === true) && sql(countOwnedSql(accounts)) === 0, cleanupFailure);
    } catch {
      throw new ProofError(cleanupFailure);
    }
  }
}

async function main() {
  let stopped = false;
  const stop = () => { stopped = true; };
  for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"]) process.on(signal, stop);
  try {
    requireProof(process.argv.length === 3 && process.argv[2] === "--execute", "Use the reviewed production player smoke workflow.");
    verifyExecution(process.env);
    const cert = new X509Certificate(readFileSync(caPath));
    requireProof(createHash("sha256").update(cert.raw).digest("hex") === caFingerprint, "The pinned database CA did not match.");
    await runPlayerSmoke({ env: process.env, marker: randomBytes(12).toString("hex"), interrupted: () => stopped });
    requireProof(!stopped, "Player smoke interrupted.");
    console.log("Production Courage player smoke passed, including synthetic fixture cleanup.");
  } catch (error) {
    // Errors from network clients or subprocesses may contain request details. Keep output fixed.
    console.error(error instanceof ProofError ? error.message : "Production Courage player smoke failed closed. No raw diagnostics published.");
    process.exitCode = 1;
  } finally {
    for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"]) process.removeListener(signal, stop);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
