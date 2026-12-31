const { createHash } = require("node:crypto");

// Central sync has its own client-side evidence for reads and receipts. Reporting
// a transient HTTP failure here too would leave a second, false open incident.
// Support traffic must never report itself.
const sources = new Map(Object.entries({
  "app-state-backup": "backup", "app-state-backup-status": "backup", "audit-log": "admin",
  chat: "chat", "football-science-db": "database", "game-model": "game-model",
  "home-notices": "home", idp: "idp", leaderboard: "leaderboard", medical: "medical-team",
  "notification-receipts": "notifications", nutrition: "nutrition", "performance-load-plan": "performance",
  "platform-identity": "admin", "platform-readiness": "admin", "platform-tenant-bootstrap": "admin",
  presence: "presence", "push-subscriptions": "notifications", "reflection-readers": "admin", rtp: "rtp",
  "schedule-agenda": "schedule", "schedule-agenda-publish": "schedule", scouting: "scouting", sdp: "sdp",
  "season-review": "season-review", "session-history": "session-planner",
  "session-reflections": "session-planner", "squad-ages": "player-profiles",
  "team-seasons": "admin", "video-analysis": "analysis",
}).map(([path, code]) => ["/api/" + path, code]));

function requestWaitUntil() {
  const ctx = globalThis[Symbol.for("@vercel/request-context")]?.get?.();
  return typeof ctx?.waitUntil === "function" ? promise => ctx.waitUntil(promise) : null;
}

async function persist({ ownerId, actor, body }) {
  const { getRawAuthUserById, normalizeRole } = require("./supabase-admin.js");
  const ownerActive = async () => {
    const owner = await getRawAuthUserById(ownerId);
    return owner?.id === ownerId && !owner.deleted_at && typeof owner.app_metadata?.role === "string" &&
      normalizeRole(owner.app_metadata.role) === "admin" &&
      (!owner.app_metadata.status || owner.app_metadata.status === "active") &&
      (!owner.banned_until || Date.parse(owner.banned_until) <= Date.now());
  };
  if (!await ownerActive()) return;
  const { notifyIncident } = require("./support-mac-push.js").createSupportPush();
  return require("./staff-incidents.js").recordStaffIncident({ ownerId, actor, body, ownerActive, notifyIncident });
}

const recent = new Map();
function captureStaffFailure({ actorId, route, status, diagnosis }, options = {}) {
  const env = options.env || process.env;
  if (env.VERCEL_ENV !== "production" || env.VERCEL !== "1") return;
  const source = sources.get(route);
  if (!source || (status < 500 && ![401, 403, 408, 409, 412, 429].includes(status))) return;
  const ownerId = env.PLATFORM_PREVIEW_OWNER_USER_ID?.trim().toLowerCase();
  const { isUuid } = require("./leaderboard-contract.js");
  if (!isUuid(ownerId) || !isUuid(actorId)) return;
  const waitUntil = options.waitUntil || requestWaitUntil();
  if (!waitUntil) return;
  // Collapse bursts across instances, never accepting a caller's request id.
  const slot = Math.floor((options.now ?? Date.now()) / 900000);
  const digest = createHash("sha256").update(JSON.stringify([ownerId, actorId, source, diagnosis, slot])).digest("hex");
  const id = [digest.slice(0, 8), digest.slice(8, 12), "4" + digest.slice(13, 16),
    "8" + digest.slice(17, 20), digest.slice(20, 32)].join("-");
  if (recent.has(id)) return;
  if (recent.size >= 512) recent.delete(recent.keys().next().value);
  recent.set(id, true);
  const body = { eventId: id, status: "attention", source, diagnosis };
  const settle = Promise.resolve().then(() => (options.persist || persist)({ ownerId, actor: { id: actorId }, body }))
    .then(result => { if (result?.ok !== true) recent.delete(id); }, () => recent.delete(id));
  waitUntil(settle);
}

module.exports = { captureStaffFailure };
