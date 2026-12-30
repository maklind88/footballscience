const crypto = require("crypto");
const { finishApiRequest } = require("./platform-security.js");
const { isUuid } = require("./leaderboard-contract.js");
const { staffDepartmentFields } = require("./staff-department.js");

const DEFAULT_ROLES = ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical", "guest"];
const ROLE_LOOKUP = new Set(DEFAULT_ROLES);
const ROLE_ALIAS_MAP = Object.freeze({
  "super-admin": "admin",
  "superadmin": "admin",
  "administrator": "admin",
  "platform-admin": "admin",
  "platform owner": "admin",
  "owner": "admin",
  "admin-role": "admin",
});
const DEFAULT_CLUB_ID = "club-ncc";
const DEFAULT_TEAM_ID = "team-ncc-first";
const MIN_PASSWORD_LENGTH = 6;
const GENERATE_PASSWORD_TOKEN = ["true", "1", "yes", "on"];
const MAX_METADATA_FIELD_LENGTH = 120;
const MAX_NAME_LENGTH = 80;
const MAX_USERNAME_LENGTH = 64;
const MAX_PROFILE_IMAGE_LENGTH = 1800;
const MAX_JSON_BODY_BYTES = 256 * 1024;
const PROFILE_IMAGE_BUCKET = "footballscience-profile-images";
const MAX_PROFILE_IMAGE_UPLOAD_BYTES = 1024 * 1024;
const MAX_LEGACY_PROFILE_IMAGE_DATA_URL_LENGTH = 2 * 1024 * 1024;
const SUPABASE_AUTH_REQUEST_TIMEOUT_MS = 8000;
const SUPABASE_STORAGE_REQUEST_TIMEOUT_MS = 10000;
const CURRENT_ACTOR_CACHE_TTL_MS = 2 * 1000;
const CURRENT_ACTOR_CACHE_MAX = 200;
const currentActorCache = new Map();
const PROFILE_IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

function getEnvValue(primary, alternatives = []) {
  for (const key of [primary, ...alternatives]) {
    const value = process?.env?.[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

function readConfig() {
  const projectRef = getEnvValue("SUPABASE_PROJECT_REF", ["SUPABASE_PROJECT_ID"]);
  const urlByRef = projectRef ? `https://${projectRef}.supabase.co` : "";

  return {
    url: getEnvValue("SUPABASE_URL", ["NEXT_PUBLIC_SUPABASE_URL"]) || urlByRef,
    anonKey: getEnvValue("SUPABASE_ANON_KEY", [
      "SUPABASE_PUBLISHABLE_KEY",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    ]),
    serviceRoleKey: getEnvValue("SUPABASE_SECRET_KEY", [
      "SUPABASE_SERVICE_ROLE_KEY",
      "SUPABASE_SERVICE_ROLE",
    ]),
  };
}

function supabaseTimeoutSignal(timeoutMs = SUPABASE_AUTH_REQUEST_TIMEOUT_MS) {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
}

function isSupabaseTimeoutError(error) {
  return error?.name === "TimeoutError" || error?.name === "AbortError";
}

function parseBearer(value) {
  if (!value) {
    return null;
  }

  const raw = String(value).trim();
  return raw.toLowerCase().startsWith("bearer ") ? raw.slice(7).trim() : raw;
}

function getActorCacheKey(token) {
  return crypto.createHash("sha256").update(String(token || ""), "utf8").digest("hex");
}

function cloneCachedActor(actor) {
  return actor && typeof actor === "object" ? JSON.parse(JSON.stringify(actor)) : null;
}

function readCurrentActorCache(token, nowMs = Date.now()) {
  const key = getActorCacheKey(token);
  const entry = currentActorCache.get(key);
  if (!entry || entry.fetchRef !== global.fetch || nowMs - entry.savedAt > CURRENT_ACTOR_CACHE_TTL_MS) {
    currentActorCache.delete(key);
    return null;
  }
  return cloneCachedActor(entry.actor);
}

function writeCurrentActorCache(token, actor, nowMs = Date.now()) {
  if (!token || !actor?.id) {
    return;
  }
  if (currentActorCache.size >= CURRENT_ACTOR_CACHE_MAX) {
    const oldestKey = currentActorCache.keys().next().value;
    if (oldestKey) {
      currentActorCache.delete(oldestKey);
    }
  }
  currentActorCache.set(getActorCacheKey(token), {
    actor: cloneCachedActor(actor),
    fetchRef: global.fetch,
    savedAt: nowMs,
  });
}

function invalidateActor(id) {
  for (const [key, { actor }] of currentActorCache) {
    if (actor?.id === id) currentActorCache.delete(key);
  }
}

function trustedRole(value) {
  const role = typeof value === "string" ? value.trim().toLowerCase() : "";
  const normalized = ROLE_ALIAS_MAP[role] || role;
  return ROLE_LOOKUP.has(normalized) ? normalized : "";
}

// Keep ordinary legacy profile labels compatible. An editable profile must
// never make a staff member an account administrator.
function legacyManagementLabel(value) {
  const role = normalizeRole(value);
  return ["admin", "club-admin", "team-admin"].includes(role);
}

function normalizeRole(value) {
  if (Array.isArray(value)) {
    return normalizeRole(value.find((entry) => typeof entry === "string" && entry.trim()) || "coach");
  }
  if (value && typeof value === "object") {
    return normalizeRole(value?.role || value?.name || value?.value || "coach");
  }
  const role = String(value || "coach").trim().toLowerCase();
  const mappedRole = ROLE_ALIAS_MAP[role] || role;
  return ROLE_LOOKUP.has(mappedRole) ? mappedRole : "coach";
}

function normalizeStatus(value) {
  return String(value || "active").trim().toLowerCase() === "paused" ? "paused" : "active";
}

function normalizeProfileValue(value, maxLength = MAX_METADATA_FIELD_LENGTH) {
  const normalized = String(value || "").trim();
  if (maxLength <= 0) {
    return normalized;
  }
  return normalized.slice(0, maxLength);
}

function normalizeUsername(value, fallback = "user") {
  const normalized = normalizeProfileValue(value, MAX_USERNAME_LENGTH)
    .toLowerCase()
    .replace(/\s+/g, ".")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^\./, "")
    .replace(/\.$/, "");
  return normalized || fallback;
}

function normalizeProfileImageValue(value, options = {}) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  if (raw.startsWith("data:image/")) {
    if (!options.allowDataUrl || raw.length > MAX_LEGACY_PROFILE_IMAGE_DATA_URL_LENGTH) {
      return "";
    }
    return parseLegacyProfileImageDataUrl(raw) ? raw : "";
  }

  if (raw.length > MAX_PROFILE_IMAGE_LENGTH) {
    return "";
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return raw;
    }
  } catch {
    return "";
  }

  return "";
}

function emailHandle(email) {
  return String(email || "")
    .split("@", 1)[0]
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ".");
}

function normalizeProfilePayload(values = {}) {
  const firstName = normalizeProfileValue(values.firstName || values.first_name, MAX_NAME_LENGTH);
  const lastName = normalizeProfileValue(values.lastName || values.last_name, MAX_NAME_LENGTH);
  const explicitUsername = normalizeProfileValue(values.username, MAX_USERNAME_LENGTH);
  const fallbackUsername = normalizeUsername(`${firstName || "new"}.${lastName || "user"}`, "new.user");
  const profileImageUrl = normalizeProfileImageValue(
    values.profileImageUrl || values.profile_image_url || values.avatarUrl || values.avatar_url
  );

  return {
    firstName: firstName || "New",
    lastName: lastName || "User",
    username: normalizeUsername(explicitUsername || fallbackUsername, fallbackUsername),
    role: normalizeRole(values.role),
    title: normalizeProfileValue(values.title || "Coach", MAX_METADATA_FIELD_LENGTH),
    department: normalizeProfileValue(values.department || "Football", MAX_METADATA_FIELD_LENGTH),
    clubId: normalizeProfileValue(values.clubId || values.club_id || DEFAULT_CLUB_ID, MAX_METADATA_FIELD_LENGTH),
    clubName: normalizeProfileValue(values.clubName || values.club_name || "North Carolina Courage", MAX_METADATA_FIELD_LENGTH),
    teamId: normalizeProfileValue(values.teamId || values.team_id || DEFAULT_TEAM_ID, MAX_METADATA_FIELD_LENGTH),
    teamName: normalizeProfileValue(values.teamName || values.team_name || values.team || "North Carolina Courage", MAX_METADATA_FIELD_LENGTH),
    team: normalizeProfileValue(values.team || values.teamName || values.team_name || "North Carolina Courage", MAX_METADATA_FIELD_LENGTH),
    status: normalizeStatus(values.status),
    profileImageUrl,
    profile_image_url: profileImageUrl,
    avatarUrl: profileImageUrl,
    avatar_url: profileImageUrl,
  };
}

function normalizePlatformUser(user) {
  const metadata = user?.user_metadata ?? {};
  const appMetadata = user?.app_metadata ?? {};
  const isPlayerPortal = appMetadata.role === "player-portal";
  const role = trustedRole(appMetadata.role);
  const legacyRole = normalizeRole(metadata.role || user?.role);
  const unverifiedManager = !role && !isPlayerPortal && legacyManagementLabel(legacyRole);
  // Display defaults do not establish the department or team of a legacy account.
  const missingSuggestion = !isPlayerPortal && (!role || (!Object.hasOwn(appMetadata, "fs_staff_department") &&
    [metadata.department, metadata.clubId || metadata.club_id, metadata.teamId || metadata.team_id]
      .some(value => typeof value !== "string" || !value.trim() || value.trim().length > MAX_METADATA_FIELD_LENGTH)));
  const display = {
    department: normalizeProfileValue(metadata?.department || "Football", MAX_METADATA_FIELD_LENGTH),
    clubId: normalizeProfileValue(metadata?.clubId || metadata?.club_id || DEFAULT_CLUB_ID, MAX_METADATA_FIELD_LENGTH),
    teamId: normalizeProfileValue(metadata?.teamId || metadata?.team_id || DEFAULT_TEAM_ID, MAX_METADATA_FIELD_LENGTH),
  };

  return {
    id: String(user?.id || ""),
    email: String(user?.email || "").toLowerCase(),
    username: normalizeUsername(metadata?.username || metadata?.user_name || emailHandle(user?.email || ""), "user"),
    firstName: normalizeProfileValue(metadata?.firstName || metadata?.first_name || "New", MAX_NAME_LENGTH),
    lastName: normalizeProfileValue(metadata?.lastName || metadata?.last_name || "User", MAX_NAME_LENGTH),
    role: isPlayerPortal || unverifiedManager ? "guest" : role || legacyRole,
    ...(unverifiedManager && { staffIdentityUnknown: true }),
    ...(isPlayerPortal && {
      playerOnly: true,
      playerRegistration: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(appMetadata.player_request_id || ""),
      ...(appMetadata.player_invitation === true && { playerInvitation: true }),
    }),
    title: normalizeProfileValue(metadata?.title || "Coach", MAX_METADATA_FIELD_LENGTH),
    ...display,
    ...(missingSuggestion && { departmentSuggestionMissing: true }),
    ...(role && staffDepartmentFields(appMetadata, display)),
    clubName: normalizeProfileValue(metadata?.clubName || metadata?.club_name || "North Carolina Courage", MAX_METADATA_FIELD_LENGTH),
    teamName: normalizeProfileValue(metadata?.teamName || metadata?.team_name || metadata?.team || "North Carolina Courage", MAX_METADATA_FIELD_LENGTH),
    team: normalizeProfileValue(metadata?.team || metadata?.teamName || metadata?.team_name || "North Carolina Courage", MAX_METADATA_FIELD_LENGTH),
    status: normalizeStatus(appMetadata?.status),
    ...(appMetadata.fs_player_library === "ncc-first" && { fsPlayerLibrary: "ncc-first" }),
    profileImageUrl: normalizeProfileImageValue(
      metadata?.profileImageUrl || metadata?.profile_image_url || metadata?.avatarUrl || metadata?.avatar_url,
      { allowDataUrl: true }
    ),
    createdAt: user?.created_at || new Date().toISOString(),
    updatedAt: user?.updated_at || "",
    lastSignInAt: user?.last_sign_in_at || "",
  };
}

function parseResponseJson(response) {
  if (!response || response.status === 204) {
    return {};
  }

  return response.text().then((text) => {
    if (!text) {
      return {};
    }

    try {
      return JSON.parse(text);
    } catch {
      return { message: text };
    }
  });
}

function isSupabaseOpaqueApiKey(value) {
  return /^sb_(publishable|secret)_/i.test(String(value || "").trim());
}

function buildSupabaseKeyHeaders(apiKey, options = {}) {
  const key = String(apiKey || "").trim();
  const headers = {
    apikey: key,
  };

  if (!isSupabaseOpaqueApiKey(key)) {
    headers.Authorization = `Bearer ${key}`;
  }

  if (options.contentType) {
    headers["Content-Type"] = options.contentType;
  }
  if (options.accept) {
    headers.Accept = options.accept;
  }

  return headers;
}

function buildHeaders(apiKey) {
  return buildSupabaseKeyHeaders(apiKey, { contentType: "application/json" });
}

async function parseSupabaseResponse(response) {
  if (!response || response.status === 204) {
    return {};
  }

  const text = await response.text();
  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

async function callSupabase(path, method, body, token) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) {
    return {
      ok: false,
      status: 500,
      error: { message: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment." },
    };
  }

  let response = null;
  try {
    response = await fetch(`${url}/auth/v1${path}`, {
      method,
      headers: buildHeaders(token || serviceRoleKey),
      body: body ? JSON.stringify(body) : undefined,
      signal: supabaseTimeoutSignal(),
    });
  } catch (error) {
    return {
      ok: false,
      status: isSupabaseTimeoutError(error) ? 503 : 502,
      error: {
        message: isSupabaseTimeoutError(error)
          ? "Supabase auth is temporarily busy."
          : error?.message || "Supabase auth could not be reached.",
      },
    };
  }

  const payload = await parseSupabaseResponse(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: {
        message:
          payload?.error_description || payload?.error?.message || payload?.msg || payload?.message || `Request failed (${response.status})`,
        payload,
      },
    };
  }

  return {
    ok: true,
    status: response.status,
    data: payload,
  };
}

async function callSupabaseStorage(path, method, body, options = {}) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) {
    return {
      ok: false,
      status: 500,
      error: { message: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment." },
    };
  }

  const headers = {
    ...buildSupabaseKeyHeaders(serviceRoleKey, { contentType: options.contentType }),
    ...(options.headers || {}),
  };

  let response = null;
  try {
    response = await fetch(`${url}/storage/v1${path}`, {
      method,
      headers,
      body,
      signal: supabaseTimeoutSignal(SUPABASE_STORAGE_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    return {
      ok: false,
      status: isSupabaseTimeoutError(error) ? 503 : 502,
      error: {
        message: isSupabaseTimeoutError(error)
          ? "Supabase storage is temporarily busy."
          : error?.message || "Supabase storage could not be reached.",
      },
    };
  }

  const payload = await parseSupabaseResponse(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: {
        message: payload?.error || payload?.message || payload?.msg || `Storage request failed (${response.status}).`,
        payload,
      },
    };
  }

  return {
    ok: true,
    status: response.status,
    data: payload,
  };
}

function parseLegacyProfileImageDataUrl(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([a-z0-9+/=\s]+)$/i);
  if (!match) {
    return null;
  }

  const contentType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const extension = PROFILE_IMAGE_TYPES.get(contentType);
  if (!extension) {
    return null;
  }

  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (!buffer.length || buffer.length > MAX_PROFILE_IMAGE_UPLOAD_BYTES) {
    return null;
  }

  return {
    buffer,
    contentType,
    extension,
  };
}

function findLegacyProfileImageDataUrl(metadata = {}) {
  for (const key of ["profileImageUrl", "profile_image_url", "avatarUrl", "avatar_url"]) {
    const parsed = parseLegacyProfileImageDataUrl(metadata?.[key]);
    if (parsed) {
      return parsed;
    }
  }

  return null;
}

async function ensureProfileImageBucket() {
  const existing = await callSupabaseStorage(`/bucket/${encodeURIComponent(PROFILE_IMAGE_BUCKET)}`, "GET", null);
  if (existing.ok) {
    if (existing.data?.public === false) {
      const updated = await callSupabaseStorage(
        `/bucket/${encodeURIComponent(PROFILE_IMAGE_BUCKET)}`,
        "PUT",
        JSON.stringify({
          public: true,
          file_size_limit: MAX_PROFILE_IMAGE_UPLOAD_BYTES,
          allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
        }),
        { contentType: "application/json" }
      );
      return updated.ok;
    }
    return true;
  }

  if (existing.status !== 404) {
    return false;
  }

  const created = await callSupabaseStorage(
    "/bucket",
    "POST",
    JSON.stringify({
      id: PROFILE_IMAGE_BUCKET,
      name: PROFILE_IMAGE_BUCKET,
      public: true,
      file_size_limit: MAX_PROFILE_IMAGE_UPLOAD_BYTES,
      allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
    }),
    { contentType: "application/json" }
  );

  return created.ok || created.status === 409;
}

function buildProfileImageObjectPath(userId, extension) {
  const safeUserId = String(userId || "user").replace(/[^a-z0-9_-]/gi, "-") || "user";
  const randomPart = Math.random().toString(36).slice(2, 8);
  return `users/${safeUserId}/avatar-migrated-${Date.now()}-${randomPart}.${extension}`;
}

function getProfileImagePublicUrl(objectPath) {
  const { url } = readConfig();
  return `${url}/storage/v1/object/public/${PROFILE_IMAGE_BUCKET}/${objectPath}?v=${Date.now()}`;
}

async function uploadMigratedProfileImage(userId, image) {
  const objectPath = buildProfileImageObjectPath(userId, image.extension);
  const result = await callSupabaseStorage(
    `/object/${encodeURIComponent(PROFILE_IMAGE_BUCKET)}/${objectPath}`,
    "POST",
    image.buffer,
    {
      contentType: image.contentType,
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "x-upsert": "true",
      },
    }
  );

  return result.ok ? getProfileImagePublicUrl(objectPath) : "";
}

async function migrateLegacyProfileImageForRawUser(rawUser) {
  if (!rawUser?.id || !rawUser?.user_metadata || typeof rawUser.user_metadata !== "object") {
    return rawUser;
  }

  const image = findLegacyProfileImageDataUrl(rawUser.user_metadata);
  if (!image) {
    return rawUser;
  }

  const bucketReady = await ensureProfileImageBucket();
  if (!bucketReady) {
    return rawUser;
  }

  const publicUrl = await uploadMigratedProfileImage(rawUser.id, image);
  if (!publicUrl) {
    return rawUser;
  }

  const nextMetadata = {
    ...rawUser.user_metadata,
    profileImageUrl: publicUrl,
    profile_image_url: publicUrl,
    avatarUrl: publicUrl,
    avatar_url: publicUrl,
  };

  const result = await callSupabase(`/admin/users/${encodeURIComponent(rawUser.id)}`, "PUT", {
    user_metadata: nextMetadata,
  });

  return result.ok ? { ...rawUser, user_metadata: nextMetadata } : rawUser;
}

async function readPlayerAccountLinks(params) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) return null;
  try {
    const response = await fetch(`${url}/rest/v1/performance_player_accounts?${params}`, {
      headers: buildSupabaseKeyHeaders(serviceRoleKey),
      signal: supabaseTimeoutSignal(2500),
    });
    return response.ok ? await parseResponseJson(response) : null;
  } catch {
    return null;
  }
}

async function scopeGuestActor(actor) {
  if (actor.staffIdentityUnknown) return actor;
  if (actor.playerOnly || actor.role !== "guest") return actor;
  const params = new URLSearchParams({ select: "user_id", user_id: `eq.${actor.id}`, limit: "1" });
  const links = await readPlayerAccountLinks(params);
  return { ...actor, playerOnly: !Array.isArray(links) || links.length > 0 };
}

async function classifyStaffDirectoryUsers(users) {
  const needsLookup = (user) => user.role === "guest" && user.playerOnly !== true;
  const guestIds = [...new Set(users.filter(needsLookup).map(({ id }) => id).filter(isUuid))];
  const linked = new Set();
  const verified = new Set();
  const batchSize = 40;
  const linkLimit = 200;
  for (let i = 0; i < guestIds.length; i += batchSize) {
    const ids = guestIds.slice(i, i + batchSize);
    const params = new URLSearchParams({
      select: "user_id", user_id: `in.(${ids.join(",")})`, limit: String(linkLimit),
    });
    // Historical links keep revoked player accounts out of the staff directory.
    const links = await readPlayerAccountLinks(params);
    if (!Array.isArray(links) || !links.every((link) => ids.includes(link?.user_id))) continue;
    for (const link of links) linked.add(link.user_id);
    if (links.length < linkLimit) for (const id of ids) verified.add(id);
  }
  return users.map((user) => {
    if (!needsLookup(user)) return user;
    if (linked.has(user.id)) return { ...user, playerOnly: true };
    if (verified.has(user.id)) return { ...user, playerOnly: false };
    return { ...user, staffIdentityUnknown: true };
  });
}

async function getStaffDirectoryRestriction(target) {
  if (!target) return null;
  const [classified] = await classifyStaffDirectoryUsers([target]);
  if (classified.playerOnly === true) {
    return { status: 403, reason: "Manage Player App access and login in Team → Player App." };
  }
  if (classified.staffIdentityUnknown === true) {
    return { status: 503, reason: "Could not verify the account type. Refresh and try again." };
  }
  return null;
}

async function getCurrentActor(authHeader) {
  const token = parseBearer(authHeader);
  if (!token) {
    return null;
  }

  const cachedActor = readCurrentActorCache(token);
  if (cachedActor) {
    return scopeGuestActor(cachedActor);
  }

  const { url, anonKey } = readConfig();
  if (!url || !anonKey) {
    return null;
  }

  let response = null;
  try {
    response = await fetch(`${url}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
      signal: supabaseTimeoutSignal(),
    });
  } catch {
    return null;
  }

  if (!response.ok) {
    return null;
  }

  const payload = await parseResponseJson(response);
  const user = payload?.user || payload?.data?.user || payload;
  if (!user?.id) {
    return null;
  }

  const needsLegacyImageMigration = Boolean(findLegacyProfileImageDataUrl(user.user_metadata));
  const migratedUser = needsLegacyImageMigration ? await migrateLegacyProfileImageForRawUser(user) : null;
  const actor = normalizePlatformUser(migratedUser || user);
  actor.appMetadataRole = trustedRole(user.app_metadata?.role);
  const previewOwnerId = getEnvValue("PLATFORM_PREVIEW_OWNER_USER_ID").toLowerCase();
  actor.canPreviewWorkspaces =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(previewOwnerId) &&
    actor.id === previewOwnerId &&
    actor.appMetadataRole === "admin" &&
    actor.status === "active";
  writeCurrentActorCache(token, actor);
  return scopeGuestActor(actor);
}

async function listAllAuthUsers(perPage = 200) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) {
    return [];
  }

  const users = [];
  const limit = Math.max(1, Math.min(500, Number(perPage) || 200));
  let page = 1;

  while (page <= 20) {
    const listUrl = new URL(`${url}/auth/v1/admin/users`);
    listUrl.searchParams.set("page", String(page));
    listUrl.searchParams.set("per_page", String(limit));

    let response = null;
    try {
      response = await fetch(listUrl.toString(), {
        method: "GET",
        headers: buildSupabaseKeyHeaders(serviceRoleKey),
        signal: supabaseTimeoutSignal(),
      });
    } catch {
      break;
    }

    if (!response.ok) {
      break;
    }

    const payload = await parseResponseJson(response);
    const chunk = Array.isArray(payload?.users) ? payload.users : Array.isArray(payload) ? payload : [];
    for (const entry of chunk) {
      const migratedUser = await migrateLegacyProfileImageForRawUser(entry);
      users.push(normalizePlatformUser(migratedUser || entry));
    }

    if (chunk.length < limit) {
      break;
    }

    page += 1;
  }

  return users;
}

async function findAuthUserByIdentifier(identifier) {
  const target = normalizeProfileValue(identifier).toLowerCase();
  if (!target) {
    return null;
  }

  const users = await listAllAuthUsers();
  return users.find((user) => user.username.toLowerCase() === target || user.email.toLowerCase() === target) || null;
}

async function getAuthUserById(id) {
  const user = await getRawAuthUserById(id);
  const migratedUser = await migrateLegacyProfileImageForRawUser(user);
  return migratedUser ? normalizePlatformUser(migratedUser) : null;
}

async function getRawAuthUserById(id) {
  const result = await callSupabase(`/admin/users/${encodeURIComponent(id)}`, "GET");
  if (!result.ok) {
    return null;
  }

  return result.data?.user || result.data || null;
}

function randomPassword(length = 14) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  return Array.from(bytes)
    .map((value) => alphabet[value % alphabet.length])
    .join("");
}

async function createAuthUser(values = {}, departmentAssignment) {
  const metadata = normalizeProfilePayload(values);
  const email = normalizeProfileValue(values.email).toLowerCase();
  const providedPassword = normalizeProfileValue(values.password);
  const generatedPassword = providedPassword || randomPassword();

  if (!email || !metadata.username || !metadata.firstName || !metadata.lastName) {
    return { ok: false, status: 400, reason: "Missing required user fields." };
  }

  if (providedPassword && providedPassword.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      status: 400,
      reason: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }

  const result = await callSupabase("/admin/users", "POST", {
    email,
    password: generatedPassword,
    email_confirm: true,
    user_metadata: metadata,
    app_metadata: {
      role: metadata.role,
      status: metadata.status,
      ...(departmentAssignment !== undefined && { fs_staff_department: departmentAssignment }),
    },
  });

  if (!result.ok) {
    return { ok: false, status: result.status, reason: result.error?.message || "User could not be created." };
  }

  const user = result.data?.user || result.data;
  return {
    ok: true,
    user: normalizePlatformUser(user),
    generatedPassword,
  };
}

// Patch only the server-owned assignment, without resubmitting roles or profile fields.
async function updateFsPlayerLibrary(id, assignment) {
  if (!isUuid(id) || !["ncc-first", "default"].includes(assignment)) return null;
  const result = await callSupabase(`/admin/users/${encodeURIComponent(id)}`, "PUT", {
    app_metadata: { fs_player_library: assignment === "default" ? null : assignment },
  });
  const raw = result.data?.user || result.data;
  if (!result.ok || raw?.id !== id || !raw.app_metadata?.role) return null;
  if ((raw.app_metadata.fs_player_library ?? "default") !== assignment) return null;
  invalidateActor(id);
  return normalizePlatformUser(raw);
}

async function updateAuthUser(id, values = {}, libraryAssignment, { departmentAssignment, assignRole, assignStatus } = {}) {
  const rawCurrentUser = await getRawAuthUserById(id);
  if (!rawCurrentUser || rawCurrentUser.id !== id) return { ok: false, status: 404, reason: "User not found." };
  const currentUser = rawCurrentUser ? normalizePlatformUser(rawCurrentUser) : null;
  const metadataSource = currentUser && typeof currentUser === "object"
    ? {
        firstName: currentUser.firstName || "",
        lastName: currentUser.lastName || "",
        username: currentUser.username || "",
        role: currentUser.role || "",
        title: currentUser.title || "",
        department: currentUser.department || "",
        clubId: currentUser.clubId || "",
        clubName: currentUser.clubName || "",
        teamId: currentUser.teamId || "",
        teamName: currentUser.teamName || "",
        team: currentUser.team || "",
        status: currentUser.status || "",
        profileImageUrl: currentUser.profileImageUrl || "",
        profile_image_url: currentUser.profileImageUrl || "",
        avatarUrl: currentUser.profileImageUrl || "",
        avatar_url: currentUser.profileImageUrl || "",
      }
    : {};
  const appMetadataSource =
    rawCurrentUser?.app_metadata && typeof rawCurrentUser.app_metadata === "object"
      ? rawCurrentUser.app_metadata
      : {};

  const nextValues = {
    ...metadataSource,
    ...values,
  };

  const metadata = normalizeProfilePayload(nextValues);
  const isPlayerPortal = appMetadataSource.role === "player-portal";
  if (!assignRole) metadata.role = currentUser.role;
  if (!assignStatus) metadata.status = currentUser.status;
  if (libraryAssignment === "ncc-first" && (isPlayerPortal || !["coach", "analyst"].includes(appMetadataSource.role)
    || !["coach", "analyst"].includes(metadata.role) || metadata.clubId !== "club-north-carolina-courage"
    || metadata.teamId !== "team-north-carolina-courage")) {
    return { ok: false, status: 403, reason: "Invalid FS Player staff assignment." };
  }
  const payload = {
    user_metadata: metadata,
    app_metadata: {
      // Never convert the legacy display-only role into a grant on profile save.
      ...(isPlayerPortal || assignRole || trustedRole(appMetadataSource.role)
        ? { role: isPlayerPortal ? "player-portal" : metadata.role } : {}),
      status: metadata.status,
      // Auth merges app metadata patches. Do not replay a stale assignment
      // during a concurrent password, avatar or unrelated profile update.
      ...(!isPlayerPortal && departmentAssignment !== undefined && { fs_staff_department: departmentAssignment }),
    },
  };

  // Only the validated admin action can grant a library. A move to another
  // team or a role change must not carry the previous grant along.
  if (libraryAssignment === "ncc-first") {
    payload.app_metadata.fs_player_library = libraryAssignment;
  } else if (appMetadataSource.fs_player_library && (libraryAssignment === "default" ||
    metadata.clubId !== currentUser.clubId || metadata.teamId !== currentUser.teamId || metadata.role !== currentUser.role)) {
    payload.app_metadata.fs_player_library = null;
  }
  const email = normalizeProfileValue(values.email).toLowerCase();
  if (isPlayerPortal && email && email !== currentUser.email) {
    return { ok: false, status: 400, reason: "This player account is tied to its verified request email." };
  }
  if (email && !isPlayerPortal) {
    payload.email = email;
  }

  const password = normalizeProfileValue(values.password);
  const generatePassword =
    values?.generatePassword === true ||
    GENERATE_PASSWORD_TOKEN.includes(String(values.generatePassword || "").trim().toLowerCase());
  let generatedPassword = "";

  if (password && password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      status: 400,
      reason: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }

  if (!password && generatePassword) {
    generatedPassword = randomPassword();
  }

  if (password) {
    payload.password = password;
  } else if (generatePassword && generatedPassword) {
    payload.password = generatedPassword;
  }

  if (!isPlayerPortal && (payload.password || payload.email)) {
    payload.email_confirm = true;
  }

  const result = await callSupabase(`/admin/users/${encodeURIComponent(id)}`, "PUT", payload);
  if (!result.ok) {
    return { ok: false, status: result.status, reason: result.error?.message || "User could not be updated." };
  }

  const user = result.data?.user || result.data;
  invalidateActor(id);
  return {
    ok: true,
    user: normalizePlatformUser(user),
    generatedPassword: generatedPassword || null,
  };
}

async function removeAuthUser(id) {
  const result = await callSupabase(`/admin/users/${encodeURIComponent(id)}`, "DELETE");
  if (!result.ok) {
    return { ok: false, status: result.status, reason: result.error?.message || "User could not be removed." };
  }

  invalidateActor(id);
  return { ok: true };
}

async function sendPasswordReset(email, redirectTo) {
  const { url, anonKey } = readConfig();
  if (!url || !anonKey) {
    return { ok: false, status: 500, reason: "Missing SUPABASE_URL or SUPABASE_ANON_KEY." };
  }

  const response = await fetch(`${url}/auth/v1/recover`, {
    method: "POST",
    headers: buildHeaders(anonKey),
    body: JSON.stringify({
      email,
      type: "recovery",
      redirect_to: redirectTo,
    }),
  });

  const payload = await parseResponseJson(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      reason: payload?.error_description || payload?.message || "Recovery email could not be sent.",
    };
  }

  return { ok: true };
}

function sendCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function sendJson(res, status, payload) {
  sendCorsHeaders(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  finishApiRequest(res, status, payload);
  res.end(JSON.stringify(payload));
}

async function parseJsonBody(req, options = {}) {
  const chunks = [];
  let totalBytes = 0;
  const maxBytes = Number.isFinite(Number(options.maxBytes)) && Number(options.maxBytes) > 0
    ? Number(options.maxBytes)
    : MAX_JSON_BODY_BYTES;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > maxBytes) {
      const error = new Error("Request body is too large.");
      error.code = "BODY_TOO_LARGE";
      throw error;
    }
    chunks.push(buffer);
  }

  if (!chunks.length) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return {};
  }
}

module.exports = {
  DEFAULT_ROLES,
  readConfig,
  buildSupabaseKeyHeaders,
  isSupabaseOpaqueApiKey,
  parseBearer,
  getCurrentActor,
  listAllAuthUsers,
  classifyStaffDirectoryUsers,
  getStaffDirectoryRestriction,
  findAuthUserByIdentifier,
  getAuthUserById,
  normalizeProfilePayload,
  normalizePlatformUser,
  normalizeRole,
  createAuthUser,
  updateFsPlayerLibrary,
  updateAuthUser,
  removeAuthUser,
  sendPasswordReset,
  sendCorsHeaders,
  sendJson,
  parseJsonBody,
};
