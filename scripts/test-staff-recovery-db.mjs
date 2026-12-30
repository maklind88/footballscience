// Run with node scripts/test-staff-recovery-db.mjs /path/to/temporary-project
// Install @electric-sql/pglite@0.6.4 there. No database URL, files or service credentials are used.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const root = process.argv[2] || process.env.FS_TEST_PGLITE_DIR;
if (!root) throw new Error("Supply the directory containing the external PGlite installation.");
const { PGlite } = createRequire(resolve(root, "package.json"))("@electric-sql/pglite");
const migration = new URL("../supabase/migrations/20261230012716_staff_password_recovery.sql", import.meta.url);
const db = new PGlite("memory://");
const id = "11111111-1111-4111-8111-111111111111";
const email = "staff@example.test";
const network = "a".repeat(64);
const other = "b".repeat(64);
const ticket = "c".repeat(64);
const session = "synthetic-sealed-session-for-rpc-test";
let checks = 0;

async function rpc(action, want, { ip = network, address = email, user = null, hash = null, sealed = null } = {}) {
  const result = await db.query("select public.staff_password_recovery($1,$2,$3,$4,$5,$6) as result",
    [action, ip, address, user, hash, sealed]);
  const expected = { status: want };
  if (want === "ok") {
    expected.user_id = id;
    if (action === "consume") expected.session = session;
  }
  assert.deepEqual(result.rows[0].result, expected, `${action} · expected ${want} at check ${checks + 1}`);
  checks++;
}

const owner = (sql) => db.exec("reset role; " + sql + "; set role service_role;");
const expireLimits = () => owner("update app_private.staff_recovery_limits set expires_at = now() - interval '1 second'");
const issue = (hash = ticket, want = "ok") => rpc("issue", want, { user: id, hash, sealed: session });
const consume = (want, hash = ticket) => rpc("consume", want, { address: null, hash });

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema app_private;
    grant usage on schema app_private to service_role, authenticated;
    create table auth.users (
      id uuid primary key, email text, updated_at timestamptz default now(),
      email_confirmed_at timestamptz default now(), recovery_sent_at timestamptz default now(),
      deleted_at timestamptz, banned_until timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb
    );
    create table public.performance_player_accounts (user_id uuid references auth.users(id), revoked_at timestamptz);
    insert into auth.users (id,email,raw_app_meta_data,raw_user_meta_data) values
      ('${id}', '${email}', '{"status":"active","role":"coach"}', '{"status":"active","role":"admin"}');
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  await db.exec(await readFile(migration, "utf8"));

  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec("set role " + role);
    for (const table of ["staff_recovery_limits", "staff_recovery_tickets"]) {
      await assert.rejects(db.query("select * from app_private." + table), { code: "42501" });
      checks++;
    }
    if (role !== "service_role") {
      await assert.rejects(rpc("request", "invalid"), { code: "42501" });
      checks++;
    }
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  await rpc("request", "invalid", { ip: "bad" });
  await rpc("request", "invalid", { user: "22222222-2222-4222-8222-222222222222" });
  await expireLimits();

  for (let i = 1; i <= 4; i++) {
    await rpc("request", i <= 3 ? "ok" : "limited", { ip: i % 2 ? network : other, address: i % 2 ? email : email.toUpperCase() });
  }
  for (let i = 1; i <= 7; i++) await rpc("verify", i <= 6 ? "ok" : "limited");
  await expireLimits();
  await rpc("request", "ok");
  await rpc("verify", "ok");
  await expireLimits();
  for (let i = 0; i < 30; i++) await rpc("request", "invalid", { address: `unknown-${i}@example.test` });
  await rpc("verify", "blocked");
  await rpc("verify", "ok", { ip: other });
  await expireLimits();
  await rpc("verify", "ok");

  await owner("update auth.users set recovery_sent_at = now() - interval '16 minutes'");
  await rpc("verify", "invalid");
  await owner("update auth.users set recovery_sent_at = now()");
  await rpc("issue", "invalid", { user: id, hash: ticket, sealed: "short" });
  await issue();
  await consume("ok");
  await consume("invalid");
  await issue();
  const replacement = "d".repeat(64);
  await issue(replacement);
  await consume("invalid");
  await consume("ok", replacement);
  await issue();
  await owner("update app_private.staff_recovery_tickets set expires_at = now() - interval '1 second'");
  await consume("invalid");
  await issue();
  await owner("update auth.users set updated_at = updated_at + interval '1 second'");
  await consume("invalid");

  for (const change of [
    "raw_app_meta_data = '{\"role\":\"coach\",\"status\":\"paused\"}'",
    "raw_app_meta_data = '{}'",
    "raw_app_meta_data = '{\"role\":\"player\",\"status\":\"active\"}'",
    "email_confirmed_at = null", "deleted_at = now()", "banned_until = now() + interval '1 hour'",
  ]) {
    await expireLimits();
    await issue();
    await owner("update auth.users set " + change);
    await rpc("request", "invalid");
    await rpc("verify", "invalid");
    await issue(ticket, "invalid");
    await consume("invalid");
    await owner(`update auth.users set raw_app_meta_data = '{"status":"active","role":"coach"}',
      email_confirmed_at = now(), deleted_at = null, banned_until = null`);
    await consume("invalid");
  }
  await expireLimits();
  await issue();
  await owner(`insert into public.performance_player_accounts(user_id) values ('${id}')`);
  await consume("invalid");
  await rpc("request", "invalid");
  await rpc("verify", "invalid");
  await issue(ticket, "invalid");
  await owner("update public.performance_player_accounts set revoked_at = now()");
  await rpc("request", "invalid");

  console.log(`Staff recovery migration — ${checks} checks passed in isolated PGlite`);
} finally {
  await db.close();
}
