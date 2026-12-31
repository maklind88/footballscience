import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const appStateHandler = require("../api/app-state.js");
const databaseAdapter = require("../api/_lib/app-state-records-database.js");
const migrationUrl = new URL(
  "../supabase/migrations/20260721153039_platform_app_state_database_source_v1.sql",
  import.meta.url
);
const rpcFixMigrationUrl = new URL(
  "../supabase/migrations/20260721153918_platform_app_state_write_rpc_v2.sql",
  import.meta.url
);

const scheduleKey = "football-schedule-v1";
const schedulePath = `global/${scheduleKey}.json`;
const envKeys = [
  "APP_STATE_DATABASE_MODE",
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_PROJECT_REF",
  "SUPABASE_PROJECT_ID",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE",
];

test.describe.configure({ mode: "serial" });

function sha256(value) {
  return createHash("sha256").update(String(value ?? ""), "utf8").digest("hex");
}

function snapshotEnv() {
  return Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
}

function restoreEnv(snapshot) {
  envKeys.forEach((key) => {
    if (snapshot[key] === undefined) {
      delete process.env[key];
      return;
    }
    process.env[key] = snapshot[key];
  });
}

function configureDatabaseMode() {
  envKeys.forEach((key) => delete process.env[key]);
  process.env.APP_STATE_DATABASE_MODE = "database";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
}

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
    end(chunk = "") {
      this.body += chunk;
    },
  };
}

async function callHandler(req, handler = appStateHandler) {
  const res = createResponse();
  const body = req.body;
  const request = {
    method: "GET",
    url: "/api/app-state",
    headers: { authorization: "Bearer test-access-token" },
    ...req,
  };
  request[Symbol.asyncIterator] = async function* requestBodyIterator() {
    if (body !== undefined) {
      yield Buffer.from(String(body));
    }
  };
  await handler(request, res);
  return {
    status: res.statusCode,
    payload: res.body ? JSON.parse(res.body) : {},
    headers: res.headers,
  };
}

function toDatabaseRow(entry, applied) {
  return {
    ...(applied === undefined ? {} : { applied }),
    organization_id: entry.organizationId,
    state_key: entry.key,
    module_id: entry.moduleId,
    merge_policy: entry.mergePolicy,
    revision: entry.revision,
    value: entry.value,
    removed: entry.removed,
    updated_by: entry.updatedBy,
    updated_at: entry.updatedAt,
    value_hash: entry.hash,
    metadata: entry.metadata || {},
  };
}

function createConsistencyFetchMock(initialEntry, actorId = "coach-1", actorRole = "coach") {
  let databaseEntry = structuredClone(initialEntry);
  const staleStorageEntry = structuredClone(initialEntry);
  const rpcWrites = [];
  const storageWrites = [];
  const databaseReads = [];

  const fetchMock = async (url, options = {}) => {
    const requestUrl = String(url);
    const method = String(options.method || "GET").toUpperCase();

    if (requestUrl.endsWith("/auth/v1/user") || requestUrl.includes(`/auth/v1/admin/users/${actorId}`)) {
      return new Response(JSON.stringify({
        id: actorId,
        email: "coach@example.com",
        user_metadata: { firstName: "QA", lastName: "Coach" },
        app_metadata: { role: actorRole, status: "active" },
      }), { status: 200 });
    }

    if (requestUrl.includes("/rest/v1/platform_app_state_records?")) {
      databaseReads.push(requestUrl);
      const rows = requestUrl.includes("state_key=")
        ? (requestUrl.includes(encodeURIComponent(initialEntry.key)) ? [toDatabaseRow(databaseEntry)] : [])
        : [toDatabaseRow(databaseEntry)];
      return new Response(JSON.stringify(rows), { status: 200 });
    }

    if (requestUrl.endsWith("/rest/v1/rpc/write_platform_app_state_record") && method === "POST") {
      const body = JSON.parse(String(options.body || "{}"));
      rpcWrites.push(body);
      if (body.p_expected_revision !== databaseEntry.revision) {
        return new Response(JSON.stringify([toDatabaseRow(databaseEntry, false)]), { status: 200 });
      }
      databaseEntry = {
        organizationId: body.p_organization_id,
        key: body.p_state_key,
        moduleId: body.p_module_id,
        mergePolicy: body.p_merge_policy,
        revision: databaseEntry.revision + 1,
        value: body.p_value,
        removed: body.p_removed,
        updatedBy: body.p_updated_by,
        updatedAt: "2026-07-21T16:01:00.000Z",
        hash: body.p_value_hash,
        metadata: body.p_metadata,
      };
      return new Response(JSON.stringify([toDatabaseRow(databaseEntry, true)]), { status: 200 });
    }

    if (requestUrl.endsWith("/storage/v1/bucket/footballscience-app-state")) {
      return new Response(JSON.stringify({ id: "footballscience-app-state" }), { status: 200 });
    }

    const storageMarker = "/storage/v1/object/footballscience-app-state/";
    if (requestUrl.includes(storageMarker)) {
      const objectPath = decodeURIComponent(requestUrl.split(storageMarker)[1].split("?", 1)[0]);
      if (method === "GET") {
        return objectPath === `global/${initialEntry.key}.json`
          ? new Response(JSON.stringify(staleStorageEntry), { status: 200 })
          : new Response("{}", { status: 404 });
      }
      if (method === "PUT" || method === "POST") {
        storageWrites.push({ objectPath, body: JSON.parse(String(options.body || "{}")) });
        return new Response(JSON.stringify({ Key: objectPath }), { status: 200 });
      }
    }

    if (requestUrl.endsWith("/storage/v1/object/footballscience-app-state") && method === "DELETE") {
      return new Response(JSON.stringify({ deleted: 1 }), { status: 200 });
    }

    if (requestUrl.includes("/storage/v1/bucket/") || requestUrl.includes("/storage/v1/object/")) {
      return method === "GET"
        ? new Response("{}", { status: 404 })
        : new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: `Unexpected request: ${requestUrl}` }), { status: 500 });
  };

  return {
    fetchMock,
    getDatabaseEntry: () => structuredClone(databaseEntry),
    getStaleStorageEntry: () => structuredClone(staleStorageEntry),
    rpcWrites,
    storageWrites,
    databaseReads,
  };
}

for (const state of ["absent", "denied", "present"]) {
test(`fresh read reports authorized absence without confusing ${state} keys with revoked access`, async () => {
  const env = snapshotEnv(), originalFetch = global.fetch;
  configureDatabaseMode();
  const entry = { organizationId: "global", key: scheduleKey, moduleId: "schedule", revision: 1,
    value: '{"events":[]}', removed: false, updatedAt: "2026-09-28T00:00:00Z", hash: sha256('{"events":[]}') };
  const mock = createConsistencyFetchMock(entry);
  const hub = { ...entry, key: "football-workspace-hub-v3", moduleId: "workspace-hub",
    value: JSON.stringify({ workspaceAccess: { schedule: { view: ["admin"], edit: ["admin"] } } }) };
  global.fetch = async (url, options) => {
    if (String(url).includes("/rest/v1/platform_app_state_records?")) {
      return new Response(JSON.stringify((state === "present" ? [entry] : state === "denied" ? [hub] : []).map((item) => toDatabaseRow(item))));
    }
    if (String(url).includes("/storage/v1/object/") && (!options?.method || options.method === "GET")) return new Response("{}", { status: 404 });
    return mock.fetchMock(url, options);
  };
  try {
    const response = await callHandler({ url: `/api/app-state?fresh=1&keys=${scheduleKey},mak-coaching-platform-users-v1,not-an-approved-key` });
    expect(response.status).toBe(200);
    expect(response.payload.absentKeys).toEqual(state === "absent" ? [scheduleKey] : []);
    expect(response.payload.entries).toEqual(state === "present" ? { [scheduleKey]: entry.value } : {});
    expect(mock.rpcWrites).toEqual([]);
    expect(mock.storageWrites).toEqual([]);
  } finally { global.fetch = originalFetch; restoreEnv(env); }
});
}

for (const mode of ["storage", "database"]) {
for (const failure of ["unavailable", "denied", "malformed", "empty-record", "wrong-key", "missing-bucket",
  "wrapped-denied", "wrapped-invalid-jwt", "wrapped-missing-bucket", "wrapped-unknown", "wrapped-wrong-status", "ambiguous-400"]) {
test(`${mode} failed source read (${failure}) never proves absence or permits a write`, async () => {
  const env = snapshotEnv(), originalFetch = global.fetch;
  configureDatabaseMode();
  process.env.APP_STATE_DATABASE_MODE = mode;
  const entry = { organizationId: "global", key: scheduleKey, moduleId: "schedule", revision: 17,
    value: '{"events":[{"id":"retained-server-event"}]}', removed: false };
  const mock = createConsistencyFetchMock(entry);
  global.fetch = async (url, options = {}) => {
    const path = String(url);
    if (path.includes("/rest/v1/platform_app_state_records?")) return new Response("[]");
    if (path.includes(`/storage/v1/object/footballscience-app-state/${schedulePath}`) && (!options.method || options.method === "GET")) {
      if (failure === "unavailable") return new Response('{"code":"InternalError"}', { status: 503 });
      if (failure === "denied") return new Response('{"code":"AccessDenied"}', { status: 403 });
      if (failure === "missing-bucket") return new Response('{"code":"NoSuchBucket"}', { status: 404 });
      const wrappedErrors = {
        "wrapped-denied": { statusCode: "403", code: "AccessDenied", message: "Access denied" },
        "wrapped-invalid-jwt": { statusCode: "400", code: "InvalidJWT", message: "Invalid JWT" },
        "wrapped-missing-bucket": { statusCode: "404", code: "NoSuchBucket", message: "Bucket not found" },
        "wrapped-unknown": { statusCode: "404", code: "UnknownError", error: "not_found", message: "Object not found" },
        "wrapped-wrong-status": { statusCode: "403", code: "NoSuchKey", message: "Object not found" },
        "ambiguous-400": { error: "not_found", message: "Object not found" },
      };
      if (wrappedErrors[failure]) return new Response(JSON.stringify(wrappedErrors[failure]), { status: 400 });
      if (failure === "empty-record") return new Response("{}");
      return new Response(failure === "malformed" ? "not JSON" : JSON.stringify({ ...entry, key: "football-medical-team-v1" }));
    }
    return mock.fetchMock(url, options);
  };
  try {
    for (const request of [
      { url: `/api/app-state?fresh=1&keys=${scheduleKey}` },
      { method: "POST", body: JSON.stringify({ key: scheduleKey, value: '{"events":[]}', baseRevision: 0 }) },
    ]) {
      const result = await callHandler(request);
      expect(result.status).toBe(500);
      expect(result.payload.absentKeys).toBeUndefined();
      expect(result.payload.ok).toBe(false);
    }
    expect(mock.rpcWrites).toEqual([]);
    expect(mock.storageWrites).toEqual([]);
    expect(mock.getDatabaseEntry()).toEqual(entry);
  } finally { global.fetch = originalFetch; restoreEnv(env); }
});
}
}

for (const mode of ["storage", "database"]) {
for (const missing of ["404", "wrapped-404", "legacy-wrapped-404", "tombstone"]) {
test(`${mode} confirmed ${missing} still reports authorized absence`, async () => {
  const env = snapshotEnv(), originalFetch = global.fetch;
  configureDatabaseMode();
  process.env.APP_STATE_DATABASE_MODE = mode;
  const entry = { organizationId: "global", key: scheduleKey, moduleId: "schedule", revision: 17,
    value: "", removed: true };
  const mock = createConsistencyFetchMock(entry);
  global.fetch = async (url, options = {}) => {
    const path = String(url);
    if (missing !== "tombstone" && path.includes("/rest/v1/platform_app_state_records?")) return new Response("[]");
    if (missing !== "tombstone" && path.includes(`/storage/v1/object/footballscience-app-state/${schedulePath}`) && (!options.method || options.method === "GET")) {
      if (missing === "wrapped-404") return new Response(JSON.stringify({ statusCode: "404", code: "NoSuchKey", error: "NoSuchKey", message: "Object not found" }), { status: 400 });
      if (missing === "legacy-wrapped-404") return new Response(JSON.stringify({ statusCode: "404", error: "not_found", message: "Object not found" }), { status: 400 });
      return new Response('{"code":"NoSuchKey"}', { status: 404 });
    }
    return mock.fetchMock(url, options);
  };
  try {
    const result = await callHandler({ url: `/api/app-state?fresh=1&keys=${scheduleKey}` });
    expect(result.status).toBe(200);
    expect(result.payload.entries).toEqual({});
    expect(result.payload.absentKeys).toEqual([scheduleKey]);
    if (missing === "tombstone") expect(result.payload.metadata[scheduleKey]).toMatchObject({ revision: 17, removed: true });
    else expect(result.payload.metadata[scheduleKey]).toBeUndefined();
    expect(mock.rpcWrites).toEqual([]);
    expect(mock.storageWrites).toEqual([]);
  } finally { global.fetch = originalFetch; restoreEnv(env); }
});
}
}

test("failed database bootstrap never certifies an existing backup as absent", async () => {
  const env = snapshotEnv(), originalFetch = global.fetch;
  configureDatabaseMode();
  const entry = { organizationId: "global", key: scheduleKey, moduleId: "schedule", revision: 17,
    value: '{"events":[{"id":"retained-server-event"}]}', removed: false };
  const mock = createConsistencyFetchMock(entry);
  let bootstrapAttempts = 0;
  global.fetch = async (url, options) => {
    if (String(url).includes("/rest/v1/platform_app_state_records?")) return new Response("[]");
    if (String(url).endsWith("/rest/v1/rpc/write_platform_app_state_record")) {
      bootstrapAttempts += 1;
      return new Response('{"message":"Database unavailable"}', { status: 503 });
    }
    return mock.fetchMock(url, options);
  };
  try {
    const result = await callHandler({ url: `/api/app-state?fresh=1&keys=${scheduleKey}` });
    expect(result.status).toBe(500);
    expect(result.payload.absentKeys).toBeUndefined();
    expect(bootstrapAttempts).toBe(1);
    expect(mock.storageWrites).toEqual([]);
    expect(mock.getDatabaseEntry()).toEqual(entry);
  } finally { global.fetch = originalFetch; restoreEnv(env); }
});

test("snapshot omission is not proof that a central key is absent", async () => {
  const env = snapshotEnv(), originalFetch = global.fetch;
  configureDatabaseMode();
  process.env.APP_STATE_DATABASE_MODE = "storage";
  const mock = createConsistencyFetchMock({ key: scheduleKey, value: '{"events":[]}', revision: 17 });
  let snapshotReads = 0;
  global.fetch = async (url, options) => {
    if (String(url).includes("/__app-state-read-snapshot-v1.json")) {
      snapshotReads += 1;
      return new Response(JSON.stringify({ schema: "footballscience-app-state-read-snapshot-v1",
        generatedAt: new Date().toISOString(), entries: {}, metadata: {} }));
    }
    return mock.fetchMock(url, options);
  };
  try {
    const result = await callHandler({ url: `/api/app-state?keys=${scheduleKey}` });
    expect(result.status).toBe(200);
    expect(result.payload.entries).toEqual({});
    expect(result.payload.absentKeys).toEqual([]);
    expect(snapshotReads).toBe(1);
    expect(mock.storageWrites).toEqual([]);
    expect(mock.rpcWrites).toEqual([]);
  } finally { global.fetch = originalFetch; restoreEnv(env); }
});

test("persisted snapshots preserve explicit absence across API instances without inventing absence", async () => {
  const env = snapshotEnv(), originalFetch = global.fetch;
  configureDatabaseMode();
  process.env.APP_STATE_DATABASE_MODE = "storage";
  const modulePath = require.resolve("../api/app-state.js"), previousModule = require.cache[modulePath];
  const freshHandler = () => { delete require.cache[modulePath]; return require(modulePath); };
  const mock = createConsistencyFetchMock({ key: scheduleKey, value: "", revision: 1, removed: true });
  let snapshot, snapshotReads = 0;
  global.fetch = async (url, options = {}) => {
    if (String(url).includes("/__app-state-read-snapshot-v1.json")) {
      if (options.method === "PUT" || options.method === "POST") {
        snapshot = JSON.parse(options.body);
        return new Response('{}');
      }
      snapshotReads += 1;
      return new Response(snapshot ? JSON.stringify(snapshot) : '{}', { status: snapshot ? 200 : 404 });
    }
    return mock.fetchMock(url, options);
  };
  try {
    const source = await callHandler({ url: "/api/app-state?fresh=1" }, freshHandler());
    expect(source.status).toBe(200);
    expect(source.payload.absentKeys).toContain(scheduleKey);
    expect(snapshot.absentKeys).toContain(scheduleKey);
    expect(source.payload.metadata[scheduleKey]).toMatchObject({ revision: 1, removed: true });
    expect(snapshot.metadata[scheduleKey]).toMatchObject({ revision: 1, removed: true });
    const medicalKey = "football-medical-team-v1";
    const periodizationKey = "football-periodization-v2";
    snapshot.entries[medicalKey] = '{"records":[]}';
    snapshot.entries[` ${periodizationKey} `] = null;
    snapshot.absentKeys.push(medicalKey, periodizationKey, "not-a-central-key", scheduleKey);
    const reloaded = await callHandler({ url: `/api/app-state?keys=${scheduleKey},${medicalKey},${periodizationKey}` }, freshHandler());
    expect(reloaded.status).toBe(200);
    expect(reloaded.payload.absentKeys).toEqual([scheduleKey]);
    expect(reloaded.payload.metadata[scheduleKey]).toMatchObject({ revision: 1, removed: true });
    expect(snapshotReads).toBe(1);
    expect(mock.rpcWrites).toEqual([]);
  } finally {
    require.cache[modulePath] = previousModule;
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("database source migration enforces atomic revisions and server-only access", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  const rpcFixSql = await readFile(rpcFixMigrationUrl, "utf8");

  expect(sql).toContain("primary key (organization_id, state_key)");
  expect(sql).toContain("enable row level security");
  expect(sql).toContain("revoke all on public.platform_app_state_records from anon, authenticated");
  expect(sql).toContain("for update");
  expect(sql).toContain("current_record.revision <> coalesce(p_expected_revision, -1)");
  expect(sql).toContain("on conflict (organization_id, state_key) do nothing");
  expect(sql).toContain("security invoker");
  expect(sql).not.toContain("security definer");
  expect(sql).toContain("from public, anon, authenticated");
  expect(sql).toContain("to service_role");
  expect(rpcFixSql).toContain("on conflict on constraint platform_app_state_records_pkey do nothing");
  expect(rpcFixSql).toContain("security invoker");
  expect(rpcFixSql).not.toContain("security definer");
});

test("database adapter stays disabled unless explicitly enabled", async () => {
  const env = snapshotEnv();
  const originalFetch = global.fetch;
  let fetchCount = 0;
  envKeys.forEach((key) => delete process.env[key]);
  global.fetch = async () => {
    fetchCount += 1;
    return new Response("[]", { status: 200 });
  };

  try {
    expect(databaseAdapter.isAppStateDatabaseEnabled()).toBe(false);
    expect(await databaseAdapter.readAppStateRecord(scheduleKey)).toMatchObject({ ok: false, enabled: false });
    expect(fetchCount).toBe(0);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("successful database write is immediately visible even when Storage still serves stale content", async () => {
  const env = snapshotEnv();
  const originalFetch = global.fetch;
  configureDatabaseMode();

  const oldValue = JSON.stringify({ events: [{ id: "old", title: "Old training" }] });
  const initialEntry = {
    organizationId: "global",
    key: scheduleKey,
    moduleId: "schedule",
    mergePolicy: "replace",
    revision: 7,
    value: oldValue,
    removed: false,
    updatedBy: "coach-existing",
    updatedAt: "2026-07-21T16:00:00.000Z",
    hash: sha256(oldValue),
    metadata: {},
  };
  const mock = createConsistencyFetchMock(initialEntry);
  global.fetch = mock.fetchMock;

  try {
    const nextValue = JSON.stringify({ events: [{ id: "new", title: "Updated team training" }] });
    const write = await callHandler({
      method: "POST",
      body: JSON.stringify({
        key: scheduleKey,
        value: nextValue,
        metadata: { baseRevision: 7 },
      }),
    });
    expect(write.status).toBe(200);
    expect(write.payload).toMatchObject({ ok: true, key: scheduleKey, revision: 8, value: nextValue });
    for (const phase of ["auth", "bucket", "read", "authorize", "receipt", "database", "compatibility", "state", "audit"]) {
      expect(write.headers["server-timing"]).toMatch(new RegExp(`(?:^|, )${phase};dur=\\d+\\.\\d`));
    }
    expect(write.headers["server-timing"]).not.toContain("Updated team training");
    expect(mock.rpcWrites).toHaveLength(1);
    expect(mock.rpcWrites[0]).toMatchObject({ p_expected_revision: 7, p_next_revision: 8 });

    const freshRead = await callHandler({ method: "GET", url: "/api/app-state?fresh=1" });
    expect(freshRead.status).toBe(200);
    expect(freshRead.headers["server-timing"]).toBeUndefined();
    expect(freshRead.payload.entries[scheduleKey]).toBe(nextValue);
    expect(freshRead.payload.metadata[scheduleKey].revision).toBe(8);
    expect(mock.getDatabaseEntry().value).toBe(nextValue);
    expect(mock.getStaleStorageEntry().value).toBe(oldValue);
    expect(mock.storageWrites.some((entry) => entry.objectPath === schedulePath)).toBe(true);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("database reads can be restricted to approved central state keys", async () => {
  const env = snapshotEnv();
  const originalFetch = global.fetch;
  configureDatabaseMode();

  const value = JSON.stringify({ events: [{ id: "current", title: "Current team training" }] });
  const mock = createConsistencyFetchMock({
    organizationId: "global",
    key: scheduleKey,
    moduleId: "schedule",
    mergePolicy: "replace",
    revision: 11,
    value,
    removed: false,
    updatedBy: "coach-existing",
    updatedAt: "2026-07-21T16:10:00.000Z",
    hash: sha256(value),
    metadata: {},
  });
  global.fetch = mock.fetchMock;

  try {
    const response = await callHandler({
      method: "GET",
      url: `/api/app-state?fresh=1&keys=${encodeURIComponent(scheduleKey)}`,
    });

    expect(response.status).toBe(200);
    expect(response.payload.entries).toEqual({ [scheduleKey]: value });
    expect(response.payload.metadata[scheduleKey].revision).toBe(11);
    expect(mock.databaseReads).toHaveLength(1);
    const readUrl = new URL(mock.databaseReads[0]);
    expect(readUrl.searchParams.get("state_key")).toContain(scheduleKey);
    expect(readUrl.searchParams.get("state_key")).toContain("football-workspace-hub-v3");

    const unrelatedResponse = await callHandler({
      method: "GET",
      url: "/api/app-state?fresh=1&keys=football-medical-team-v1,not-an-approved-key",
    });
    expect(unrelatedResponse.status).toBe(200);
    expect(unrelatedResponse.payload.entries).toEqual({});
    expect(unrelatedResponse.payload.metadata).toEqual({});
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("only an archived exercise record change can delete library content, including with legacy tabs open", async () => {
  const { createLibraryChange, deletedExerciseMarker, librarySaveKeys } = await import("../src/modules/exercise-library/library-save-protocol.mjs");
  const [key] = librarySaveKeys;
  const env = snapshotEnv(), originalFetch = global.fetch;
  configureDatabaseMode();
  const archived = { id: "drill", archivedAt: "2026-11-01", title: "Training", versions: [{ title: "First" }] };
  const active = { id: "active", title: "Unchanged" };
  const value = JSON.stringify([archived, active]);
  const marker = deletedExerciseMarker(archived, "2026-12-01T14:00:00.000Z");
  const entry = { organizationId: "global", key, moduleId: "exercise-library", revision: 1, value, removed: false,
    updatedAt: "2026-11-01T00:00:00Z", hash: sha256(value) };
  const mock = createConsistencyFetchMock(entry, "library-archive-delete");
  global.fetch = mock.fetchMock;
  const post = body => callHandler({ method: "POST", headers: { authorization: "Bearer library-archive-delete" },
    body: JSON.stringify({ key, baseRevision: mock.getDatabaseEntry().revision, ...body }) });
  try {
    const libraryChange = createLibraryChange(key, value, [marker, active], "remove-archived");
    const badRecord = { id: active.id, before: active, after: { ...marker, id: active.id } };
    expect((await post({ libraryChange: { ...libraryChange, records: [badRecord] } })).status).toBe(400);
    expect((await post({ value: JSON.stringify([marker, active]) })).status).toBe(403);
    expect(mock.rpcWrites).toHaveLength(0);
    expect((await post({ libraryChange })).status).toBe(200);
    expect(JSON.parse(mock.getDatabaseEntry().value)).toEqual([marker, active]);
    expect((await post({ libraryChange })).status).toBe(200);
    expect(mock.rpcWrites).toHaveLength(1);
    const stale = [{ ...archived, updatedAt: "2027-01-01" }, active];
    expect((await post({ value: JSON.stringify(stale) })).status).toBe(200);
    expect(JSON.parse(mock.getDatabaseEntry().value)).toEqual([marker, active]);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("library API merges single edits only with a capable sender and command, then replies idempotently", async () => {
  const { createLibraryChange, librarySaveKeys } = await import("../src/modules/exercise-library/library-save-protocol.mjs");
  const { createExerciseLibraryStateAdapter } = await import("../src/modules/exercise-library/exercise-library-state.mjs");
  const [key] = librarySaveKeys;
  const timestamp = "2026-12-30T12:00:00.000Z";
  const adapter = user => createExerciseLibraryStateAdapter({ getNow: () => timestamp, getUserId: () => user,
    createStableId: prefix => prefix + "-" + user });
  const base = adapter("original").createExercise({ id: "exercise", title: "Passing", minutes: 10 });
  const edit = (user, fields, fieldMerge = true) => createLibraryChange(key, [base], [{
    ...base, ...fields, updatedBy: user, versions: adapter(user).appendVersion(base, "Edited"),
  }], user, { fieldMerge });
  const a = edit("first", { title: "Short passes" });
  const b = edit("second", { minutes: 20 });
  const value = JSON.stringify([base]), writes = [];
  let entry = { organizationId: "global", key, moduleId: "exercise-library", revision: 1, value, removed: false,
    updatedAt: timestamp, hash: sha256(value) };
  const request = async (actor, body) => {
    const mock = createConsistencyFetchMock(entry, "library-merge-" + actor);
    global.fetch = mock.fetchMock;
    const response = await callHandler({
      headers: { authorization: "Bearer library-merge-" + actor },
      ...(body ? { method: "POST", body: JSON.stringify({ key, baseRevision: entry.revision, ...body }) }
        : { url: "/api/app-state?fresh=1&keys=" + key }),
    });
    entry = mock.getDatabaseEntry();
    writes.push(...mock.rpcWrites);
    return response;
  };
  const env = snapshotEnv(), originalFetch = global.fetch;
  configureDatabaseMode();
  try {
    expect((await request("first", { libraryChange: a, libraryFieldMerge: 1 })).status).toBe(200);
    for (const body of [
      { libraryChange: b },
      { libraryChange: b, libraryFieldMerge: "1" },
      { libraryChange: edit("second", { minutes: 20 }, false), libraryFieldMerge: 1 },
      { libraryChange: edit("second", { title: "Long passes" }), libraryFieldMerge: 1 },
    ]) {
      expect(await request("second", body)).toMatchObject({ status: 409, payload: { conflicts: [base.id] } });
    }
    expect(writes).toHaveLength(1);
    const second = await request("second", { libraryChange: b, libraryFieldMerge: 1 });
    expect(second).toMatchObject({ status: 200, payload: { libraryChange: { id: b.id }, metadata: { revision: 3 } } });
    expect(JSON.parse(second.payload.value)).toEqual([{
      ...base, title: "Short passes", minutes: 20, updatedBy: "second",
      versions: [...b.records[0].after.versions, ...a.records[0].after.versions],
    }]);
    const third = await request("reader");
    expect(third.status).toBe(200);
    expect(third.payload.entries[key]).toBe(second.payload.value);
    for (const libraryChange of [a, b]) {
      expect(await request(libraryChange.id, { libraryChange, libraryFieldMerge: 1 })).toMatchObject({
        status: 200, payload: { libraryChange: { id: libraryChange.id }, metadata: { revision: 3 }, value: second.payload.value },
      });
    }
    expect(writes).toHaveLength(2);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

for (const key of ["football-session-exercise-library-v1", "football-session-exercise-library-folders-v1"]) {
test(`library record API preserves another editor and rejects same-record conflicts: ${key}`,async()=>{
 const {createLibraryChange}=await import("../src/modules/exercise-library/library-save-protocol.mjs");
 const env=snapshotEnv(),originalFetch=global.fetch;configureDatabaseMode();
 const initial=[{id:"a",title:"A",name:"A"},{id:"b",title:"B",name:"B"}];
 const entry={organizationId:"global",key,moduleId:"exercise-library",revision:1,value:JSON.stringify(initial),removed:false,updatedAt:"2026-10-07T00:00:00Z",hash:sha256(JSON.stringify(initial))};
 const mock=createConsistencyFetchMock(entry,`library-contract-${key}`);global.fetch=mock.fetchMock;
 const callLibrary=req=>callHandler({...req,headers:{authorization:`Bearer library-contract-${key}`,...req.headers}});
 const post=change=>callLibrary({method:"POST",headers:{authorization:`Bearer library-${key}-${change.id}`},body:JSON.stringify({key,baseRevision:1,libraryChange:change})});
 try{
  const a=createLibraryChange(key,JSON.stringify(initial),JSON.stringify([{...initial[0],title:"Edited A",name:"Edited A"},initial[1]]),"a");
  const b=createLibraryChange(key,JSON.stringify(initial),JSON.stringify([initial[0],{...initial[1],title:"Edited B",name:"Edited B"}]),"b");
  expect((await post(a)).status).toBe(200);
  let second=await post(b);
  if(second.status===409&&!second.payload.conflicts) second=await callLibrary({method:"POST",body:JSON.stringify({key,baseRevision:second.payload.currentRevision,libraryChange:b})});
  expect(second.status).toBe(200);
  expect(JSON.parse(mock.getDatabaseEntry().value).map(row=>row.title)).toEqual(["Edited A","Edited B"]);
  const count=mock.rpcWrites.length;
  const oldTab=await callLibrary({method:"POST",body:JSON.stringify({key,baseRevision:1,value:JSON.stringify(initial)})});
  expect(oldTab.status).toBe(409);expect(mock.rpcWrites).toHaveLength(count);
  const replay=await post(a);expect(replay.status).toBe(200);expect(replay.payload.libraryChange.id).toBe("a");expect(mock.rpcWrites).toHaveLength(count);
  const conflict=createLibraryChange(key,JSON.stringify(initial),JSON.stringify([{...initial[0],title:"Other A"},initial[1]]),"conflict");
  expect((await post(conflict)).status).toBe(409);expect(mock.rpcWrites).toHaveLength(count);
  const wrong=await callLibrary({method:"POST",body:JSON.stringify({key:scheduleKey,libraryChange:a})});expect(wrong.status).toBe(400);
 }finally{global.fetch=originalFetch;restoreEnv(env);}
});
}

for (const denied of [false,true]) {
  test(`library GET reports explicit policy denial separately from authorized absence (${denied})`,async()=>{
    const env=snapshotEnv(),originalFetch=global.fetch;configureDatabaseMode();
    const keys=["football-session-exercise-library-v1","football-session-exercise-library-folders-v1"];
    const hub={organizationId:"global",key:"football-workspace-hub-v3",moduleId:"workspace-hub",revision:1,removed:false,
      value:JSON.stringify({workspaceAccess:{"session-planner":{view:denied?["admin"]:["admin","guest"],edit:["admin"]}}})};
    const mock=createConsistencyFetchMock(hub);
    global.fetch=async(url,options)=>{
      if(String(url).includes("/rest/v1/performance_player_accounts?")) return Response.json([]);
      if(String(url).includes("/rest/v1/platform_app_state_records?")) return new Response(JSON.stringify([toDatabaseRow(hub)]));
      if(String(url).includes("/auth/v1/")) return new Response(JSON.stringify({
        id:`library-access-guest-${denied}`,email:"library-access@footballscience.test",app_metadata:{role:"guest",status:"active"},user_metadata:{}
      }),{status:200});
      return mock.fetchMock(url,options);
    };
    try {
      const result=await callHandler({url:`/api/app-state?fresh=1&keys=${keys.join(',')}`,headers:{authorization:`Bearer library-read-${denied}`}});
      expect(result.status).toBe(200);expect(result.payload.entries).toEqual({});
      expect(result.payload.deniedKeys).toEqual(denied?keys:[]);
      expect(result.payload.absentKeys).toEqual(denied?[]:keys);
      expect(mock.rpcWrites).toEqual([]);
    }finally{global.fetch=originalFetch;restoreEnv(env);}
  });
}

for (const scenario of ["success", "stale", "race", "denied", "malformed"]) {
  test(`actual Medical recovery endpoint protects exact revision before and during persistence (${scenario})`, async () => {
    const env = snapshotEnv(), originalFetch = global.fetch;
    const modulePath = require.resolve("../api/app-state.js");
    const freshHandler = () => { delete require.cache[modulePath]; return require(modulePath); };
    configureDatabaseMode();
    const key = "football-medical-team-v1", value = JSON.stringify({ players: [], records: [{ id: "record", participation: 50 }], injuryPlans: [] });
    const entry = { organizationId: "global", key, moduleId: "medical-team", revision: 7, value,
      removed: false, updatedAt: "2026-11-02T10:00:00Z", hash: sha256(value) };
    const mock = createConsistencyFetchMock(entry, `medical-retry-${scenario}`, scenario === "denied" ? "coach" : "medical");
    let races = 0;
    global.fetch = async (url, options = {}) => {
      if (scenario === "race" && String(url).endsWith("/rpc/write_platform_app_state_record")) {
        races++;
        return new Response(JSON.stringify([toDatabaseRow({ ...entry, revision: 8 }, false)]));
      }
      return mock.fetchMock(url, options);
    };
    try {
      const baseRevision = scenario === "stale" ? 6 : 7;
      const response = await callHandler({ method: "POST", body: JSON.stringify({ key, value, baseRevision,
        medicalRetry: { id: "copy-1", protocol: scenario === "malformed" ? "old" : "medical-recovery-retry-v1", baseRevision } }) }, freshHandler());
      expect(response.status).toBe(scenario === "success" ? 200 : scenario === "denied" ? 403 : scenario === "malformed" ? 400 : 409);
      expect(mock.rpcWrites).toHaveLength(scenario === "success" ? 1 : 0);
      expect(mock.getDatabaseEntry().revision).toBe(scenario === "success" ? 8 : 7);
      expect(races).toBe(scenario === "race" ? 1 : 0);
      if (scenario === "success") expect(response.payload.medicalRetry).toEqual({ id: "copy-1", protocol: "medical-recovery-retry-v1" });
      if (scenario !== "success") expect(mock.storageWrites).toEqual([]);
    } finally { global.fetch = originalFetch; restoreEnv(env); }
  });
}

for (const malformed of ["missing-operation", "bulk", "delete", "removed", "wrong-key"]) {
  test(`Medical retry route rejects non-copy writes (${malformed})`, async () => {
    const env = snapshotEnv(), originalFetch = global.fetch;
    configureDatabaseMode();
    const key = "football-medical-team-v1", entry = { organizationId: "global", key, moduleId: "medical-team", revision: 7,
      value: '{"records":[]}', removed: false };
    const mock = createConsistencyFetchMock(entry, `invalid-retry-${malformed}`, "medical"); global.fetch = mock.fetchMock;
    const body = { key, value: entry.value, baseRevision: 7,
      medicalRetry: { id: "copy", protocol: "medical-recovery-retry-v1", baseRevision: 7 } };
    if (malformed === "missing-operation") delete body.medicalRetry;
    if (malformed === "bulk") body.entries = { [key]: entry.value };
    if (malformed === "removed") body.removed = true;
    if (malformed === "wrong-key") body.key = scheduleKey;
    try {
      const response = await callHandler({ method: malformed === "delete" ? "DELETE" : "POST",
        url: "/api/app-state?medicalRecoveryRetry=1", body: JSON.stringify(body) });
      expect(response.status).toBe(400); expect(mock.rpcWrites).toEqual([]); expect(mock.storageWrites).toEqual([]);
    } finally { global.fetch = originalFetch; restoreEnv(env); }
  });
}

test("Medical retry has a separate route so rollback cannot silently accept it as a legacy save", async () => {
  const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  expect(config.rewrites).toContainEqual({ source: "/api/medical-recovery-save", destination: "/api/app-state?medicalRecoveryRetry=1" });
  const boot = await readFile(new URL("../platform-auth-boot.js", import.meta.url), "utf8");
  expect(boot).toContain('apiRequest, path: "/api/medical-recovery-save"');
});
