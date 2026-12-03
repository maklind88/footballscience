const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { canViewHomeTask, homeTasksStorageKey, normalizeHomeTask, projectHomeTasksValue } = require("../../src/modules/home/tasks.mjs");

function readList(value) {
  try {
    const list = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

function taskId(task) {
  return typeof task?.id === "string" && task.id.trim() ? task.id : "";
}

function denied() {
  return { ok: false, status: 403, reason: "You do not have permission for this Home task change." };
}

function conflict(currentRevision) {
  return { ok: false, status: 409, currentRevision,
    reason: "Home tasks changed on the server. Your local changes were retained for review." };
}

function updateTask(current, incoming) {
  const currentTask = normalizeHomeTask(current);
  const next = normalizeHomeTask(incoming);
  if (["assignedTo", "createdBy", "scope", "title", "note"].some(field => currentTask[field] !== next[field])) return null;
  if (currentTask.status === next.status) return current;
  return { ...current, status: next.status, completedAt: next.status === "done" ? next.completedAt || new Date().toISOString() : "" };
}

function protectHomeTaskWrite(actor, rawValue, { removed, previousEntry, clientBaseRevision, batchSeed, databaseEnabled }) {
  if (removed || actor.status !== "active" || !hasModulePermission({ role: actor.appMetadataRole }, "home", "write")) {
    return denied();
  }
  if (!databaseEnabled) return { ok: false, status: 503, skipSeed: batchSeed,
    reason: "Versioned Home task storage is unavailable. Local changes were retained." };

  const currentRevision = previousEntry?.revision || 0;
  if (batchSeed && previousEntry) return { ...conflict(currentRevision), skipSeed: true };
  if (currentRevision !== (clientBaseRevision ?? 0)) return conflict(currentRevision);
  const current = previousEntry && !previousEntry.removed ? readList(previousEntry.value) : [];
  if (!current) return { ok: false, status: 409, currentRevision, reason: "Saved Home tasks could not be verified. Local changes were retained." };
  const incoming = readList(rawValue);
  if (!incoming) return { ok: false, status: 400, reason: "Home tasks must be a list." };

  const records = new Map();
  const preserved = [];
  for (const task of current) {
    const id = taskId(task);
    if (!id) preserved.push(task);
    else if (records.has(id)) return conflict(currentRevision);
    else records.set(id, task);
  }
  const replacements = new Map();
  const seen = new Set();
  for (const task of incoming) {
    const id = taskId(task);
    if (!id || seen.has(id)) return { ok: false, status: 400, reason: "Home tasks must have unique IDs." };
    seen.add(id);
    const previous = records.get(id);
    const visible = canViewHomeTask(task, actor.id);
    if (previous) {
      // Legacy clients may submit foreign rows from a prior unfiltered read.
      if (!canViewHomeTask(previous, actor.id)) {
        if (visible) return denied();
        continue;
      }
      const next = updateTask(previous, task);
      if (!visible || !next) return denied();
      replacements.set(id, next);
      continue;
    }
    if (!visible || task.createdBy !== actor.id || typeof task.assignedTo !== "string" || !task.assignedTo.trim()) return denied();
    replacements.set(id, normalizeHomeTask(task));
  }
  for (const [id, task] of records) {
    if (!canViewHomeTask(task, actor.id)) {
      if (!replacements.has(id)) replacements.set(id, task);
    }
  }
  return { ok: true, value: JSON.stringify([...replacements.values(), ...preserved]) };
}

function projectHomeTaskEntry(actor, entry) {
  if (entry.key !== homeTasksStorageKey) return entry;
  return { ...entry, value: projectHomeTasksValue(entry.value, actor.status === "active" ? actor.id : ""),
    hash: "", updatedBy: "" };
}

module.exports = { homeTasksStorageKey, protectHomeTaskWrite, projectHomeTaskEntry };
