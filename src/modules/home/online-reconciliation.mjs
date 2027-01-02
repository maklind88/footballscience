import { canViewHomeTask, homeTasksStorageKey } from "./tasks.mjs";

// A stale whole document cannot be replayed at a new revision. Only take a
// change relative to the authorized snapshot this tab actually read.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const map = value => value && typeof value === "object" && !Array.isArray(value);

function taskIndex(list, actorId) {
  if (!Array.isArray(list)) return;
  const byId = new Map();
  for (const task of list) {
    if (!canViewHomeTask(task, actorId) || byId.has(task.id)) return;
    byId.set(task.id, task);
  }
  return byId;
}

function mergeTasks(before, local, remote, actorId) {
  const base = taskIndex(before, actorId), draft = taskIndex(local, actorId), team = taskIndex(remote, actorId);
  if (!base || !draft || !team) return;
  // Never infer an intended deletion from a missing local row.
  for (const id of base.keys()) if (!draft.has(id)) return;
  for (const [id, task] of draft) {
    const original = base.get(id), latest = team.get(id);
    if (same(task, original) || same(task, latest)) continue;
    if (!same(original, latest)) return; // also rejects edit vs deletion
    if (!original && task.createdBy !== actorId) return;
    if (original) {
      const { status, completedAt, ...rest } = task;
      const { status: oldStatus, completedAt: oldTime, ...oldRest } = original;
      if (!same(rest, oldRest) || !["open", "done"].includes(status) || status === oldStatus) return;
    }
    team.set(id, task);
  }
  return [...team.values()];
}

function mergePreference(key, before, local, remote, id) {
  if (![before, local, remote].every(map) || !Object.hasOwn(local, id)) return;
  const others = value => Object.entries(value).filter(([name]) => name !== id);
  if (!same(others(before), others(local))) return;
  const desired = local[id];
  if (key === "football-dashboard-news-seen-v1") {
    if (typeof desired !== "string" || !desired.trim()) return;
  } else if (key === "football-dashboard-tutorial-prefs-v1") {
    if (!map(desired) || Object.keys(desired).length !== 2 || typeof desired.showOnLogin !== "boolean" ||
        typeof desired.seenAt !== "string" || !Number.isFinite(Date.parse(desired.seenAt))) return;
  } else return;
  if (same(remote[id], desired)) return remote;
  if (!same(before[id], remote[id]) || same(before[id], desired)) return;
  return { ...remote, [id]: desired };
}

export async function reconcileHomeWrite({ key, actorId, base, value, revision, minRevision, isCurrent, read, write }) {
  if (!actorId || !isCurrent() || !Number.isSafeInteger(revision) || revision < 0 ||
      !Number.isSafeInteger(minRevision) || minRevision < revision) return;
  const latest = await read();
  const { entries, metadata, deniedKeys, absentKeys } = latest?.payload || {};
  const meta = metadata?.[key], raw = entries?.[key];
  if (!latest?.ok || !isCurrent() || typeof raw !== "string" || meta?.removed ||
      !Number.isSafeInteger(meta?.revision) || meta.revision <= revision || meta.revision < minRevision ||
      meta.moduleId !== "home" || !meta.organizationId || (base && base.organizationId !== meta.organizationId) ||
      deniedKeys?.includes(key) || absentKeys?.includes(key)) return;

  // A projection identical to the current edit is already present. Never
  // infer a presentation merge from two different permission-filtered views.
  const present = { ok: true, status: 200, payload: { key, ok: true, value: raw,
    revision: meta.revision, metadata: meta, merged: true } };
  if (raw === value) return present;
  if (!base || base.revision !== revision || base.moduleId !== meta.moduleId) return;
  let next;
  try {
    const before = JSON.parse(base.value), local = JSON.parse(value), remote = JSON.parse(raw);
    next = key === homeTasksStorageKey ? mergeTasks(before, local, remote, actorId)
      : mergePreference(key, before, local, remote, actorId);
    if (!next) return;
    if (same(next, remote)) return present;
  } catch { return; }

  if (!isCurrent()) return;
  const result = await write({ key, value: JSON.stringify(next), removed: false,
    baseRevision: meta.revision, baseHash: meta.hash || "", baseUpdatedAt: meta.updatedAt || "" });
  if (!result?.ok) return result;
  const saved = result.payload;
  if (!isCurrent() || saved?.ok !== true || saved.key !== key || saved.metadata?.removed ||
      saved.metadata?.organizationId !== meta.organizationId || saved.metadata?.moduleId !== meta.moduleId ||
      saved.metadata?.revision !== meta.revision + 1 || saved.revision !== saved.metadata.revision ||
      saved.value !== JSON.stringify(next)) return;
  return { ...result, payload: { ...saved, merged: true } };
}
