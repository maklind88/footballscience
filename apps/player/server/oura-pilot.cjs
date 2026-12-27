const { createHash, timingSafeEqual } = require("node:crypto");
const { hasPlayerSchedule } = require("../../../api/_lib/game-model-focus-schedule.js");
const { testAccount } = require("../../../api/_lib/home-test-training.js");
const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { fetchRows } = require("../../../api/_lib/leaderboard-database.js");
const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster, resolvePerformanceTeam } = require("../../../api/_lib/performance-load-sources.js");
const { resolvePlatformActorScope } = require("../../../api/_lib/platform-identity.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { getCurrentActor, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerDay, playerRoute, readBoundPlayer, readPlayerScope, rejectPlayer } = require("./player-access.cjs");

const noSleep = { ok: true, sleep: null };
const ineligible = { ok: true, eligible: false };
const staffRoles = new Set(["medical", "performance", "admin"]);

// Re-linking, even to the same player, invalidates the old consent and Oura connection.
function bindingFor({ organizationId, teamId }, account) {
  return createHash("sha256").update(JSON.stringify([
    organizationId, teamId, account.user_id, account.player_id, account.recipient_linked_at,
  ])).digest("hex");
}

async function staffScope(actor, readScope, readRows) {
  if (!isUuid(actor.id) || actor.status !== "active" || actor.playerOnly || !staffRoles.has(actor.role)) return null;
  const identity = await readScope(actor);
  if (!identity.ok) {
    if (identity.status >= 500) throw new Error("Platform scope unavailable.");
    return null;
  }
  const user = identity.actor;
  const profile = user?.profile;
  if (user?.id !== actor.id || user.status !== "active" || user.role !== actor.role ||
      profile?.userId !== actor.id || profile.status !== "active") return null;
  const { primaryTeamId: teamId, primaryOrganizationId: organizationId } = profile;
  const teams = identity.scope.teams.filter(t => t.id === teamId && t.organizationId === organizationId);
  if (teams.length !== 1) return null;
  const memberships = identity.scope.memberships.filter(m => {
    if (m.organizationId !== organizationId || m.status !== "active" || m.role !== actor.role ||
        m.relationship !== "staff" || !m.acceptedAt) return false;
    if (m.role === "admin") return user.bootstrapRole === "admin" && actor.appMetadataRole === "admin"
      && m.scope === "organization" && !m.teamId && !m.clubId;
    return m.scope === "team" && m.teamId === teamId && (!m.clubId || m.clubId === teams[0].clubId);
  });
  if (!memberships.length) return null;
  // Validate the active Courage team and live organization in the source database.
  return resolvePerformanceTeam({ actor: user, scope: { teams, memberships } }, "read", readRows);
}

function relayKey(env) {
  const key = env.OURA_STAFF_RELAY_SECRET;
  if (env.VERCEL_ENV !== "production" || typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key)) return null;
  return [env.PLAYER_SESSION_RELAY_SECRET, env.PLAYER_RPE_REMINDER_SECRET, env.CRON_SECRET,
    env.OURA_CLIENT_SECRET, env.OURA_TOKEN_KEY, env.SUPABASE_SERVICE_ROLE_KEY].includes(key) ? null : key;
}

function backgroundAuthorized(req, key) {
  const headers = Object.keys(req.headers ?? {}).map(name => name.toLowerCase());
  if (!key || headers.some(name => name.startsWith("sec-fetch-") ||
      ["origin", "cookie", "referer", "x-fs-player-id"].includes(name)) ||
      headers.filter(name => name === "authorization").length !== 1) return false;
  const auth = authorizationHeader(req);
  return typeof auth === "string" && /^Bearer [a-f0-9]{64}$/.test(auth) &&
    timingSafeEqual(Buffer.from(auth), Buffer.from("Bearer " + key));
}

async function backgroundScope(readRows) {
  // Same tenant boundary as hasPlayerSchedule. No player or tenant selector from the caller.
  const result = await readRows("platform_teams", {
    select: "id,organization_id,platform_organizations!inner(id)",
    status: "eq.active", deleted_at: "is.null",
    "metadata->>legacyTeamId": "eq.team-north-carolina-courage",
    "platform_organizations.status": "eq.active",
    "platform_organizations.deleted_at": "is.null",
    "platform_organizations.metadata->>legacyOrganization": "eq.football-science-live",
    limit: "2",
  });
  if (!result.ok) throw new Error("Platform team lookup unavailable.");
  const [team] = result.rows;
  if (result.rows.length !== 1 || !isUuid(team?.id) || !isUuid(team.organization_id)) return null;
  return { teamId: team.id, organizationId: team.organization_id };
}

async function readSleep(fetchRelay, key, binding, now) {
  // The Player worker owns consent, including withdrawal. Never cache or persist a previous response.
  const res = await fetchRelay("https://player.footballscience.xyz/api/oura/staff", {
    method: "POST", redirect: "error", credentials: "omit", cache: "no-store",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ binding }), signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("Sleep unavailable.");
  const data = await res.json();
  if (data?.ok !== true || Object.keys(data).length !== 2) throw new Error("Invalid reply.");
  if (data.sleep === null) return null;
  const { date, minutes } = data.sleep ?? {};
  if (date !== playerDay(now()) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440 ||
      Object.keys(data.sleep).length !== 2) throw new Error("Invalid sleep.");
  return { date, minutes };
}

function createOuraHandlers({
  config, env = process.env, readActor = getCurrentActor, readScope = resolvePlatformActorScope,
  readRows = fetchRows, readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
  rpc = callCheckinRpc, fetchRelay = fetch, now = () => new Date(),
} = {}) {
  // Passing a null week asks only for the live portal binding, never wellness ratings or RPE.
  const portal = (name, { p_user_id }) => rpc(name, { p_user_id, p_week: null });
  async function currentAccount(account) {
    const [current, roster] = await Promise.all([
      portal("read_performance_player_portal", { p_user_id: account.user_id }), readRoster(),
    ]);
    return current?.playerId === account.player_id && current.demo === false &&
      roster.filter(player => player.id === account.player_id).length === 1;
  }

  // This server-only lookup validates the pilot link. It grants no Staff access to sleep.
  const background = playerRoute(["GET"], async (req, res) => {
    if (!backgroundAuthorized(req, relayKey(env))) return sendJson(res, 401, { ok: false });
    const scope = await backgroundScope(readRows);
    const account = scope && await testAccount(scope, readRows);
    if (!account || !await currentAccount(account)) return sendJson(res, 200, ineligible);
    return sendJson(res, 200, { ok: true, binding: bindingFor(scope, account) });
  }, { config });

  const pilot = playerRoute(["GET"], async (req, res) => {
    const { actor, playerId, demo, status } = await readBoundPlayer(authorizationHeader(req), { readActor, rpc: portal });
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, { route: "/api/performance-rpe", actor, enforcePermission: false,
      logLifecycle: false, rateLimitBucket: "oura-pilot" }).ok) return;
    if (demo) return sendJson(res, 200, ineligible);
    const link = await readPlayerScope(readRows, actor.id, playerId);
    if (!link) return sendJson(res, 200, ineligible);
    const scope = { organizationId: link.organization_id.slice(3), teamId: link.team_id.slice(3) };
    if (!await hasPlayerSchedule(scope, readRows)) return sendJson(res, 200, ineligible);
    const account = await testAccount(scope, readRows);
    if (account?.user_id !== actor.id || account.player_id !== playerId ||
        !(await readRoster()).some(player => player.id === playerId)) return sendJson(res, 200, ineligible);
    return sendJson(res, 200, { ok: true, eligible: true, binding: bindingFor(scope, account) });
  }, { config });

  const staff = playerRoute(["GET"], async (req, res) => {
    const actor = await readActor(authorizationHeader(req));
    if (!actor) return sendJson(res, 401, { ok: false, reason: "You must be signed in." });
    if (!guardApiRequest(req, res, { route: "/api/player-app", actor, requireAuth: true,
      logLifecycle: false, rateLimitBucket: "oura-staff" }).ok) return;
    const scope = await staffScope(actor, readScope, readRows);
    if (!scope) return sendJson(res, 403, { ok: false, reason: "Staff access required." });
    const key = env.OURA_STAFF_APPROVED === "true" && relayKey(env);
    if (!key) return sendJson(res, 200, noSleep);
    const account = await testAccount(scope, readRows);
    if (!account || account.player_id !== req.headers["x-fs-player-id"]) return sendJson(res, 200, noSleep);
    if (!await currentAccount(account)) return sendJson(res, 200, noSleep);
    const sleep = await readSleep(fetchRelay, key, bindingFor(scope, account), now);
    return sendJson(res, 200, sleep ? { ok: true, sleep: { ...sleep, playerId: account.player_id } } : noSleep);
  }, { config });
  return { pilot, staff, background };
}

module.exports = { createOuraHandlers, ...createOuraHandlers() };
