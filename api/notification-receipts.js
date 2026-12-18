const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest, enforceApiPermission } = require("./_lib/platform-security.js");
const { resolvePlatformActorScope } = require("./_lib/platform-identity.js");
const { membershipCoversTeam } = require("./_lib/leaderboard-scope.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { readAppStateRecord, writeAppStateRecord } = require("./_lib/app-state-records-database.js");
const { hasModulePermission } = require("../src/core/permission-matrix.cjs");

const route = "/api/notification-receipts";
const moduleId = "home";
const validList = (list, limit) => Array.isArray(list) && list.length <= limit
  && list.every(id => typeof id === "string" && /^[a-f0-9]{64}$/.test(id));

function chooseTeam(platform, requested) {
  const { teams = [], memberships = [], organizations = [] } = platform.scope || {};
  const selector = requested === "team-ncc-first" ? "team-north-carolina-courage" : requested;
  const candidates = teams.filter(team => team.status === "active" && isUuid(team.id) && isUuid(team.organizationId)
    && organizations.some(org => org.id === team.organizationId && org.status === "active")
    && (!selector || team.id === selector || (!isUuid(selector) && team.legacyTeamId === selector)));
  const allowed = [];
  for (const team of candidates) {
    const staff = memberships.find(member => member.relationship === "staff" && member.organizationId === team.organizationId
      && membershipCoversTeam(member, team) && hasModulePermission(member, moduleId, "write"));
    if (staff) allowed.push({ team, role: staff.role });
  }
  if (allowed.length === 1) return allowed[0];
  if (selector) return null;
  return allowed.find(({ team }) => team.id === platform.actor.profile?.primaryTeamId);
}

// One private record per account and team, outside the shared "global" app-state feed.
// The client can only add digests. Never replace an offline device's sibling receipts.
async function mergeReceipts({ team, userId, additions, readRecord, writeRecord }) {
  const key = "fs-bell-v1:" + team.id + ":" + userId;
  const organizationId = team.organizationId;
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await readRecord(key, organizationId);
    if (!result.ok) return null;
    const current = result.entry;
    if (current && (current.removed || current.key !== key || current.organizationId !== organizationId
      || !Number.isSafeInteger(current.revision) || current.revision < 1)) return null;
    const stored = current ? JSON.parse(current.value) : [];
    if (!validList(stored, 8192)) return null;
    const union = new Set(stored);
    const previousSize = union.size;
    for (const id of additions) union.add(id);
    if (union.size === previousSize) return stored;
    if (union.size > 8192) return null;
    const receipts = [...union];
    const revision = current?.revision || 0;
    const value = JSON.stringify(receipts);
    const saved = await writeRecord({
      key, organizationId, moduleId, mergePolicy: "bell-receipt-union-v1",
      value, updatedBy: userId, revision: revision + 1,
    }, revision);
    if (saved.ok && saved.entry?.key === key && saved.entry.organizationId === organizationId
      && saved.entry.value === value && saved.entry.revision === revision + 1) return receipts;
    if (saved.status !== 409) return null;
  }
  return null;
}

function createNotificationReceiptsHandler({
  readActor = getCurrentActor, readScope = resolvePlatformActorScope,
  readRecord = readAppStateRecord, writeRecord = writeAppStateRecord,
} = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "OPTIONS") {
      res.statusCode = 200;
      return res.end();
    }
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    if (!["GET", "POST"].includes(req.method)) return fail(405, "Method not allowed.");
    const action = req.method === "POST" ? "write" : "read";
    try {
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization);
      if (!guardApiRequest(req, res, { route, moduleId, action, actor, requireAuth: true, enforcePermission: false }).ok) return;
      if (!isUuid(actor.id) || actor.status !== "active") return fail(403, "Active account required.");
      const requested = new URL(req.url, "https://footballscience.xyz").searchParams.get("teamId") || "";
      const platform = await readScope(actor, { requestedTeamId: requested, includeLegacyTeamId: true });
      if (!platform.ok) return fail(platform.status || 503, "Cannot verify team.");
      if (platform.actor?.id !== actor.id || platform.actor.status !== "active"
        || (platform.actor.profile && platform.actor.profile.status !== "active")) return fail(403, "Active staff required.");
      const access = chooseTeam(platform, requested);
      if (!access) return fail(403, "Team membership required.");
      const { team, role } = access;
      if (!enforceApiPermission(req, res, { route, moduleId, action, actor: { id: actor.id, role } }).ok) return;
      let additions = [];
      if (action === "write") {
        const body = await parseJsonBody(req, { maxBytes: 24000 });
        if (!body || Object.keys(body).length !== 2 || typeof body.teamId !== "string"
          || !validList(body.receipts, 256) || !body.receipts.length) return fail(400, "Invalid receipts.");
        if (body.teamId !== team.id) return fail(403, "Team changed.");
        additions = body.receipts;
      }
      const receipts = await mergeReceipts({ team, userId: actor.id, additions, readRecord, writeRecord });
      if (!receipts) return fail(503, "Notification history unavailable.");
      return sendJson(res, 200, { ok: true, userId: actor.id, teamId: team.id, receipts });
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") return fail(413, "Request too large.");
      return fail(503, "Notification history unavailable.");
    }
  };
}

module.exports = createNotificationReceiptsHandler();
module.exports.createNotificationReceiptsHandler = createNotificationReceiptsHandler;
