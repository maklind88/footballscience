const { createHash } = require("node:crypto");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { readAppStateRecord, writeAppStateRecord } = require("./app-state-records-database.js");
const { staffContext } = require("./home-staff-context.js");
const { reminderContext, reminderEvents } = require("./staff-reminder-events.js");

const policy = "staff-banners-v1";
const prefix = "fs-" + policy;
const uuid = v => typeof v === "string" && v.trim() === v && isUuid(v);
const maxEvents = 1024;
const failed = () => { throw new Error("Reminder check unavailable."); };
const base = { rows: fetchRows, read: readAppStateRecord, write: writeAppStateRecord,
  context: reminderContext, events: reminderEvents, now: Date.now };
const keyFor = ({ teamId, userId, deviceId }) => [prefix, teamId, userId, deviceId].join(":");

async function target(ref, deps, keys = false) {
  const result = await deps.rows("chat_push_subscriptions", {
    select: keys ? "id,user_id,endpoint,auth_key,p256dh_key" : "id,user_id",
    id: "eq." + ref.deviceId, user_id: "eq." + ref.userId, permission: "eq.granted",
    enabled: "is.true", revoked_at: "is.null", limit: 1,
  });
  if (!result.ok) failed();
  const device = result.rows[0];
  if (!device || device.user_id !== ref.userId || device.id !== ref.deviceId) return null;
  if (!keys) return true;
  if (!device.endpoint || !device.p256dh_key || !device.auth_key) failed();
  return { endpoint: device.endpoint, keys: { auth: device.auth_key, p256dh: device.p256dh_key } };
}

// One private record per Staff account, platform team and browser subscription.
// Never mix delivery history with the bell's read receipts or with global state.
async function load(ref, deps) {
  const key = keyFor(ref);
  const { ok, entry } = await deps.read(key, ref.org);
  if (!ok) failed();
  if (!entry) return { revision: 0, enabled: false, known: [] };
  if (entry.key !== key || entry.organizationId !== ref.org || entry.updatedBy !== ref.userId ||
      entry.removed || entry.moduleId !== "home" || ![policy, policy + "-off"].includes(entry.mergePolicy) ||
      !Number.isSafeInteger(entry.revision) || entry.revision < 1) failed();
  const { known, lease } = JSON.parse(entry.value);
  if (!Array.isArray(known) || known.length > maxEvents || known.some(k => !/^[a-f0-9]{64}$/.test(k))
      || !Number.isSafeInteger(lease)) failed();
  return { revision: entry.revision, enabled: entry.mergePolicy === policy, known, lease };
}

async function save(ref, deps, revision, known, lease = 0, enabled = true) {
  if (known.length > maxEvents) failed();
  const row = {
    key: keyFor(ref), organizationId: ref.org, moduleId: "home", mergePolicy: enabled ? policy : policy + "-off",
    updatedBy: ref.userId, revision: revision + 1, value: JSON.stringify({ known, lease }), removed: false,
  };
  const result = await deps.write(row, revision);
  if (result.status === 409) return false;
  if (!result.ok || Object.keys(row).some(k => result.entry?.[k] !== row[k])) failed();
  return true;
}

async function staffReminderPreference(actor, body, enabled, options = {}) {
  const deps = { ...base, ...options };
  const denied = { ok: false, status: 403, reason: "An active Staff device is required." };
  if (actor?.playerOnly || actor?.status !== "active" || !uuid(actor.id) || !uuid(body.subscriptionId) ||
      typeof body.teamId !== "string" || !body.teamId.trim() || body.teamId.length > 120 ||
      !(enabled === null || typeof enabled === "boolean")) return denied;
  try {
    const ctx = await (options.staff || staffContext)(actor, body.teamId);
    if (!ctx || ctx.actor.id !== actor.id || !uuid(ctx.team.id) || !uuid(ctx.team.organizationId)) return denied;
    const ref = { org: ctx.team.organizationId, teamId: ctx.team.id, userId: actor.id, deviceId: body.subscriptionId };
    if (!await target(ref, deps)) return denied;
    const current = await load(ref, deps);
    if (enabled === null || enabled === current.enabled) return { ok: true, enabled: current.enabled };
    // Baseline silently. Enabling a device is never consent to replay its inbox.
    const snapshot = enabled ? await deps.events(ctx) : { events: [] };
    if (snapshot.partial || !await save(ref, deps, current.revision, snapshot.events, 0, enabled)) failed();
    return { ok: true, enabled };
  } catch {
    return { ok: false, status: 503, reason: "Could not confirm reminders for this team. Check again." };
  }
}

async function deliver(row, deps) {
  const [version, teamId, userId, deviceId, extra] = String(row.state_key).split(":");
  const ref = { teamId, userId, deviceId, org: row.organization_id };
  if (version !== prefix || extra !== undefined || !Object.values(ref).every(uuid)) return "skipped";
  const current = await load(ref, deps);
  if (!current.enabled || current.lease > deps.now() || !await target(ref, deps)) return "skipped";
  const ctx = await deps.context(userId, teamId);
  if (ctx?.actor?.id !== userId || ctx.team.id !== teamId || ctx.team.organizationId !== ref.org) return "skipped";
  const { events, partial, categories } = await deps.events(ctx);
  const known = new Set(current.known);
  const fresh = events.filter(id => !known.has(id));
  if (!fresh.length) return partial ? "partial" : "quiet";
  if (events.length > maxEvents) failed();
  // Keep recent history through partial reads, temporary source outages and retries.
  const next = [...new Set([...events, ...current.known])].slice(0, maxEvents);
  if (!await save(ref, deps, current.revision, current.known, deps.now() + 90000)) return "skipped";
  const lease = current.revision + 1;
  // Recheck the owner and opt-in after the potentially slow feed read.
  const device = await target(ref, deps, true);
  const confirmed = await load(ref, deps);
  if (!device || !confirmed.enabled || confirmed.revision !== lease || confirmed.lease <= deps.now()) return "skipped";
  const topic = createHash("sha256").update(JSON.stringify([row.state_key, fresh])).digest("hex").slice(0, 32);
  // Only fresh items participate. Mixed, private and health-related batches
  // keep the generic notification, even when another event is more specific.
  const kinds = new Set(fresh.map(id => categories?.get(id)));
  const category = kinds.size === 1 ? categories?.get(fresh[0]) : null;
  await deps.sendNotification(device, {
    schema: "footballscience-staff-push-v1", kind: "reminder", tag: "footballscience-reminder-" + topic,
    ...(["schedule", "task", "training", "idp"].includes(category) && { category }),
  }, { topic, ttl: 3600 });
  return await save(ref, deps, lease, next) ? "sent" : "unsettled";
}

async function dispatchStaffReminders(options) {
  const deps = { ...base, ...options };
  // Discover only explicitly enrolled Staff devices. Never enumerate Auth users.
  const result = await deps.rows("platform_app_state_records", {
    select: "organization_id,state_key", module_id: "eq.home", merge_policy: "eq." + policy,
    state_key: "like." + prefix + ":*", removed: "is.false", order: "state_key.asc", limit: 1000,
  });
  if (!result.ok) failed();
  const counts = { sent: 0, quiet: 0, skipped: 0, failed: 0, partial: 0, unsettled: 0 };
  // Bound expensive source reads per minute and rotate when there are many devices.
  const size = 6;
  const offset = Math.floor(deps.now() / 60000) % Math.max(1, Math.ceil(result.rows.length / size)) * size;
  const rows = result.rows.slice(offset, offset + size);
  for (let i = 0; i < rows.length; i += 2) {
    await Promise.all(rows.slice(i, i + 2).map(async row => {
      try { counts[await deliver(row, deps)]++; } catch { counts.failed++; }
    }));
  }
  return counts;
}

module.exports = { staffReminderPreference, dispatchStaffReminders };
