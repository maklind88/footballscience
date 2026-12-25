import { openArchiveDatabase, readStore, storedKeys } from "./browser-archive-read.mjs";
import { decodeArchived, isArchived } from "./browser-archive-codec.mjs";

const key = "football-scouting-v1";
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const timestamp = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const automatic = new Set(["autosave", "startup", "central-merge", "pagehide"]);

function isTeamScope(scope) {
  try {
    const identity = JSON.parse(scope);
    return Array.isArray(identity) && identity.length === 5 && identity.every(part => typeof part === "string") &&
      Boolean(identity[0].trim() && identity[3].trim() && identity[4].trim());
  } catch { return false; }
}

function completedWrite(entry) {
  return record(entry) && entry.deletedAt === "" &&
    (entry.localWritePrepared === undefined || entry.localWritePrepared === false) &&
    Number.isSafeInteger(entry.writes) && entry.writes > 0 && timestamp(entry.updatedAt);
}

function isPendingGeneration(entry, scope, base) {
  return completedWrite(entry) && entry.principalScope === scope &&
    entry.pendingCentralSync === true && entry.pendingBaseRevision === base &&
    typeof entry.hash === "string" && entry.hash.length > 0 &&
    (entry.size === undefined || (Number.isSafeInteger(entry.size) && entry.size > 0));
}

function sameDraft(entry, marker, scope, base) {
  return marker && isPendingGeneration(entry, scope, base) &&
    entry.writes === marker.writes && entry.updatedAt === marker.updatedAt && entry.hash === marker.hash;
}

// These are local receipts. Other modules may have pending work or a different
// owner. Never project, normalize or return anything from their payloads.
function inspect(row, { scope, base, hashString, marker, stats }) {
  const context = row?.saveContext;
  const entry = context?.entries?.[key];
  if (context?.scope !== scope || entry?.principalScope !== scope) return;
  stats.sameScope++;
  if (entry.serverRevision !== base && !(entry.pendingCentralSync === true && entry.pendingBaseRevision === base)) return;
  stats.sameBase++;
  if (!automatic.has(row.reason) || !completedWrite(entry)) return null;
  // Hydration can advance serverRevision without updating the native bytes.
  const acknowledged = entry.pendingCentralSync === false && entry.serverRevision === base &&
    entry.pendingBaseRevision === base - 1;
  if (!acknowledged && !sameDraft(entry, marker, scope, base)) return null;
  if (row.schema !== "football-science-backup-v1" || row.app !== "Football Science" ||
      !timestamp(row.createdAt) || row.retainedOrphan || row.recovery || row.archiveFormat ||
      !record(context.entries) || !record(row.storage) || !record(row.recoveryState) ||
      Object.hasOwn(row.recoveryState, key) || !Array.isArray(row.recoverySeparations) ||
      row.recoverySeparations.includes(key) || !record(row.recoveryCopies) ||
      !Array.isArray(row.summary?.entries)) return { error: "snapshot-format" };
  const text = row.storage[key];
  const summaries = row.summary.entries.filter(item => item?.key === key);
  if (typeof text !== "string" || summaries.length !== 1 || summaries[0].size !== text.length ||
      summaries[0].hash !== hashString(text)) return { error: "snapshot-summary" };
  // A later cached view can have a consistent snapshot summary yet differ
  // from the pending generation. Such bytes are not the marked draft.
  if (typeof entry.hash !== "string" || !entry.hash || summaries[0].hash !== entry.hash ||
      (entry.size !== undefined && entry.size !== text.length)) {
    return acknowledged ? { error: "base-receipt" } : null;
  }
  if (!acknowledged && marker.size !== undefined && marker.size !== text.length) return null;
  let value;
  try { value = JSON.parse(text); } catch { return { error: "scouting-json" }; }
  if (!record(value) || !Array.isArray(value.lists) || !record(value.shadowXi) || !record(value.myTeam) ||
      !Array.isArray(value.reports)) return { error: "scouting-shape" };
  return { acknowledged, text };
}

// One full envelope at a time. A failed read is retried once in a separate
// read-only transaction; malformed receipts are never retried as valid ones.
async function readReceipt(db, store, id, review, current) {
  let row;
  try {
    const read = () => readStore(db, store, objectStore => objectStore.get(id));
    try { row = await read(); }
    catch {
      if (!current()) return;
      row = await read();
    }
  } catch { return { error: "row-read" }; }
  if (!current()) return;
  if (row?.id !== id) return { error: "changed-row" };
  if (isArchived(row)) {
    if (row.scope !== review.scope) return;
    try { row = await decodeArchived(db, row, store); }
    catch { return { error: "archive-decode" }; }
    if (!current()) return;
  }
  return inspect(row, review);
}

// Never stop at the first receipt. A different value with the same short hash
// makes the match ambiguous. Any incomplete scan withholds both raw copies.
export async function findScoutingBase({ indexedDB, databaseName, storeName = "snapshots",
  scope, base, hashString, isCurrent, onProgress, pendingEntry }) {
  const current = () => {
    try { return isCurrent() === true; } catch { return false; }
  };
  const stats = { scanned: 0, total: 0, unreadable: 0, verifiedBases: 0, matchingDrafts: 0,
    sameScope: 0, sameBase: 0, cause: "" };
  let unverified = 0;
  const result = (status, cause) => ({ status, stats: { ...stats, cause }, ...(unverified ? { unverified } : {}) });
  const stale = () => result("stale", "scope-changed");
  if (!current() || !isTeamScope(scope)) return stale();
  if (!Number.isSafeInteger(base) || base <= 0 || !databaseName || typeof hashString !== "function") {
    return result("partial", "invalid-request");
  }
  const marker = isPendingGeneration(pendingEntry, scope, base) ? { ...pendingEntry } : null;
  const review = { scope, base, hashString, marker, stats };
  let db, stage = "database";
  try {
    const databases = await indexedDB.databases();
    if (!current()) return stale();
    if (!databases.some(item => item.name === databaseName)) return result("missing", "database-absent");
    db = await openArchiveDatabase(indexedDB, databaseName);
    if (!current()) return stale();
    stage = "store-count";
    const count = () => readStore(db, storeName, store => {
      if (store.keyPath !== "id") throw new Error("Unknown history store");
      return store.count();
    });
    stats.total = await count();
    let original, draft, conflictingBase = false, conflictingDraft = false;
    stage = "key-scan";
    for await (const id of storedKeys(db, storeName, current)) {
      if (!current()) return stale();
      stats.scanned++;
      if (stats.scanned > stats.total) return result("partial", "collection-changed");
      let receipt;
      if (typeof id !== "string" || !id) receipt = { error: "invalid-key" };
      else if (!id.startsWith("!fs-block-v1:")) {
        try { receipt = await readReceipt(db, storeName, id, review, current); }
        catch { receipt = { error: "row-check" }; }
      }
      if (!current()) return stale();
      if (receipt?.error) {
        stats.unreadable++;
        stats.cause ||= receipt.error;
      } else if (receipt === null) unverified++;
      else if (receipt?.acknowledged) {
        stats.verifiedBases++;
        original ??= receipt.text;
        conflictingBase ||= original !== receipt.text;
      } else if (receipt) {
        stats.matchingDrafts++;
        draft ??= receipt.text;
        conflictingDraft ||= draft !== receipt.text;
      }
      if (stats.scanned === 1 || stats.scanned % 10 === 0 || stats.scanned === stats.total) {
        onProgress?.(stats.scanned, stats.total);
      }
    }
    if (!current()) return stale();
    stage = "store-count";
    const finalCount = await count();
    if (!current()) return stale();
    if (stats.scanned !== stats.total || finalCount !== stats.total) return result("partial", "collection-changed");
    if (stats.unreadable) return result("partial", stats.cause);
    if (conflictingBase || conflictingDraft) return result("ambiguous", conflictingBase ? "multiple-bases" : "multiple-drafts");
    const answer = original === undefined ? result("missing", "no-verified-base") : result("found", "complete");
    if (original !== undefined) answer.value = original;
    if (draft !== undefined) answer.pendingValue = draft;
    return answer;
  } catch {
    return current() ? result("partial", stage) : stale();
  } finally { db?.close(); }
}
