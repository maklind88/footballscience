const { createHash } = require("node:crypto");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");

// Private app-state record metadata, committed by the same revision CAS as the plan.
// This is recent operational history, not an unbounded copy of the season.
const historyKey = "periodizationHistoryV1";
const maxBytes = 256 * 1024;
const perDay = 50;
const fail = (status, reason) => ({ ok: false, status, reason });
const conflict = () => fail(409, "This field changed. Refresh history and review the current value.");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function validDate(date) {
  return typeof date === "string" && /^[1-9]\d{3}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

function recent(entry) {
  const events = entry?.metadata?.[historyKey];
  return Array.isArray(events) ? events : [];
}

function limitEvents(events) {
  const kept = [], counts = new Map();
  let bytes = 2;
  for (const event of events) {
    const count = counts.get(event.date) || 0;
    if (count >= perDay) continue;
    const size = Buffer.byteLength(JSON.stringify(event)) + 1;
    if (size > maxBytes - 2) continue;
    if (bytes + size > maxBytes) break;
    bytes += size;
    kept.push(event);
    counts.set(event.date, count + 1);
  }
  return kept;
}

function recordChanges({ entry, previous, actor, normalize, fields, restoredFrom, reuse, week }) {
  let before = {};
  if (previous?.value && !previous.removed) {
    try { before = JSON.parse(previous.value)?.days || {}; } catch { /* No usable baseline. */ }
  }
  const after = JSON.parse(entry.value).days || {};
  const additions = [];
  for (const [date, raw] of Object.entries(after)) {
    if (!validDate(date) || !raw?.fieldUpdatedAt) continue;
    const old = normalize(before[date]);
    const next = normalize(raw);
    const changes = [];
    for (const field of fields) {
      // Defaults copied from Schedule and imported seed days aren't staff edits.
      if (!next.fieldUpdatedAt?.[field] || same(old[field], next[field])) continue;
      changes.push({ field, before: old[field], after: next[field] });
    }
    if (changes.length) additions.push({
      date, revision: entry.revision, at: entry.updatedAt,
      actorId: actor.id, name: [actor.firstName, actor.lastName].filter(Boolean).join(" ").slice(0, 100) || "Staff",
      role: actor.appMetadataRole || "staff", changes,
      ...(restoredFrom ? { restoredFrom } : {}),
      ...(week ? { weekStart: week.start, weekAction: week.action } : {}),
      ...(reuse ? { [reuse.undo ? "undidReuse" : "reusedFrom"]: reuse.from } : {}),
    });
  }
  const events = previous?.removed ? [] : recent(previous);
  const retained = additions.length ? limitEvents([...additions, ...events]) : events;
  if (restoredFrom && (additions.length !== 1 || additions[0].changes.length !== 1 || retained[0] !== additions[0])) {
    throw new Error("Unable to record this field restoration.");
  }
  if (reuse && (additions.length !== 1 || retained[0] !== additions[0] ||
    additions[0].changes.length !== Object.keys(reuse.fields).length ||
    additions[0].changes.some(change => !same(change.after, reuse.fields[change.field])))) {
    throw new Error("Unable to record plan reuse.");
  }
  if (week && (additions.length !== Object.keys(week.patches).length || additions.some(event => {
    const patch = week.patches[event.date];
    return !patch || !retained.includes(event) || event.changes.length !== Object.keys(patch).length ||
      event.changes.some(change => !same(change.after, patch[change.field]));
  }))) throw new Error("Unable to record the complete week.");
  return { ...previous?.metadata, [historyKey]: retained };
}

// The legacy plan has a single owner. Resolve the mapped team using active
// platform memberships, never the client profile, team selector or role alone.
async function resolveAccess(actor, { readAccess, canView, canEdit,
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam }) {
  const denied = fail(403, "Change history is not available for this account.");
  if (actor.playerOnly || actor.status !== "active") return denied;
  const platform = await readScope(actor);
  if (!platform.ok) return platform.status >= 500 ? fail(503, "Team access unavailable.") : denied;
  if (platform.actor?.id !== actor.id || platform.actor.status !== "active") return denied;
  const tenant = await resolveTeam(platform, "read");
  if (!tenant) return denied;
  const team = platform.scope.teams.find(t => t.id === tenant.teamId && t.organizationId === tenant.organizationId);
  if (!team) return denied;
  const config = await readAccess();
  // A membership row's id is not the person's auth id. Apply an exception only
  // when the current account role also holds that role in the owning team.
  const roles = platform.scope.memberships.filter(m => m.organizationId === team.organizationId &&
    membershipCoversTeam(m, team) && hasModulePermission(m, "periodization", "read"))
    .map(m => m.role === actor.role ? actor : { role: m.role })
    .filter(m => canView(m, "periodization", config));
  if (!roles.length || !canView(actor, "periodization", config)) return denied;
  const canRestore = canEdit(actor, "periodization", config) && hasModulePermission(actor, "periodization", "restore") &&
    roles.some(m => canEdit(m, "periodization", config) && hasModulePermission(m, "periodization", "restore") &&
      hasModulePermission(m, "periodization", "write"));
  const mayReuse = m => canEdit(m, "periodization", config) && hasModulePermission(m, "periodization", "write") &&
    canView(m, "schedule", config) && hasModulePermission(m, "schedule", "read");
  const canReuse = mayReuse(actor) && roles.some(mayReuse);
  return { ok: true, canRestore, canReuse };
}

function version(entry, date, day, field) {
  const last = recent(entry).find(e => e.date === date && e.changes.some(c => c.field === field));
  return createHash("sha256").update(JSON.stringify([date, field, day[field], day.fieldUpdatedAt?.[field],
    last?.revision])).digest("hex");
}

function historyView(entry, date, normalize, canRestore) {
  const events = recent(entry).filter(event => event.date === date);
  const day = normalize(entry?.value ? JSON.parse(entry.value).days?.[date] : {});
  const current = {};
  const items = events.map(({ revision, at, name, role, restoredFrom, reusedFrom, undidReuse, weekAction, changes }) => {
    for (const { field } of changes) {
      if (!Object.hasOwn(day, field) || Object.hasOwn(current, field)) continue;
      current[field] = { value: day[field], version: version(entry, date, day, field) };
    }
    return { revision, at, name, role, restored: Boolean(restoredFrom), changes,
      ...(weekAction ? { weekAction } : {}),
      ...(reusedFrom ? { reusedFrom } : {}), ...(undidReuse ? { undidReuse } : {}) };
  });
  return { ok: true, date, canRestore, current, items };
}

function restoreValue(entry, date, command, normalize, fields) {
  const { revision, field, expected } = command || {};
  if (!command || Object.keys(command).length !== 3 || !Number.isSafeInteger(revision) || revision < 1 ||
      !fields.has(field) || typeof expected !== "string" || !validDate(date)) {
    return fail(400, "Select one previous field value.");
  }
  if (!entry?.value || entry.removed || !Number.isSafeInteger(entry.revision) || entry.revision < revision) return conflict();
  const state = JSON.parse(entry.value);
  const source = recent(entry).find(event => event.date === date && event.revision === revision);
  const change = source?.changes.find(c => c.field === field);
  const raw = state.days?.[date];
  if (!raw || !change) return conflict();
  const day = normalize(raw);
  if (expected !== version(entry, date, day, field) || same(day[field], change.before)) return conflict();
  // Advance only the selected field's merge clock, including on an empty value.
  const previousTime = Date.parse(day.fieldUpdatedAt?.[field]) || 0;
  const at = Math.max(Date.now(), previousTime + 1);
  if (!Number.isFinite(new Date(at).getTime())) return conflict();
  raw[field] = change.before;
  raw.fieldUpdatedAt = { ...raw.fieldUpdatedAt, [field]: new Date(at).toISOString() };
  return { ok: true, value: JSON.stringify(state), restoredFrom: revision };
}

module.exports = { recordChanges, validDate, resolveAccess, historyView, restoreValue, recent };
