import { digest } from "./snapshot-compact-codec.mjs";
import { isReviewableSnapshot } from "./snapshot-history-format.mjs";
import { homeTasksStorageKey, projectHomeTasksValue } from "../modules/home/tasks.mjs";

// Transient, worker-local counts. A matching payload says nothing about
// ownership, save receipts or whether a recovery copy could be discarded.
export function createHistoryAnalysis({ scope, allowedKeys, actorId }) {
  const allowed = new Set(allowedKeys);
  const modules = new Map(), sets = new Map(), copies = [];
  const encoder = new TextEncoder();
  let uncompared = 0;

  async function inspect(row) {
    if (!isReviewableSnapshot(row, scope, allowed)) { uncompared++; return; }
    const fingerprints = [];
    for (const key of Object.keys(row.storage).sort()) {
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
    copies.push({ at: Date.parse(row.createdAt), parts, group });
  }

  // Classify only after the last copy. The first occurrence can acquire a
  // match late in the scan. No key, user identifier, content or digest leaves.
  function details() {
    return copies.map(({ at, parts, group }) => {
      const unique = parts.filter(part => part.count === 1).length;
      const shared = parts.length - unique;
      return { at, unique, shared, category: !unique ? "repeated" : shared ? "partial" : "unique",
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
