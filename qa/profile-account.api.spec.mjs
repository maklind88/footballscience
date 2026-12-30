import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const adminUsersHandler = require("../api/admin-users.js");
const profileImageHandler = require("../api/profile-image.js");
const sendResetHandler = require("../api/send-reset.js");
const { normalizePlatformUser, normalizeProfilePayload } = require("../api/_lib/supabase-admin.js");

const supabaseEnvKeys = [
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

function createAuthUser(metadata = {}) {
  return {
    id: "user-1",
    email: "coach@example.com",
    user_metadata: {
      firstName: "Coach",
      lastName: "One",
      username: "coach.one",
      title: "Coach",
      department: "Football",
      team: "North Carolina Courage",
      ...metadata,
    },
    app_metadata: {
      role: "admin",
      status: "active",
    },
    created_at: "2026-05-07T00:00:00.000Z",
    updated_at: "2026-05-07T00:00:00.000Z",
  };
}

test("profile metadata rejects new inline images but legacy profile reads still show them", () => {
  const inlineImage = "data:image/png;base64,aaaa";

  expect(normalizeProfilePayload({ profileImageUrl: inlineImage }).profileImageUrl).toBe("");
  expect(normalizePlatformUser(createAuthUser({ profileImageUrl: inlineImage })).profileImageUrl).toBe(inlineImage);
});

test("profile metadata keeps all profile image aliases in sync", () => {
  const publicUrl =
    "https://project.supabase.co/storage/v1/object/public/footballscience-profile-images/users/user-1/avatar.png";
  const payload = normalizeProfilePayload({ avatar_url: publicUrl });

  expect(payload.profileImageUrl).toBe(publicUrl);
  expect(payload.profile_image_url).toBe(publicUrl);
  expect(payload.avatarUrl).toBe(publicUrl);
  expect(payload.avatar_url).toBe(publicUrl);
});

test("profile image API uploads to storage and stores only a public URL in auth metadata", async () => {
  const envSnapshot = snapshotEnv(supabaseEnvKeys);
  const fetchSnapshot = globalThis.fetch;
  const updatePayloads = [];
  const uploadedObjects = [];

  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const currentUser = createAuthUser({
    profileImageUrl: "https://project.supabase.co/storage/v1/object/public/footballscience-profile-images/users/user-1/old.png",
  });
  globalThis.fetch = async (url, options = {}) => {
    const requestUrl = String(url);
    const method = String(options.method || "GET").toUpperCase();

    if (requestUrl.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify(currentUser), { status: 200 });
    }

    if (requestUrl.includes("/auth/v1/admin/users/user-1") && method === "GET") {
      return new Response(JSON.stringify(currentUser), { status: 200 });
    }

    if (requestUrl.includes("/auth/v1/admin/users/user-1") && method === "PUT") {
      const payload = JSON.parse(String(options.body || "{}"));
      updatePayloads.push(payload);
      return new Response(
        JSON.stringify({
          ...currentUser,
          email: payload.email || currentUser.email,
          user_metadata: payload.user_metadata,
          app_metadata: payload.app_metadata,
          updated_at: "2026-05-07T01:00:00.000Z",
        }),
        { status: 200 }
      );
    }

    if (requestUrl.includes("/storage/v1/bucket/footballscience-profile-images") && method === "GET") {
      return new Response(JSON.stringify({ message: "Not found" }), { status: 404 });
    }

    if (requestUrl.endsWith("/storage/v1/bucket") && method === "POST") {
      return new Response(JSON.stringify({ id: "footballscience-profile-images" }), { status: 200 });
    }

    if (requestUrl.includes("/storage/v1/object/footballscience-profile-images/") && method === "POST") {
      uploadedObjects.push({ url: requestUrl, body: options.body, contentType: options.headers?.get?.("Content-Type") });
      return new Response(JSON.stringify({ Key: "avatar.png" }), { status: 200 });
    }

    if (requestUrl.includes("/storage/v1/bucket/footballscience-app-state") && method === "GET") {
      return new Response(JSON.stringify({ id: "footballscience-app-state", public: false }), { status: 200 });
    }

    if (requestUrl.includes("/storage/v1/object/footballscience-app-state/") && method === "GET") {
      return new Response(JSON.stringify({ message: "Not found" }), { status: 404 });
    }

    if (requestUrl.includes("/storage/v1/object/footballscience-app-state/") && (method === "PUT" || method === "POST")) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: `Unexpected ${method} ${requestUrl}` }), { status: 500 });
  };

  try {
    const imageDataUrl = `data:image/png;base64,${Buffer.from("profile-image").toString("base64")}`;
    const response = await callHandler(profileImageHandler, {
      method: "POST",
      url: "/api/profile-image",
      headers: { authorization: "Bearer user-token" },
      body: JSON.stringify({
        userId: "user-1",
        imageDataUrl,
        profile: {
          firstName: "Updated",
          lastName: "Coach",
          team: "Central Team",
        },
      }),
    });

    expect(response.status).toBe(200);
    expect(response.payload.ok).toBe(true);
    expect(response.payload.profileImageUrl).toMatch(
      /^https:\/\/project\.supabase\.co\/storage\/v1\/object\/public\/footballscience-profile-images\/users\/user-1\/avatar-/
    );
    expect(uploadedObjects).toHaveLength(1);
    expect(updatePayloads).toHaveLength(1);
    expect(updatePayloads[0].user_metadata.profileImageUrl).toBe(response.payload.profileImageUrl);
    expect(updatePayloads[0].user_metadata.profile_image_url).toBe(response.payload.profileImageUrl);
    expect(updatePayloads[0].user_metadata.avatarUrl).toBe(response.payload.profileImageUrl);
    expect(updatePayloads[0].user_metadata.avatar_url).toBe(response.payload.profileImageUrl);
    expect(updatePayloads[0].user_metadata.profileImageUrl).not.toContain("data:image");
    expect(JSON.stringify(updatePayloads[0])).not.toContain(imageDataUrl);
    expect(updatePayloads[0].user_metadata.firstName).toBe("Updated");
    expect(updatePayloads[0].app_metadata.role).toBe("admin");
  } finally {
    globalThis.fetch = fetchSnapshot;
    restoreEnv(envSnapshot);
  }
});

test("admin cannot accidentally remove their own admin role or pause their own account", async () => {
  const envSnapshot = snapshotEnv(supabaseEnvKeys);
  const fetchSnapshot = globalThis.fetch;
  const updatePayloads = [];

  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const currentUser = createAuthUser();
  globalThis.fetch = async (url, options = {}) => {
    const requestUrl = String(url);
    const method = String(options.method || "GET").toUpperCase();

    if (requestUrl.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify(currentUser), { status: 200 });
    }

    if (requestUrl.includes("/auth/v1/admin/users/user-1") && method === "GET") {
      return new Response(JSON.stringify(currentUser), { status: 200 });
    }

    if (requestUrl.includes("/auth/v1/admin/users/user-1") && method === "PUT") {
      const payload = JSON.parse(String(options.body || "{}"));
      updatePayloads.push(payload);
      return new Response(
        JSON.stringify({
          ...currentUser,
          user_metadata: payload.user_metadata,
          app_metadata: payload.app_metadata,
        }),
        { status: 200 }
      );
    }

    if (requestUrl.includes("/storage/v1/bucket/footballscience-app-state") && method === "GET") {
      return new Response(JSON.stringify({ id: "footballscience-app-state", public: false }), { status: 200 });
    }

    if (requestUrl.includes("/storage/v1/object/footballscience-app-state/") && method === "GET") {
      return new Response(JSON.stringify({ message: "Not found" }), { status: 404 });
    }

    if (requestUrl.includes("/storage/v1/object/footballscience-app-state/") && (method === "PUT" || method === "POST")) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: `Unexpected ${method} ${requestUrl}` }), { status: 500 });
  };

  try {
    const response = await callHandler(adminUsersHandler, {
      method: "PUT",
      url: "/api/admin-users?userId=user-1",
      headers: { authorization: "Bearer user-token" },
      body: JSON.stringify({
        firstName: "Still",
        lastName: "Admin",
        role: "coach",
        status: "paused",
      }),
    });

    expect(response.status).toBe(200);
    expect(response.payload.user.role).toBe("admin");
    expect(response.payload.user.status).toBe("active");
    expect(updatePayloads[0].app_metadata.role).toBe("admin");
    expect(updatePayloads[0].app_metadata.status).toBe("active");
  } finally {
    globalThis.fetch = fetchSnapshot;
    restoreEnv(envSnapshot);
  }
});

test("FS Player library assignment is admin-only, team verified, reversible and independent of user-editable metadata", async () => {
  const { videoActor } = require("../api/_lib/video-analysis-staff-library.js");
  const env = snapshotEnv(supabaseEnvKeys);
  const fetchSnapshot = globalThis.fetch;
  Object.assign(process.env, {
    SUPABASE_URL:"https://library.example.test", SUPABASE_ANON_KEY:"anon-test", SUPABASE_SERVICE_ROLE_KEY:"service-test",
  });
  const uuid = () => crypto.randomUUID();
  const manager = { ...createAuthUser(), id:uuid() };
  const clubId = "club-north-carolina-courage", teamId = "team-north-carolina-courage";
  const staff = { ...createAuthUser({ clubId, teamId, fsPlayerLibrary:"ncc-first" }), id:uuid(),
    app_metadata:{ role:"analyst", status:"active" } };
  const team = { id:uuid(), club_id:uuid(), organization_id:uuid(), legacy_team_id:teamId, status:"active" };
  const org = { id:team.organization_id, status:"active", metadata:{ legacyOrganization:"football-science-live" } };
  const membership = { id:uuid(), organization_id:org.id, status:"active", scope:"organization", role:"admin", accepted_at:"2026-01-01" };
  const rows = {
    platform_memberships:[membership], platform_user_profiles:[{ status:"active", primary_team_id:team.id, primary_club_id:team.club_id }],
    platform_organizations:[org], platform_teams:[team], platform_module_migration_checkpoints:[],
    platform_clubs:[{ id:team.club_id, organization_id:org.id, status:"active" }],
  };
  const writes = [];
  let caller = manager;
  globalThis.fetch = async (url, options = {}) => {
    const { pathname } = new URL(url);
    const table = pathname.split("/").pop();
    if (pathname === "/auth/v1/user") return Response.json(caller);
    if (pathname.startsWith("/auth/v1/admin/users/")) {
      if (options.method === "PUT") {
        expect(table).toBe(staff.id);
        writes.push(JSON.parse(options.body));
        Object.assign(staff, writes.at(-1));
      }
      return Response.json(table === staff.id ? staff : manager);
    }
    if (rows[table]) return Response.json(rows[table]);
    if (table === "performance_player_accounts" || table.includes("audit")) return Response.json([]);
    throw new Error("Unexpected fixture route " + pathname);
  };
  const save = (values = { fsPlayerLibrary:"ncc-first" }) => callHandler(adminUsersHandler, {
    method:"PUT", url:"/api/admin-users?id=" + staff.id,
    headers:{ authorization:"Bearer test-" + uuid() }, body:JSON.stringify(values),
  });
  const actor = () => ({ ...normalizePlatformUser(staff), appMetadataRole:staff.app_metadata.role });
  try {
    expect(videoActor(actor()).teamId).toBe(teamId);
    caller = staff;
    expect((await save()).status).toBe(403);
    caller = manager;
    for (const invalid of [{ fsPlayerLibrary:"unrelated" }, { fsPlayerLibrary:"ncc-first", role:"guest" },
      { fsPlayerLibrary:"ncc-first", teamId:"other" }]) expect((await save(invalid)).status).toBe(403);
    membership.accepted_at = null;
    expect((await save()).status).toBe(403);
    membership.accepted_at = "2026-01-01";
    org.metadata.legacyOrganization = "another";
    expect((await save()).status).toBe(403);
    org.metadata.legacyOrganization = "football-science-live";
    expect(writes).toHaveLength(0);
    expect((await save()).status).toBe(200);
    expect(actor().teamId).toBe(teamId);
    expect(videoActor(actor())).toMatchObject({ id:staff.id, teamId:"team-ncc-first", clubId:"club-ncc" });
    expect(videoActor({ ...actor(), playerOnly:true })).toBeNull();
    expect(videoActor({ ...actor(), teamId:"foreign" })).toBeNull();
    expect(videoActor({ ...actor(), status:"paused" })).toBeNull();
    expect((await save({ fsPlayerLibrary:"default" })).status).toBe(200);
    expect(videoActor(actor()).teamId).toBe(teamId);
    await save();
    expect((await save({ teamId:"another" })).status).toBe(200);
    expect(actor().fsPlayerLibrary).toBeUndefined();
  } finally {
    globalThis.fetch = fetchSnapshot;
    restoreEnv(env);
  }
});

test("the staff directory classifies native and legacy player identities and rechecks the type before staff login actions", async () => {
  const envSnapshot = snapshotEnv(supabaseEnvKeys);
  const fetchSnapshot = globalThis.fetch;
  Object.assign(process.env, {
    SUPABASE_URL: "https://staff-directory.example.test",
    SUPABASE_ANON_KEY: "directory-anon-key",
    SUPABASE_SECRET_KEY: "directory-service-key",
  });
  const admin = createAuthUser();
  const id = (index) => `9d40d99a-eb03-48ca-802a-c69823fd995${index}`;
  const native = { ...createAuthUser(), id: id(1), app_metadata: { role: "player-portal" } };
  const legacy = { ...createAuthUser(), id: id(2), app_metadata: { role: "guest" } };
  const staffGuest = { ...createAuthUser({ title: "Player" }), id: id(3), app_metadata: { role: "guest" } };
  const users = [admin, native, legacy, staffGuest];
  const linkedIds = new Set([legacy.id]);
  let available = true;
  let physicalChanges = 0;
  const linkRequests = [];
  globalThis.fetch = async (url, options = {}) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/auth/v1/user") return Response.json(admin);
    if (pathname === "/auth/v1/admin/users") return Response.json({ users });
    if (pathname.startsWith("/auth/v1/admin/users/") && options.method === "GET") {
      return Response.json(users.find(({ id }) => pathname.endsWith(`/${id}`)));
    }
    if (pathname === "/rest/v1/performance_player_accounts") {
      const filter = searchParams.get("user_id");
      linkRequests.push(filter);
      expect(searchParams.get("revoked_at")).toBeNull();
      expect(searchParams.get("select")).toBe("user_id");
      return available ? Response.json([...linkedIds].filter(id => filter.includes(id)).map(user_id => ({ user_id })))
        : Response.json({}, { status: 503 });
    }
    physicalChanges++;
    throw new Error("A directory test did not expect an outbound account write.");
  };
  try {
    const headers = { authorization: "Bearer staff-directory-contract" };
    const directory = () => callHandler(adminUsersHandler, { url: "/api/admin-users", headers });
    const mutation = (method, targetId, body = {}) => callHandler(adminUsersHandler, {
      method, url: `/api/admin-users?id=${targetId}`, headers, body: JSON.stringify(body),
    });
    const response = await directory();
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.payload.users).toEqual([
      expect.objectContaining({ id: admin.id, role: "admin" }),
      expect.objectContaining({ id: native.id, playerOnly: true }),
      expect.objectContaining({ id: legacy.id, playerOnly: true }),
      expect.objectContaining({ id: staffGuest.id, playerOnly: false }),
    ]);
    expect(linkRequests).toEqual([`in.(${legacy.id},${staffGuest.id})`]);
    expect((await mutation("DELETE", native.id)).status).toBe(403);
    expect((await mutation("PUT", legacy.id, { password: "A-test-only-password" })).status).toBe(403);

    linkedIds.add(staffGuest.id);
    expect((await mutation("DELETE", staffGuest.id)).status).toBe(403);
    expect((await callHandler(sendResetHandler, {
      method: "POST", url: "/api/send-reset",
      headers: { ...headers, host: "footballscience.xyz", origin: "https://footballscience.xyz", "content-type": "application/json" },
      body: JSON.stringify({ userId: legacy.id }),
    })).status).toBe(403);
    available = false;
    expect((await directory()).payload.users.find(({ id }) => id === staffGuest.id)).toMatchObject({
      staffIdentityUnknown: true,
    });
    expect((await mutation("PATCH", staffGuest.id, { email: "other@example.test" })).status).toBe(503);
    expect(physicalChanges).toBe(0);
  } finally {
    globalThis.fetch = fetchSnapshot;
    restoreEnv(envSnapshot);
  }
});

test("legacy inline profile images are migrated to Supabase Storage while reading users", async () => {
  const envSnapshot = snapshotEnv(supabaseEnvKeys);
  const fetchSnapshot = globalThis.fetch;
  const uploadedObjects = [];
  const updatePayloads = [];

  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";

  const inlineImage = `data:image/png;base64,${Buffer.from("legacy-profile").toString("base64")}`;
  let currentUser = createAuthUser({ profileImageUrl: inlineImage });
  globalThis.fetch = async (url, options = {}) => {
    const requestUrl = String(url);
    const method = String(options.method || "GET").toUpperCase();

    if (requestUrl.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify(currentUser), { status: 200 });
    }

    if (requestUrl.includes("/auth/v1/admin/users?") && method === "GET") {
      return new Response(JSON.stringify({ users: [currentUser] }), { status: 200 });
    }

    if (requestUrl.includes("/auth/v1/admin/users/user-1") && method === "PUT") {
      const payload = JSON.parse(String(options.body || "{}"));
      updatePayloads.push(payload);
      currentUser = {
        ...currentUser,
        user_metadata: payload.user_metadata,
        app_metadata: payload.app_metadata,
      };
      return new Response(JSON.stringify(currentUser), { status: 200 });
    }

    if (requestUrl.includes("/storage/v1/bucket/footballscience-profile-images") && method === "GET") {
      return new Response(JSON.stringify({ id: "footballscience-profile-images", public: true }), { status: 200 });
    }

    if (requestUrl.includes("/storage/v1/object/footballscience-profile-images/") && method === "POST") {
      uploadedObjects.push({ url: requestUrl, body: options.body });
      return new Response(JSON.stringify({ Key: "avatar.png" }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: `Unexpected ${method} ${requestUrl}` }), { status: 500 });
  };

  try {
    const response = await callHandler(adminUsersHandler, {
      method: "GET",
      url: "/api/admin-users",
      headers: { authorization: "Bearer user-token" },
    });

    expect(response.status).toBe(200);
    expect(uploadedObjects).toHaveLength(1);
    expect(updatePayloads).toHaveLength(1);
    expect(response.payload.users[0].profileImageUrl).toMatch(
      /^https:\/\/project\.supabase\.co\/storage\/v1\/object\/public\/footballscience-profile-images\/users\/user-1\/avatar-migrated-/
    );
    expect(response.payload.users[0].profileImageUrl).not.toContain("data:image");
    expect(updatePayloads[0].user_metadata.profileImageUrl).toBe(response.payload.users[0].profileImageUrl);
    expect(updatePayloads[0].user_metadata.profile_image_url).toBe(response.payload.users[0].profileImageUrl);
    expect(updatePayloads[0].user_metadata.avatarUrl).toBe(response.payload.users[0].profileImageUrl);
    expect(updatePayloads[0].user_metadata.avatar_url).toBe(response.payload.users[0].profileImageUrl);
  } finally {
    globalThis.fetch = fetchSnapshot;
    restoreEnv(envSnapshot);
  }
});
