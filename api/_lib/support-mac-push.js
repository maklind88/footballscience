const { createHash } = require("node:crypto");
const { fetchRows } = require("./leaderboard-database.js");
const { isUuid } = require("./leaderboard-contract.js");
const { readAppStateRecord, writeAppStateRecord } = require("./app-state-records-database.js");
const { isChatPushConfigured, sendStaffPlayerFeedbackPush } = require("./chat-push-notifications.js");

const key = "fs-support-mac-v1";
const policy = "support-mac-v1";
const fingerprint = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const unavailable = () => { throw new Error("Staff notifications unavailable."); };

// Bind one explicitly selected Staff installation to the configured owner. Never choose
// a fallback subscription from the user's other browsers, accounts or devices.
function createSupportPush({
  read = readAppStateRecord, write = writeAppStateRecord, rows = fetchRows,
  send = sendStaffPlayerFeedbackPush, configured = isChatPushConfigured, env = process.env,
} = {}) {
  const allowed = id => env.VERCEL_ENV === "production" && isUuid(id)
    && env.PLATFORM_PREVIEW_OWNER_USER_ID?.trim().toLowerCase() === id;
  async function load(ownerId) {
    const organizationId = "staff-support:" + ownerId;
    const result = await read(key, organizationId);
    if (!result.ok) unavailable();
    const row = result.entry;
    if (!row) return { device: "", revision: 0, organizationId };
    if (row.key !== key || row.organizationId !== organizationId || row.updatedBy !== ownerId ||
        row.moduleId !== "home" || row.mergePolicy !== policy || row.removed ||
        !Number.isSafeInteger(row.revision) || row.revision < 1) unavailable();
    const { device } = JSON.parse(row.value);
    if (device !== "" && !fingerprint(device)) unavailable();
    return { device, revision: row.revision, organizationId };
  }

  async function subscription(ownerId, device) {
    const result = await rows("chat_push_subscriptions", {
      select: "user_id,endpoint,endpoint_hash,auth_key,p256dh_key,enabled,permission,revoked_at",
      user_id: "eq." + ownerId, endpoint_hash: "eq." + device,
      enabled: "is.true", permission: "eq.granted", revoked_at: "is.null", limit: 1,
    }, { fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(4000) }) });
    if (!result.ok || !Array.isArray(result.rows)) unavailable();
    const row = result.rows[0];
    if (!row || row.user_id !== ownerId || row.enabled !== true || row.revoked_at !== null ||
        row.permission !== "granted" || row.endpoint_hash !== device || !row.auth_key || !row.p256dh_key ||
        !row.endpoint || createHash("sha256").update(row.endpoint).digest("hex") !== device) return null;
    const url = new URL(row.endpoint);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".push.apple.com") || url.port || url.username || url.password) return null;
    return { endpoint: row.endpoint, keys: { auth: row.auth_key, p256dh: row.p256dh_key } };
  }

  async function preference({ ownerId, device, action }) {
    if (!allowed(ownerId) || !fingerprint(device) || !["enable", "disable", "status"].includes(action)) unavailable();
    const current = await load(ownerId);
    if (action === "status") return current.device === device && configured() && Boolean(await subscription(ownerId, device));
    if (action === "enable" && (!configured() || !await subscription(ownerId, device))) unavailable();
    if (action === "disable" && current.device !== device) return false;
    const next = action === "enable" ? device : "";
    if (current.device !== next) {
      const row = {
        key, organizationId: current.organizationId, revision: current.revision + 1,
        moduleId: "home", updatedBy: ownerId, mergePolicy: policy, value: JSON.stringify({ device: next }),
      };
      const saved = await write(row, current.revision);
      if (!saved.ok || saved.entry?.removed || Object.keys(row).some(field => saved.entry?.[field] !== row[field])) unavailable();
    }
    return next === device;
  }

  async function deliver(ownerId, topic, payload, stillCurrent) {
    if (!allowed(ownerId) || !configured()) return "unavailable";
    const { device, revision } = await load(ownerId);
    if (!device) return "disabled";
    const target = await subscription(ownerId, device);
    if (!target) return "unavailable";
    const latest = await load(ownerId);
    if (!allowed(ownerId) || latest.revision !== revision || latest.device !== device) return "unavailable";
    if (stillCurrent !== undefined && (typeof stillCurrent !== "function" || await stillCurrent() !== true)) return "unavailable";
    const result = await send(target, payload, { topic, ttl: 3600 });
    return result?.statusCode >= 200 && result.statusCode < 300 ? "accepted" : "unavailable";
  }

  async function notify({ ownerId, report }) {
    if (!fingerprint(report?.id)) return "unavailable";
    const topic = report.id.slice(0, 32);
    return deliver(ownerId, topic, {
      schema: "footballscience-staff-push-v1", kind: "support", tag: "footballscience-support-" + topic,
      ...(report.issues[0] === "test" && { test: true }),
    });
  }

  async function notifyIncident({ ownerId, alert, stillCurrent } = {}) {
    if (!fingerprint(alert?.id) || !["high", "critical"].includes(alert.priority) ||
        (alert.test !== undefined && typeof alert.test !== "boolean")) return "unavailable";
    const { id, priority, test } = alert;
    const topic = createHash("sha256").update(JSON.stringify(["incident", id, priority, test === true]))
      .digest("hex").slice(0, 32);
    // Older workers open the Staff bell for unknown reminder categories.
    // The incident and its technical details stay behind the owner check.
    return deliver(ownerId, topic, {
      schema: "footballscience-staff-push-v1", kind: "reminder", category: "incident",
      tag: "footballscience-incident-" + topic, priority, ...(test === true && { test: true }),
    }, stillCurrent).catch(() => "unavailable");
  }
  return { preference, notify, notifyIncident };
}

module.exports = { createSupportPush };
