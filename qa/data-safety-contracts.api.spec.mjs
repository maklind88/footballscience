import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import {
  CENTRAL_APP_STATE_ENDPOINT,
  DEFAULT_CONTENT_SAFETY,
  LOCAL_CACHE_ONLY,
  REQUIRED_RECORD_FIELDS,
  SERVER_SOURCE_OF_TRUTH,
  dataSafetyContracts,
  dataSafetyRegistry,
  platformModuleRegistry,
  platformModules,
  protectedStorageKeys,
} from "../src/core/index.mjs";

const require = createRequire(import.meta.url);
const appStateHandler = require("../api/app-state.js");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
test.beforeEach(() => rateLimitBuckets.clear());

const supabaseEnvKeys = [
  "APP_STATE_DATABASE_MODE",
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_PROJECT_REF",
  "SUPABASE_PROJECT_ID",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE",
];

function snapshotEnv(keys) {
  return Object.fromEntries(keys.map((key) => [key, process.env[key]]));
}

function restoreEnv(snapshot) {
  Object.entries(snapshot).forEach(([key, value]) => {
    if (value === undefined) {
      delete process.env[key];
      return;
    }
    process.env[key] = value;
  });
}

function clearEnv(keys) {
  keys.forEach((key) => {
    delete process.env[key];
  });
}

function createMockResponse() {
  const response = {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) {
      response.headers[String(name).toLowerCase()] = value;
    },
    end(chunk = "") {
      response.body += chunk;
    },
  };
  return response;
}

async function callHandler(handler, req = {}) {
  const res = createMockResponse();
  const body = req.body;
  const request = {
    method: "GET",
    url: "/",
    headers: {},
    ...req,
  };
  if (!request[Symbol.asyncIterator]) {
    request[Symbol.asyncIterator] = async function* requestBodyIterator() {
      if (body !== undefined) {
        yield Buffer.from(String(body));
      }
    };
  }
  await handler(request, res);

  return {
    status: res.statusCode,
    headers: res.headers,
    payload: res.body ? JSON.parse(res.body) : {},
  };
}

function createAppStateStorageEntry(key, value, overrides = {}) {
  return {
    schema: "footballscience-app-state-v1",
    key,
    moduleId: dataSafetyRegistry.getByKey(key)?.moduleId || "",
    organizationId: "org-existing",
    mergePolicy: dataSafetyRegistry.getByKey(key)?.mergePolicy || "",
    value: typeof value === "string" ? value : JSON.stringify(value),
    updatedAt: "2026-05-07T00:00:00.000Z",
    updatedBy: "coach-existing",
    revision: 1,
    ...overrides,
  };
}

function createMockPlatformUser(role = "coach") {
  return {
    id: "coach-1",
    email: "coach@example.com",
    user_metadata: {
      firstName: "QA",
      lastName: "Coach",
      username: "qa.coach",
    },
    app_metadata: {
      role,
      status: "active",
    },
    created_at: "2026-05-07T00:00:00.000Z",
  };
}

function createAppStateFetchMock(initialObjects = {}, role = "coach") {
  const objects = new Map(Object.entries(initialObjects));
  const writes = [];
  const user = createMockPlatformUser(role);

  const fetchMock = async (url, options = {}) => {
    const requestUrl = String(url);
    const method = String(options.method || "GET").toUpperCase();

    if (requestUrl.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify(user), { status: 200 });
    }

    if (requestUrl.includes("/auth/v1/admin/users/coach-1")) {
      return new Response(JSON.stringify(user), { status: 200 });
    }

    if (requestUrl.endsWith("/storage/v1/bucket/footballscience-app-state")) {
      return new Response(JSON.stringify({ id: "footballscience-app-state" }), { status: 200 });
    }

    const objectMarker = "/storage/v1/object/footballscience-app-state/";
    const objectMarkerIndex = requestUrl.indexOf(objectMarker);
    if (objectMarkerIndex >= 0) {
      const objectPath = decodeURIComponent(requestUrl.slice(objectMarkerIndex + objectMarker.length).split("?", 1)[0]);
      if (method === "GET") {
        if (!objects.has(objectPath)) {
          return new Response("{}", { status: 404 });
        }
        return new Response(JSON.stringify(objects.get(objectPath)), { status: 200 });
      }

      if (method === "PUT" || method === "POST") {
        const entry = JSON.parse(String(options.body || "{}"));
        objects.set(objectPath, entry);
        writes.push({ method, objectPath, entry });
        return new Response(JSON.stringify({ Key: objectPath }), { status: 200 });
      }

      if (method === "DELETE") {
        objects.delete(objectPath);
        writes.push({ method, objectPath, entry: null });
        return new Response(JSON.stringify({ Key: objectPath }), { status: 200 });
      }
    }

    return new Response(JSON.stringify({ message: `Unexpected request: ${requestUrl}` }), { status: 500 });
  };

  return { fetchMock, objects, writes };
}

test("data safety registry covers every protected module storage key", () => {
  expect(dataSafetyRegistry.assertStorageKeyCoverage(protectedStorageKeys)).toBe(true);
  expect(dataSafetyRegistry.assertModuleCoverage(platformModules)).toBe(true);
  expect(dataSafetyRegistry.assertRequiredContractFields()).toBe(true);
  expect(platformModuleRegistry.assertDataSafetyCoverage()).toBe(true);
});

test("every module contract uses the central save pipeline and cache-only browser storage", () => {
  const seenKeys = new Set();

  for (const contract of dataSafetyContracts) {
    expect(seenKeys.has(contract.key), `${contract.key} should have one owner`).toBe(false);
    seenKeys.add(contract.key);
    expect(contract.saveEndpoint).toBe(CENTRAL_APP_STATE_ENDPOINT);
    expect(contract.sourceOfTruth).toBe(SERVER_SOURCE_OF_TRUTH);
    expect(contract.localPersistence).toBe(LOCAL_CACHE_ONLY);
    expect(contract.contentSafety).toMatchObject(DEFAULT_CONTENT_SAFETY);
    expect(contract.requiresOrganizationId).toBe(true);
    expect(contract.scope.tenancy).toBe("organization");
    expect(contract.mergePolicy).toBeTruthy();
    expect(contract.revision).toMatchObject({
      required: true,
      strategy: "server-increment",
    });
    for (const field of REQUIRED_RECORD_FIELDS) {
      expect(contract.requiredFields).toContain(field);
    }
  }
});

test("central app-state rejects executable user content before writing module state", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-schedule-v1";
  const path = `global/${key}.json`;
  const storage = createAppStateFetchMock();
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({
        key,
        value: JSON.stringify({
          events: [{ id: "unsafe", title: "<img src=x onerror=alert(1)>Match" }],
        }),
      }),
    });

    expect(response.status).toBe(400);
    expect(response.payload.reason).toContain("blocked executable content");
    expect(storage.writes.some((write) => write.objectPath === path)).toBe(false);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state rejects prototype pollution keys before writing module state", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-schedule-v1";
  const path = `global/${key}.json`;
  const storage = createAppStateFetchMock();
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({
        key,
        value: '{"events":[],"__proto__":{"polluted":true}}',
      }),
    });

    expect(response.status).toBe(400);
    expect(response.payload.reason).toContain("not allowed in central state");
    expect(storage.writes.some((write) => write.objectPath === path)).toBe(false);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state increments revision and stamps module safety metadata", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-schedule-v1";
  const path = `global/${key}.json`;
  const storage = createAppStateFetchMock({
    [path]: createAppStateStorageEntry(key, { events: [{ id: "existing", title: "Existing" }] }, { revision: 2 }),
  });
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({
        key,
        value: JSON.stringify({ events: [{ id: "new", title: "New" }] }),
        metadata: {
          baseRevision: 2,
        },
      }),
    });

    expect(response.status).toBe(200);
    expect(response.payload).toMatchObject({
      ok: true,
      key,
      revision: 3,
      organizationId: "org-existing",
      moduleId: "schedule",
    });
    expect(response.payload.metadata).toMatchObject({
      revision: 3,
      organizationId: "org-existing",
      moduleId: "schedule",
      mergePolicy: "revision-guarded-last-write",
    });
    const scheduleWrite = storage.writes.find((write) => write.objectPath === path);
    expect(scheduleWrite.entry).toMatchObject({
      key,
      revision: 3,
      organizationId: "org-existing",
      moduleId: "schedule",
      sourceOfTruth: SERVER_SOURCE_OF_TRUTH,
      localPersistence: LOCAL_CACHE_ONLY,
      savePipeline: "central-app-state",
    });
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state rejects stale versioned writes before overwriting newer module data", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-schedule-v1";
  const path = `global/${key}.json`;
  const storage = createAppStateFetchMock({
    [path]: createAppStateStorageEntry(key, { events: [{ id: "newer", title: "Newer central value" }] }, { revision: 5 }),
  });
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({
        key,
        value: JSON.stringify({ events: [{ id: "stale", title: "Old tab value" }] }),
        metadata: {
          baseRevision: 4,
        },
      }),
    });

    expect(response.status).toBe(409);
    expect(response.payload).toMatchObject({
      ok: false,
      currentRevision: 5,
    });
    expect(response.payload.reason).toContain("central state is already newer");
    expect(storage.writes.some((write) => write.objectPath === path)).toBe(false);
    expect(JSON.parse(storage.objects.get(path).value).events[0].title).toBe("Newer central value");
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state rejects unversioned writes once module data exists", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-schedule-v1";
  const path = `global/${key}.json`;
  const storage = createAppStateFetchMock({
    [path]: createAppStateStorageEntry(key, { events: [{ id: "safe", title: "Central value" }] }, { revision: 5 }),
  });
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({
        key,
        value: JSON.stringify({ events: [{ id: "old", title: "Old client value" }] }),
      }),
    });

    expect(response.status).toBe(409);
    expect(response.payload).toMatchObject({
      ok: false,
      currentRevision: 5,
      missingBaseRevision: true,
    });
    expect(response.payload.reason).toContain("current central revision");
    expect(storage.writes.some((write) => write.objectPath === path)).toBe(false);
    expect(JSON.parse(storage.objects.get(path).value).events[0].title).toBe("Central value");
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state lets only Team admins update their own team logo through delegation", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-platform-structure-v1";
  const path = `global/${key}.json`;
  const hubKey = "football-workspace-hub-v3";
  const previousStructure = {
    version: 1,
    activeClubId: "club-ncc",
    activeTeamId: "team-ncc-first",
    clubs: [{ id: "club-ncc", name: "North Carolina Courage", shortName: "NCC", status: "active" }],
    teams: [
      {
        id: "team-ncc-first",
        clubId: "club-ncc",
        name: "North Carolina Courage",
        shortName: "NCC",
        logoUrl: "data:image/webp;base64,b2xk",
        level: "First Team",
        season: "2026",
        status: "active",
      },
      {
        id: "team-reserve",
        clubId: "club-ncc",
        name: "Reserve Team",
        logoUrl: "data:image/webp;base64,b2xk",
      },
    ],
    memberships: [],
  };
  const svgLogo =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="#123" d="M0 0h10v10H0z"/></svg>');
  const nextStructure = {
    ...previousStructure,
    teams: previousStructure.teams.map((team) =>
      team.id === "team-ncc-first" ? { ...team, logoUrl: svgLogo } : team
    ),
  };
  const initialObjects = {
    [path]: createAppStateStorageEntry(key, previousStructure, { revision: 2 }),
    [`global/${hubKey}.json`]: createAppStateStorageEntry(hubKey, {
      workspaceAccess: { staff: { view: ["analyst", "coach"], edit: ["analyst"] } },
    }),
  };
  const saveLogo = (role, structure) => callHandler(appStateHandler, {
    method: "POST",
    url: "/api/app-state",
    headers: { authorization: `Bearer logo-update-${role}` },
    body: JSON.stringify({ key, value: JSON.stringify(structure), metadata: { baseRevision: 2 } }),
  });

  try {
    for (const role of ["coach", "analyst"]) {
      const staffMember = createAppStateFetchMock(initialObjects, role);
      global.fetch = staffMember.fetchMock;
      const denied = await saveLogo(role, nextStructure);
      expect(denied.status).toBe(403);
      expect(denied.payload.reason).toBe("You do not have edit access for Team.");
      expect(staffMember.writes.some((write) => write.objectPath === path)).toBe(false);
    }

    const teamAdmin = createAppStateFetchMock(initialObjects, "team-admin");
    global.fetch = teamAdmin.fetchMock;
    const otherTeam = await saveLogo("team-admin", {
      ...previousStructure,
      teams: previousStructure.teams.map((team) =>
        team.id === "team-reserve" ? { ...team, logoUrl: svgLogo } : team
      ),
    });
    expect(otherTeam.status).toBe(403);
    expect(otherTeam.payload.reason).toBe("You can only update your own team logo.");
    expect(teamAdmin.writes.some((write) => write.objectPath === path)).toBe(false);

    const response = await saveLogo("team-admin", nextStructure);
    expect(response.status).toBe(200);
    expect(response.payload).toMatchObject({
      ok: true,
      key,
      revision: 3,
      merged: true,
    });
    const structureWrite = teamAdmin.writes.find((write) => write.objectPath === path);
    expect(JSON.parse(structureWrite.entry.value)).toEqual(nextStructure);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state rejects delegated platform structure changes beyond team logo", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-platform-structure-v1";
  const path = `global/${key}.json`;
  const previousStructure = {
    version: 1,
    activeClubId: "club-ncc",
    activeTeamId: "team-ncc-first",
    clubs: [{ id: "club-ncc", name: "North Carolina Courage", shortName: "NCC", status: "active" }],
    teams: [
      {
        id: "team-ncc-first",
        clubId: "club-ncc",
        name: "North Carolina Courage",
        shortName: "NCC",
        logoUrl: "data:image/webp;base64,b2xk",
        level: "First Team",
        season: "2026",
        status: "active",
      },
    ],
    memberships: [],
  };
  const nextStructure = {
    ...previousStructure,
    teams: previousStructure.teams.map((team) => ({ ...team, name: "Changed Team Name" })),
  };
  const storage = createAppStateFetchMock(
    {
      [path]: createAppStateStorageEntry(key, previousStructure, { revision: 2 }),
    },
    "team-admin"
  );
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer structure-change-token",
      },
      body: JSON.stringify({
        key,
        value: JSON.stringify(nextStructure),
        metadata: { baseRevision: 2 },
      }),
    });

    expect(response.status).toBe(403);
    expect(response.payload.reason).toContain("Only the active team logo");
    expect(storage.writes.some((write) => write.objectPath === path)).toBe(false);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state rejects unversioned deletes once module data exists", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-schedule-v1";
  const path = `global/${key}.json`;
  const storage = createAppStateFetchMock({
    [path]: createAppStateStorageEntry(key, { events: [{ id: "safe", title: "Central value" }] }, { revision: 5 }),
  });
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "DELETE",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({ key }),
    });

    expect(response.status).toBe(409);
    expect(response.payload).toMatchObject({
      ok: false,
      currentRevision: 5,
      missingBaseRevision: true,
    });
    expect(storage.writes.some((write) => write.objectPath === path && write.method === "DELETE")).toBe(false);
    expect(JSON.parse(storage.objects.get(path).value).events[0].title).toBe("Central value");
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state blocks empty Medical saves from wiping clinical history", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-medical-team-v1";
  const path = `global/${key}.json`;
  const existingMedicalState = {
    selectedDate: "2026-05-15",
    players: [{ id: "player-1", name: "Protected Player" }],
    records: [{ id: "record-1", playerId: "player-1", date: "2026-05-15", participation: 25 }],
    injuryPlans: [{ id: "plan-1", playerId: "player-1", startDate: "2026-05-01", endDate: "2026-06-01" }],
  };
  const storage = createAppStateFetchMock(
    {
      [path]: createAppStateStorageEntry(key, existingMedicalState, { revision: 0 }),
    },
    "admin"
  );
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({
        key,
        value: JSON.stringify({
          selectedDate: "2026-05-15",
          players: [{ id: "player-1", name: "Protected Player" }],
          records: [],
          injuryPlans: [],
        }),
        metadata: {
          baseRevision: 0,
        },
      }),
    });

    expect(response.status).toBe(409);
    expect(response.payload).toMatchObject({
      ok: false,
      clinicalReductionBlocked: true,
    });
    expect(response.payload.reason).toContain("remove all clinical records");
    expect(storage.writes.some((write) => write.objectPath === path)).toBe(false);
    expect(JSON.parse(storage.objects.get(path).value).records).toHaveLength(1);
    expect(JSON.parse(storage.objects.get(path).value).injuryPlans).toHaveLength(1);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

test("central app-state merges stale Medical saves without dropping availability plans", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const key = "football-medical-team-v1";
  const path = `global/${key}.json`;
  const existingMedicalState = {
    selectedDate: "2026-05-16",
    selectedPlayerId: "player-1",
    players: [{ id: "player-1", name: "Protected Player", updatedAt: "2026-05-07T12:05:00.000Z" }],
    records: [
      {
        id: "record-central",
        playerId: "player-1",
        date: "2026-05-16",
        participation: 75,
        updatedAt: "2026-05-07T12:05:00.000Z",
      },
    ],
    injuryPlans: [
      {
        id: "plan-central",
        playerId: "player-1",
        injuryType: "Central protected plan",
        startDate: "2026-05-01",
        endDate: "2026-05-21",
        updatedAt: "2026-05-07T12:05:00.000Z",
      },
    ],
  };
  const staleIncomingMedicalState = {
    selectedDate: "2026-05-17",
    selectedPlayerId: "player-1",
    players: [{ id: "player-1", name: "Protected Player", updatedAt: "2026-05-07T12:00:00.000Z" }],
    records: [
      {
        id: "record-new",
        playerId: "player-1",
        date: "2026-05-17",
        participation: 50,
        updatedAt: "2026-05-07T12:10:00.000Z",
      },
    ],
    injuryPlans: [
      {
        id: "plan-new",
        playerId: "player-1",
        injuryType: "New medical plan from stale tab",
        startDate: "2026-05-17",
        endDate: "2026-06-14",
        updatedAt: "2026-05-07T12:10:00.000Z",
      },
    ],
  };
  const storage = createAppStateFetchMock(
    {
      [path]: createAppStateStorageEntry(key, existingMedicalState, { revision: 3 }),
    },
    "medical"
  );
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({
        key,
        value: JSON.stringify(staleIncomingMedicalState),
        metadata: {
          baseRevision: 2,
        },
      }),
    });

    expect(response.status).toBe(200);
    expect(response.payload).toMatchObject({
      ok: true,
      key,
      merged: true,
    });
    expect(response.payload.metadata).toMatchObject({
      revision: 4,
      mergePolicy: "record-timestamp-merge",
    });

    const storedState = JSON.parse(storage.objects.get(path).value);
    expect(storedState.records.map((record) => record.id).sort()).toEqual(["record-central", "record-new"]);
    expect(storedState.injuryPlans.map((plan) => plan.id).sort()).toEqual(["plan-central", "plan-new"]);
    expect(storedState.selectedDate).toBe("2026-05-17");
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});

for (const scenario of [
  { name: "future recommendation", field: "records", existing: { participation: 25 }, incoming: { participation: 100 }, expected: { participation: 25 } },
  { name: "future plan", field: "injuryPlans", existing: { participation: 25 }, incoming: { participation: 100 }, expected: { participation: 25 } },
  { name: "equal edit times", field: "records", incomingTime: "2026-10-03T11:00:00Z", existing: { participation: 25 }, incoming: { participation: 100 }, expected: { participation: 25 } },
  { name: "newer sync bookkeeping", field: "records", existing: { participation: 25 }, incoming: { participation: 100, lastDatabaseSyncAt: "2026-10-04T12:00:00Z" }, expected: { participation: 25 } },
  { name: "archived record with later stale edit", field: "records", incomingTime: "2026-10-04T12:00:00Z", existing: { archivedAt: "2026-10-03T11:00:00Z" }, incoming: { archivedAt: "" }, expected: { archivedAt: "2026-10-03T11:00:00Z" } },
  { name: "deleted plan with later stale edit", field: "injuryPlans", incomingTime: "2026-10-04T12:00:00Z", existing: { deletedAt: "2026-10-03T11:00:00Z" }, incoming: { deletedAt: "" }, expected: { deletedAt: "2026-10-03T11:00:00Z" } },
  { name: "genuinely newer edit", field: "records", incomingTime: "2026-10-03T12:00:00Z", existing: { participation: 25 }, incoming: { participation: 50 }, expected: { participation: 50 } },
  { name: "current revision explicit restore", field: "records", baseRevision: 8, incomingTime: "2026-10-03T12:00:00Z", existing: { archivedAt: "2026-10-03T11:00:00Z" }, incoming: { archivedAt: "" }, expected: { archivedAt: "" } },
]) {
test(`Medical save preserves version semantics: ${scenario.name}`, async () => {
  const env = snapshotEnv(supabaseEnvKeys), originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  Object.assign(process.env, { SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "anon-test-key", SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key" });
  const key = "football-medical-team-v1", path = `global/${key}.json`;
  const item = { id: "version-test", playerId: "player-1", date: "2026-10-20", startDate: "2026-10-20", createdAt: "2026-10-01T09:00:00Z" };
  const state = (value) => ({ players: [{ id: "player-1", name: "Synthetic Player" }], records: [], injuryPlans: [], [scenario.field]: [value] });
  const storage = createAppStateFetchMock({ [path]: createAppStateStorageEntry(key, state({ ...item, updatedAt: "2026-10-03T11:00:00Z", ...scenario.existing }), { revision: 8 }) }, "medical");
  global.fetch = storage.fetchMock;
  try {
    const response = await callHandler(appStateHandler, { method: "POST", url: "/api/app-state", headers: { authorization: "Bearer test-access-token" },
      body: JSON.stringify({ key, value: JSON.stringify(state({ ...item, updatedAt: scenario.incomingTime || "2026-10-03T10:00:00Z", ...scenario.incoming })), metadata: { baseRevision: scenario.baseRevision ?? 7 } }),
    });
    expect(response.status).toBe(200);
    expect(JSON.parse(storage.objects.get(path).value)[scenario.field][0]).toMatchObject(scenario.expected);
    expect(JSON.parse(response.payload.value)[scenario.field][0]).toMatchObject(scenario.expected);
  } finally { global.fetch = originalFetch; restoreEnv(env); }
});
}

test("central app-state batch entries skip keys the actor cannot edit instead of failing the whole seed", async () => {
  const env = snapshotEnv(supabaseEnvKeys);
  const originalFetch = global.fetch;
  clearEnv(supabaseEnvKeys);
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const scheduleKey = "football-schedule-v1";
  const medicalKey = "football-medical-team-v1";
  const schedulePath = `global/${scheduleKey}.json`;
  const medicalPath = `global/${medicalKey}.json`;
  const scheduleValue = JSON.stringify({ events: [{ id: "match-1", title: "First team fixture" }] });
  const medicalValue = JSON.stringify({ records: [], injuryPlans: [], selectedDate: "2026-05-17" });

  // A coach's browser can legitimately hold a locally-seeded default value
  // for a workspace (Medical) that the coach role never has edit access to.
  // First-time hydration bundles every locally-cached key into one seed
  // request; that one inapplicable key must not block the coach's own
  // Schedule data (or any other authorized key) from being saved centrally.
  const storage = createAppStateFetchMock({}, "coach");
  global.fetch = storage.fetchMock;

  try {
    const response = await callHandler(appStateHandler, {
      method: "POST",
      url: "/api/app-state",
      headers: {
        authorization: "Bearer test-access-token",
      },
      body: JSON.stringify({
        entries: {
          [scheduleKey]: scheduleValue,
          [medicalKey]: medicalValue,
        },
      }),
    });

    expect(response.status).toBe(200);
    expect(response.payload.ok).toBe(true);
    expect(response.payload.keys).toEqual([scheduleKey]);
    expect(response.payload.skipped).toEqual([
      { key: medicalKey, reason: "You do not have edit access for medical-team." },
    ]);

    expect(storage.objects.has(schedulePath)).toBe(true);
    expect(storage.objects.has(medicalPath)).toBe(false);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(env);
  }
});
