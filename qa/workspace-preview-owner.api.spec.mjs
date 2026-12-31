import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { getCurrentActor } = require("../api/_lib/supabase-admin.js");
const adminUsersHandler = require("../api/admin-users.js");
const skunks = require("../api/skunks.js");

const ownerId = "9a722159-f2dc-4ff5-a69f-249d91b22983";
const otherAdminId = "1607903f-55fe-4742-a373-c5fc4d457307";
const authUrl = "https://workspace-preview-auth.invalid";
const ownerEnvKey = "PLATFORM_PREVIEW_OWNER_USER_ID";
const activeAdmin = { role: "admin", status: "active" };

const accessCases = [
  { title: "configured active platform owner", owner: ownerId, id: ownerId, appMetadata: activeAdmin, allowed: true },
  { title: "owner with a trusted admin alias", owner: ownerId, id: ownerId, appMetadata: { ...activeAdmin, role: "platform owner" }, allowed: true },
  { title: "different global admin", owner: ownerId, id: otherAdminId, appMetadata: activeAdmin, allowed: false },
  {
    title: "configured subject with a role in user metadata only",
    owner: ownerId,
    id: ownerId,
    appMetadata: { status: "active" },
    userMetadata: { role: "admin", canPreviewWorkspaces: true },
    allowed: false,
  },
  { title: "paused owner", owner: ownerId, id: ownerId, appMetadata: { ...activeAdmin, status: "paused" }, allowed: false },
  { title: "missing owner configuration", id: ownerId, appMetadata: activeAdmin, allowed: false },
  { title: "malformed owner configuration", owner: `${ownerId},${otherAdminId}`, id: ownerId, appMetadata: activeAdmin, allowed: false },
];

async function withMockAuth(scenario, run) {
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    [ownerEnvKey]: process.env[ownerEnvKey],
  };
  const calls = [];

  try {
    process.env.SUPABASE_URL = authUrl;
    process.env.SUPABASE_ANON_KEY = "workspace-preview-test-key";
    process.env.SUPABASE_SECRET_KEY = "workspace-preview-test-secret";
    if (scenario.owner === undefined) delete process.env[ownerEnvKey];
    else process.env[ownerEnvKey] = scenario.owner;

    globalThis.fetch = async (url, options) => {
      calls.push({ url, method: options.method, authorization: options.headers.Authorization });
      return Response.json({ id: scenario.id, app_metadata: scenario.appMetadata, user_metadata: scenario.userMetadata });
    };
    await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function readCurrentProfile(authorization = "") {
  const req = { method: "GET", url: "/api/admin-users?me=1", headers: { authorization } };
  const headers = new Map();
  const res = {
    statusCode: 0,
    setHeader: (name, value) => headers.set(name.toLowerCase(), value),
    end(value) { this.body = JSON.parse(value); },
  };
  await adminUsersHandler(req, res);
  return { body: res.body, headers, status: res.statusCode };
}

for (const [index, scenario] of accessCases.entries()) {
  test(`workspace preview access for ${scenario.title}`, async () => {
    const authorization = `Bearer workspace-preview-test-${index}`;
    await withMockAuth(scenario, async (calls) => {
      const actor = await getCurrentActor(authorization);
      expect(calls).toEqual([{ url: `${authUrl}/auth/v1/user`, method: "GET", authorization }]);
      expect(actor).toMatchObject({ id: scenario.id, canPreviewWorkspaces: scenario.allowed });
    });
  });
}

for (const { title, id, allowed } of [accessCases[0], accessCases[2]]) {
  test(`profile returns a private workspace preview decision for ${title}`, async () => {
    const authorization = `Bearer workspace-preview-profile-${allowed}`;
    await withMockAuth({ owner: ownerId, id, appMetadata: activeAdmin }, async (calls) => {
      const { body, headers, status } = await readCurrentProfile(authorization);
      expect(calls).toEqual([{ url: `${authUrl}/auth/v1/user`, method: "GET", authorization }]);
      expect(status).toBe(200);
      expect(headers.get("cache-control")).toBe("private, no-store");
      expect(body).toMatchObject({ ok: true, canPreviewWorkspaces: allowed, user: { id } });
      expect(body.payload).toEqual({ user: body.user });
      expect(body.user).not.toHaveProperty("canPreviewWorkspaces");
      if (!allowed) expect(JSON.stringify(body)).not.toContain(ownerId);
    });
  });
}

for (const role of ["admin", "club-admin", "team-admin", "coach", "analyst"]) {
  test("Skunk Room refuses non-owner " + role + " before team or assignment lookups", async () => {
    const other = { id: otherAdminId, owner: ownerId, appMetadata: { role, status: "active" },
      userMetadata: { canPreviewWorkspaces: true } };
    await withMockAuth(other, async calls => {
      for (const [method, query] of [["GET", ""], ["GET", "&setup=1"], ["POST", ""]]) {
        const req = { method, url: "/api/skunks?actorId=" + other.id + "&teamId=" + ownerId + query,
          headers: { authorization: "Bearer skunk-test-" + role }, body: { type: "create", canPreviewWorkspaces: true } };
        const res = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
        await skunks(req, res);
        expect(res.statusCode).toBe(403);
        expect(res.body.ok).toBe(false);
      }
      expect(calls.map(c => c.url)).toEqual(Array(3).fill(authUrl + "/auth/v1/user"));
    });
  });
}

test("profile rejects workspace preview decisions without authentication", async () => {
  await withMockAuth({ owner: ownerId }, async (calls) => {
    const { body, status } = await readCurrentProfile();
    expect(status).toBe(401);
    expect(body).not.toHaveProperty("canPreviewWorkspaces");
    expect(calls).toEqual([]);
  });
});
