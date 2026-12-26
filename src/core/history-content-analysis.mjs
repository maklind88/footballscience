import { digest } from "./snapshot-compact-codec.mjs";
import { hashString } from "./data-safety-hash.mjs";
import { isReviewableSnapshot } from "./snapshot-history-format.mjs";
import { homeTasksStorageKey, projectHomeTasksValue } from "../modules/home/tasks.mjs";

// A legacy envelope can also carry unrelated or unscoped cache entries.
// Only compare individual modules whose own receipt and capture summary
// match the stored value. Never grant whole-copy review or restore access.
function verifiedModules(row, scope, allowed) {
  if (!scope || row?.saveContext?.scope !== scope || !Array.isArray(row.summary?.entries) ||
      !row.storage || typeof row.storage !== "object" || Array.isArray(row.storage) ||
      !row.saveContext.entries || typeof row.saveContext.entries !== "object" ||
      Array.isArray(row.saveContext.entries)) return [];
  const keys = [];
  for (const key of allowed) {
    if (!Object.hasOwn(row.storage, key) || !Object.hasOwn(row.saveContext.entries, key)) continue;
    const entry = row.saveContext.entries[key];
    if (entry?.principalScope !== scope || !entry.hash || entry.deletedAt || entry.localWritePrepared) continue;
    const summaries = row.summary.entries.filter(item => item?.key === key);
    if (summaries.length !== 1 || summaries[0].hash !== entry.hash) continue;
    const value = row.storage[key];
    if (typeof value !== "string" || value.length !== summaries[0].size || hashString(value) !== entry.hash) continue;
    keys.push(key);
  }
  if (!keys.length) return [];
  const select = source => Object.fromEntries(keys.map(key => [key, source[key]]));
  const subset = { ...row, storage: select(row.storage),
    saveContext: { ...row.saveContext, entries: select(row.saveContext.entries) } };
  return isReviewableSnapshot(subset, scope, allowed) ? keys : [];
}

// Transient, worker-local counts. A matching payload says nothing about
// ownership, save receipts or whether a recovery copy could be discarded.
export function createHistoryAnalysis({ scope, allowedKeys, actorId }) {
  const allowed = new Set(allowedKeys);
  const modules = new Map(), sets = new Map(), copies = [];
  const encoder = new TextEncoder();
  let uncompared = 0;

  async function inspect(row) {
    const whole = isReviewableSnapshot(row, scope, allowed);
    const keys = whole ? Object.keys(row.storage) : verifiedModules(row, scope, allowed);
    if (!keys.length) { uncompared++; return; }
    const fingerprints = [];
    for (const key of keys.sort()) {
      let value = row.storage[key];
      if (key === homeTasksStorageKey) {
        if (!actorId) { uncompared++; return; }
        try {
          if (!Array.isArray(JSON.parse(value))) { uncompared++; return; }
          value = projectHomeTasksValue(value, actorId);
        } catch { uncompared++; return; }
      }
      // Quoting before encoding preserves even isolated UTF-16 surrogates.
      fingerprints.push(await digest(encoder.encode(JSON.stringify([key, value]))));
    }
    const parts = fingerprints.map(fingerprint => {
      const part = modules.get(fingerprint) || { number: modules.size, count: 0 };
      part.count++;
      modules.set(fingerprint, part);
      return part;
    });
    const signature = parts.map(part => part.number).join(",");
    const group = sets.get(signature) || { number: sets.size + 1, count: 0 };
    group.count++;
    sets.set(signature, group);
    copies.push({ at: Date.parse(row.createdAt), parts, group, subset: !whole });
  }

  // Classify only after the last copy. The first occurrence can acquire a
  // match late in the scan. No key, user identifier, content or digest leaves.
  function details() {
    return copies.map(({ at, parts, group, subset }) => {
      const unique = parts.filter(part => part.count === 1).length;
      const shared = parts.length - unique;
      return { at, unique, shared, subset, category: !unique ? "repeated" : shared ? "partial" : "unique",
        group: group.count > 1 ? group.number : null };
    }).sort((a, b) => b.at - a.at);
  }
  function summarize(rows = details()) {
    const counts = { unique: 0, partial: 0, repeated: 0, uncompared };
    for (const row of rows) counts[row.category]++;
    return counts;
  }
  return { inspect, summarize, details };
}
