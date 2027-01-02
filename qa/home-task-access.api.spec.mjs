import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";
import { reconcileHomeWrite } from "../src/modules/home/online-reconciliation.mjs";

const require = createRequire(import.meta.url);
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
const { dataSafetyRegistry } = require("../src/core/data-safety-contracts.cjs");
const tasksKey = "football-dashboard-tasks-v1";
const newsKey = "football-dashboard-news-seen-v1";
const apiPath = "/api/app-state";
const date = "2026-11-17T12:00:00.000Z";
const bucket = "/storage/v1/object/footballscience-app-state";
const databaseRecords = "/rest/v1/platform_app_state_records";
const envKeys = [
  "APP_STATE_DATABASE_MODE", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_PROJECT_REF", "SUPABASE_PROJECT_ID", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE",
];
let fixtureId = 0;

function task(id, createdBy, assignedTo, scope = "team") {
  return { id, title: id, note: `Note for ${id}`, createdBy, assignedTo, scope, status: "open", createdAt: date, completedAt: "" };
}

const avaPersonal = task("ava-personal", "ava", "ava", "personal");
const benPersonal = task("ben-personal", "ben", "ben", "personal");
const assignment = task("assigned-work", "ava", "ben");
const legacyUndated = { title: "Legacy record retained for review", note: "No reliable ID or owner" };
const ambiguousPersonal = task("ambiguous-personal", "ava", "ben", "personal");
const seedRows = [avaPersonal, benPersonal, assignment, legacyUndated, ambiguousPersonal];
const seedNews = { ava: date };

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function entry(key, data) {
  const contract = dataSafetyRegistry.requireByKey(key);
  const value = JSON.stringify(data);
  return { schema: "footballscience-app-state-v1", key, value, moduleId: contract.moduleId,
    mergePolicy: contract.mergePolicy, hash: sha256(value), organizationId: "global",
    revision: 7, updatedBy: "peer-not-in-view", updatedAt: date, removed: false, metadata: {} };
}

function asDatabaseRow(value, applied) {
  return { applied, organization_id: value.organizationId, state_key: value.key, module_id: value.moduleId,
    merge_policy: value.mergePolicy, revision: value.revision, value: value.value, removed: value.removed,
    updated_by: value.updatedBy, updated_at: value.updatedAt, value_hash: value.hash, metadata: value.metadata };
}

async function withAppState(databaseMode, exercise, tasks = seedRows) {
  const env = new Map(envKeys.map(key => [key, process.env[key]]));
  const originalFetch = global.fetch;
  const prefix = `synthetic-home-${++fixtureId}-`;
  const records = new Map([[newsKey, entry(newsKey, seedNews)]]);
  if (tasks) records.set(tasksKey, entry(tasksKey, tasks));
  const stored = new Map(Array.from(records.values(), value => [`global/${value.key}.json`, value]));
  const rpcWrites = [];
  const taskStorageWrites = [];
  let beforeRpc;
  for (const key of envKeys) delete process.env[key];
  Object.assign(process.env, { APP_STATE_DATABASE_MODE: databaseMode ? "database" : "",
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "synthetic-anon", SUPABASE_SERVICE_ROLE_KEY: "synthetic-service" });
  rateLimitBuckets.clear();

  global.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const method = options.method || "GET";
    expect(url.origin).toBe("https://example.supabase.co");

    if (url.pathname === "/auth/v1/user") {
      const authorization = new Headers(options.headers).get("authorization") || "";
      const id = authorization.slice(`Bearer ${prefix}`.length);
      if (!authorization.startsWith(`Bearer ${prefix}`) || !["ava", "ben", "other-admin", "unverified"].includes(id)) {
        return Response.json({}, { status: 401 });
      }
      return Response.json({ id, email: `${id}@footballscience.test`, user_metadata: { role: "coach" },
        app_metadata: { status: "active", ...(id !== "unverified" ? { role: id === "other-admin" ? "admin" : "coach" } : {}) } });
    }
    if (url.pathname === databaseRecords && databaseMode) {
      expect(url.searchParams.get("organization_id")).toBe("eq.global");
      const selection = url.searchParams.get("state_key");
      const keys = !selection ? Array.from(records.keys()) : selection.startsWith("eq.")
        ? [selection.slice(3)] : selection.slice(4, -1).split(",");
      return Response.json(keys.filter(key => records.has(key)).map(key => asDatabaseRow(records.get(key))));
    }
    if (url.pathname === "/rest/v1/rpc/write_platform_app_state_record" && databaseMode) {
      const body = JSON.parse(options.body);
      rpcWrites.push(body);
      beforeRpc?.(records);
      const previous = records.get(body.p_state_key);
      if ((previous?.revision || 0) !== body.p_expected_revision) {
        return Response.json(previous ? [asDatabaseRow(previous, false)] : []);
      }
      const persisted = { ...previous, key: body.p_state_key, organizationId: body.p_organization_id,
        moduleId: body.p_module_id, mergePolicy: body.p_merge_policy, revision: body.p_next_revision,
        value: body.p_value, hash: body.p_value_hash, removed: body.p_removed, updatedAt: date,
        updatedBy: body.p_updated_by, metadata: body.p_metadata };
      records.set(persisted.key, persisted);
      return Response.json([asDatabaseRow(persisted, true)]);
    }
    if (url.pathname === "/storage/v1/bucket/footballscience-app-state") {
      return Response.json({ id: "footballscience-app-state" });
    }
    if (url.pathname === bucket && method === "DELETE") {
      for (const objectPath of JSON.parse(options.body).prefixes) {
        if (objectPath === `global/${tasksKey}.json`) taskStorageWrites.push({ method, objectPath });
        stored.delete(objectPath);
      }
      return Response.json([]);
    }
    if (url.pathname.startsWith(`${bucket}/`)) {
      const objectPath = decodeURIComponent(url.pathname.slice(bucket.length + 1));
      if (method === "GET") return stored.has(objectPath) ? Response.json(stored.get(objectPath)) : Response.json({}, { status: 404 });
      if (method === "PUT" || method === "POST") {
        const record = JSON.parse(options.body);
        stored.set(objectPath, record);
        if (objectPath === `global/${tasksKey}.json`) taskStorageWrites.push({ method, record });
        return Response.json({ Key: objectPath });
      }
    }
    throw new Error(`Unexpected synthetic request: ${method} ${url.pathname}`);
  };

  const handlerPath = require.resolve("../api/app-state.js");
  delete require.cache[handlerPath];
  const handler = require(handlerPath);
  const call = async (id, { method = "GET", url = apiPath, body } = {}) => {
    const headers = {};
    let output = "";
    const req = { method, url, headers: { authorization: `Bearer ${prefix}${id}` },
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    const res = { statusCode: 200, setHeader(name, value) { headers[name.toLowerCase()] = value; }, end(chunk = "") { output += chunk; } };
    await handler(req, res);
    return { status: res.statusCode, headers, data: JSON.parse(output) };
  };
  try {
    await exercise({ call, rpcWrites, taskStorageWrites,
      authoritative: () => structuredClone(databaseMode ? records.get(tasksKey) : stored.get(`global/${tasksKey}.json`)),
      beforeNextWrite(callback) { beforeRpc = current => { beforeRpc = undefined; callback(current); }; } });
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of env) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    delete require.cache[handlerPath];
  }
}

function expectScopedMetadata(metadata, value, revision) {
  expect(metadata).toMatchObject({ revision, updatedBy: "", hash: sha256(value), size: Buffer.byteLength(value) });
}

test("the Home route starts when CommonJS cannot require ES modules", () => {
  const result = spawnSync(process.execPath, ["--no-experimental-require-module", "--eval", `
    const assert = require("node:assert/strict");
    const handler = require("./api/app-state.js");
    const headers = new Map();
    const response = {
      setHeader(name, value) { headers.set(name.toLowerCase(), value); },
      end() {},
    };
    handler({ method: "GET", url: "/api/app-state?keys=football-dashboard-tasks-v1", headers: {} }, response)
      .then(() => {
        assert.equal(response.statusCode, 401);
        assert.equal(headers.get("cache-control"), "private, no-store");
        assert.equal(headers.get("cdn-cache-control"), "no-store");
      })
      .catch(error => { console.error(error); process.exitCode = 1; });
  `], { cwd: new URL("../", import.meta.url), encoding: "utf8", timeout: 5_000 });
  expect(result.status, String(result.error || result.stderr)).toBe(0);
});

for (const databaseMode of [false, true]) {
  test(`Home reads return only the actor's private and assigned work (${databaseMode ? "database" : "Storage"})`, async () => {
    await withAppState(databaseMode, async ({ call, authoritative, rpcWrites }) => {
      const full = await call("ava");
      const fresh = await call("ava", { url: `${apiPath}?keys=${tasksKey}&fresh=1` });
      for (const view of [full, fresh]) {
        expect(view.status).toBe(200);
        expect(view.headers["cache-control"]).toBe("private, no-store");
        expect(JSON.parse(view.data.entries[tasksKey])).toEqual([avaPersonal, assignment]);
        expectScopedMetadata(view.data.metadata[tasksKey], view.data.entries[tasksKey], 7);
      }
      expect(JSON.parse(full.data.entries[newsKey])).toEqual(seedNews);
      const assignee = await call("ben");
      expect(assignee.status).toBe(200);
      expect(JSON.parse(assignee.data.entries[tasksKey])).toEqual([benPersonal, assignment]);
      const otherAdmin = await call("other-admin");
      expect(otherAdmin.status).toBe(200);
      expect(otherAdmin.data.entries[tasksKey]).toBe("[]");
      expectScopedMetadata(otherAdmin.data.metadata[tasksKey], "[]", 7);
      expect(JSON.parse(authoritative().value)).toEqual(seedRows);
      expect(rpcWrites).toEqual([]);
    });
  });
}

test("a participant can save their work while preserving other and legacy rows", async () => {
  await withAppState(true, async ({ call, authoritative, rpcWrites, taskStorageWrites }) => {
    const completed = { ...assignment, status: "done", completedAt: date };
    const newWork = task("planned-review", "ava", "ava", "personal");
    const response = await call("ava", { method: "POST", body: { key: tasksKey, baseRevision: 7,
      value: JSON.stringify([avaPersonal, completed, newWork]) } });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.data.value)).toEqual([avaPersonal, completed, newWork]);
    expect(response.data.updatedBy).toBe("");
    expectScopedMetadata(response.data.metadata, response.data.value, 8);
    expect(rpcWrites).toHaveLength(1);
    expect(rpcWrites[0]).toMatchObject({ p_expected_revision: 7, p_next_revision: 8, p_updated_by: "ava" });
    const persisted = JSON.parse(authoritative().value);
    expect(persisted).toHaveLength(6);
    expect(persisted).toEqual(expect.arrayContaining([avaPersonal, completed, newWork, benPersonal, ambiguousPersonal, legacyUndated]));
    expect(taskStorageWrites[0].record.value).toBe(authoritative().value);
    const peer = await call("ben", { url: `${apiPath}?keys=${tasksKey}` });
    expect(peer.status).toBe(200);
    expect(JSON.parse(peer.data.entries[tasksKey])).toEqual([completed, benPersonal]);
  });
});

for (const overlap of [false, true]) {
  test(`Home recovery uses scoped API projections and preserves private rows · overlap=${overlap}`, async () => {
    await withAppState(true, async ({ call, authoritative, rpcWrites }) => {
      const read = id => call(id, { url: `${apiPath}?keys=${tasksKey}&fresh=1` });
      const base = (await read("ava")).data;
      const done = row => ({ ...row, status: "done", completedAt: date });
      const peer = await call("ben", { method: "POST", body: { key: tasksKey, baseRevision: 7,
        value: JSON.stringify(overlap ? [benPersonal] : [benPersonal, done(assignment)]) } });
      expect(peer.status).toBe(200);
      const value = JSON.stringify(overlap ? [avaPersonal, done(assignment)] : [done(avaPersonal), assignment]);
      const stale = await call("ava", { method: "POST", body: { key: tasksKey, baseRevision: 7, value } });
      expect(stale.status).toBe(409);
      const result = await reconcileHomeWrite({
        key: tasksKey, actorId: "ava", revision: 7, minRevision: 8, isCurrent: () => true,
        base: { ...base.metadata[tasksKey], value: base.entries[tasksKey] }, value,
        read: async () => ({ ok: true, payload: (await read("ava")).data }),
        write: async body => {
          expect(body.baseRevision).toBe(8);
          expect(body.value).not.toContain(benPersonal.id);
          const saved = await call("ava", { method: "POST", body });
          return { ok: saved.status === 200, payload: saved.data };
        },
      });
      const stored = JSON.parse(authoritative().value);
      expect(stored).toEqual(expect.arrayContaining([legacyUndated, benPersonal, ambiguousPersonal]));
      expect(rpcWrites).toHaveLength(overlap ? 1 : 2);
      if (overlap) {
        expect(result).toBeUndefined();
        expect(stored).not.toContainEqual(expect.objectContaining({ id: assignment.id }));
      } else {
        expect(result?.ok).toBe(true);
        expect(JSON.parse(result.payload.value)).toEqual(expect.arrayContaining([done(avaPersonal), done(assignment)]));
        expect(JSON.parse((await read("ava")).data.entries[tasksKey])).toEqual(JSON.parse(result.payload.value));
        expect(JSON.parse((await read("ben")).data.entries[tasksKey])).toEqual([done(assignment), benPersonal]);
      }
    });
  });
}

test("removing a visible task from the list preserves private peer and archived rows", async () => {
  await withAppState(true, async ({ call, authoritative }) => {
    const response = await call("ava", { method: "POST", body: { key: tasksKey, baseRevision: 7,
      value: JSON.stringify([assignment]) } });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.data.value)).toEqual([assignment]);
    expect(JSON.parse(authoritative().value)).toEqual([assignment, benPersonal, ambiguousPersonal, legacyUndated]);
  });
});

test("batch seeding preserves an existing authoritative Home list", async () => {
  await withAppState(true, async ({ call, authoritative, rpcWrites }) => {
    const newWork = task("new-assigned-work", "ava", "ben");
    const response = await call("ava", { method: "POST", body: { entries: { [tasksKey]: JSON.stringify([newWork]) },
      metadata: { [tasksKey]: { baseRevision: 7 } } } });
    expect(response.status).toBe(200);
    expect(response.data.keys).toEqual([]);
    expect(response.data.skipped).toEqual([{ key: tasksKey, reason: expect.any(String) }]);
    expect(JSON.parse(authoritative().value)).toEqual(seedRows);
    expect(rpcWrites).toEqual([]);
  });
});

test("the first batch seed returns metadata for the new Home list", async () => {
  await withAppState(true, async ({ call, authoritative }) => {
    const newWork = task("new-assigned-work", "ava", "ben");
    const response = await call("ava", { method: "POST", body: { entries: { [tasksKey]: JSON.stringify([newWork]) } } });
    expect(response.status).toBe(200);
    expect(response.data.keys).toEqual([tasksKey]);
    const view = await call("ava", { url: `${apiPath}?keys=${tasksKey}` });
    expect(view.status).toBe(200);
    expect(JSON.parse(view.data.entries[tasksKey])).toEqual([newWork]);
    expectScopedMetadata(response.data.results[0].metadata, view.data.entries[tasksKey], 1);
    expect(JSON.parse(authoritative().value)).toEqual([newWork]);
  }, null);
});

test("legacy tasks with an explicit participant and omitted scope retain their saved shape", async () => {
  const legacy = task("legacy-assignment", "ava", "ben");
  delete legacy.scope;
  await withAppState(true, async ({ call, authoritative }) => {
    const view = await call("ava", { url: `${apiPath}?keys=${tasksKey}` });
    expect(view.status).toBe(200);
    expect(JSON.parse(view.data.entries[tasksKey])).toEqual([legacy]);
    const response = await call("ava", { method: "POST", body: { key: tasksKey, baseRevision: 7,
      value: JSON.stringify([{ ...legacy, scope: "team" }]) } });
    expect(response.status).toBe(200);
    expect(JSON.parse(authoritative().value)).toEqual([legacy]);
  }, [legacy]);
});

test("an incomplete legacy task stays saved when an owner's visible list changes", async () => {
  const incomplete = { ...task("legacy-missing-title", "ava", "ava", "personal"), title: "" };
  await withAppState(true, async ({ call, authoritative }) => {
    const view = await call("ava", { url: `${apiPath}?keys=${tasksKey}` });
    expect(JSON.parse(view.data.entries[tasksKey])).toEqual([avaPersonal]);
    const completed = { ...avaPersonal, status: "done", completedAt: date };
    const receipt = await call("ava", { method: "POST", body: { key: tasksKey, baseRevision: 7,
      value: JSON.stringify([completed]) } });
    expect(receipt.status).toBe(200);
    expect(JSON.parse(receipt.data.value)).toEqual([completed]);
    expect(JSON.parse(authoritative().value)).toEqual([completed, incomplete]);
  }, [avaPersonal, incomplete]);
});

test("stale data and atomic revision conflicts preserve the saved task lists", async () => {
  await withAppState(true, async ({ call, authoritative, rpcWrites, beforeNextWrite, taskStorageWrites }) => {
    const value = JSON.stringify([avaPersonal, { ...assignment, status: "done", completedAt: date }]);
    const stale = await call("ava", { method: "POST", body: { key: tasksKey, value, baseRevision: 6 } });
    expect(stale.status).toBe(409);
    expect(stale.data.currentRevision).toBe(7);
    expect(rpcWrites).toEqual([]);
    const newer = task("new-peer-work", "ben", "ben", "personal");
    beforeNextWrite(records => {
      const value = JSON.stringify([...seedRows, newer]);
      records.set(tasksKey, { ...records.get(tasksKey), revision: 8, value, hash: sha256(value) });
    });
    const conflict = await call("ava", { method: "POST", body: { key: tasksKey, value, baseRevision: 7 } });
    expect(conflict.status).toBe(409);
    expect(conflict.data.currentRevision).toBe(8);
    expect(JSON.parse(authoritative().value)).toEqual([...seedRows, newer]);
    expect(taskStorageWrites).toEqual([]);
  });
});

test("a complete key deletion and account metadata without a verified role leave all tasks intact", async () => {
  await withAppState(true, async ({ call, authoritative, rpcWrites, taskStorageWrites }) => {
    const before = authoritative();
    const removed = await call("other-admin", { method: "DELETE", body: { key: tasksKey, baseRevision: 7 } });
    expect(removed.status).toBe(403);
    const unauthorized = await call("unverified", { method: "POST", body: { key: tasksKey, baseRevision: 7,
      value: JSON.stringify([task("own-task", "unverified", "unverified", "personal")]) } });
    expect(unauthorized.status).toBe(403);
    expect(authoritative()).toEqual(before);
    expect(rpcWrites).toEqual([]);
    expect(taskStorageWrites).toEqual([]);
  });
});

test("Storage-only mode reads authorized tasks and reports unavailable versioned writes", async () => {
  await withAppState(false, async ({ call, authoritative, taskStorageWrites }) => {
    const before = authoritative();
    const view = await call("ava", { url: `${apiPath}?keys=${tasksKey}` });
    expect(view.status).toBe(200);
    expect(JSON.parse(view.data.entries[tasksKey])).toEqual([avaPersonal, assignment]);
    const result = await call("ava", { method: "POST", body: { key: tasksKey, baseRevision: 7,
      value: JSON.stringify([avaPersonal, { ...assignment, status: "done", completedAt: date }]) } });
    expect(result.status).toBe(503);
    expect(authoritative()).toEqual(before);
    expect(taskStorageWrites).toEqual([]);
    const news = { ...seedNews, ben: date };
    const batch = await call("ava", { method: "POST", body: { entries: { [tasksKey]: "[]", [newsKey]: JSON.stringify(news) },
      metadata: { [tasksKey]: { baseRevision: 7 }, [newsKey]: { baseRevision: 7 } } } });
    expect(batch.status).toBe(200);
    expect(batch.data.keys).toEqual([newsKey]);
    expect(batch.data.skipped).toEqual([{ key: tasksKey, reason: expect.any(String) }]);
    expect(authoritative()).toEqual(before);
    expect(taskStorageWrites).toEqual([]);
  });
});
