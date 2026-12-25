import { snapshotProtectionReason, measureStoredRow } from './snapshot-protection-diagnostic.mjs';

export const databases = [
  { name: "football-science-data-safety-v1", label: "Safety and Sessions", stores: ["snapshots", "latest", "offline-operations-v1"] },
  { name: "football-science-library-v1", label: "Exercise Library", stores: ["baselines", "pending", "recovery", "access"] },
  { name: "football-science-medical-drafts-v1", label: "Medical recovery", stores: ["drafts", "catalog"] },
  { name: "football-science-snapshots-compact-v1", label: "Additional saved copies", stores: ["versions", "blocks"] },
  { name: "football-science-history-drafts-v1", label: "Separate recovery drafts", stores: ["drafts", "catalog"],
    labels: { drafts: "Recovery draft copies", catalog: "Recovery draft metadata" } },
];
const category = (labels, status, fallback) => Object.hasOwn(labels, status) ? labels[status] : fallback;
const empty = (label, status) => ({ label, status, records: 0, totalRecords: status === "absent" ? 0 : null,
  approximateJsonUtf16Bytes: 0, binaryBytes: 0, groups: [], protection: [], stores: [], unknownStores: 0, stoppedBecause: null });
export const historyLabel = "Safety snapshots and recovery";
const storeLabels = { snapshots: historyLabel, latest: "Safety latest copies and Sessions edits",
  "offline-operations-v1": "Shared operations", baselines: "Library read cache", pending: "Library pending and review edits",
  recovery: "Library recovery originals", access: "Library access metadata", drafts: "Medical retained drafts", catalog: "Medical recovery metadata",
  versions: "Compact versions", blocks: "Compact content blocks" };

export function classify(store, row, spec) {
  if (store === "snapshots" && row?.archiveFormat === "block-v1")
    return row.id?.includes?.(":image:") ? "Archived image blocks" : "Archived draft blocks";
  if (store === "snapshots" && row?.archiveFormat === "history-v1") return "Archived safety versions";
  if (spec?.name === 'football-science-history-drafts-v1') return spec.labels[store];
  if (store === 'versions') return row?.format === 1 && ['standalone', 'pooled'].includes(row.mode)
    ? 'Compact versions retained (integrity not checked)' : 'Unknown compact versions retained';
  if (store === 'blocks') return 'Compact content blocks retained (references not checked)';
  if (store === "catalog") return "Medical recovery metadata";
  if (store === "drafts") return "Medical retained drafts";
  if (store === "snapshots") return row?.reason === "session-planner-recovery-review" ? "Sessions recovery snapshots"
    : row?.reason === "session-planner-quota-fallback" ? "Sessions fallback snapshots" : "Safety snapshots";
  if (store === "latest") {
    if (!String(row?.id || "").startsWith("session-save:")) return "Safety latest copies";
    return category({ pending: "Sessions pending edits", review: "Sessions review edits", archived: "Sessions archived edits" }, row.status, "Sessions unclassified edits");
  }
  if (store === "offline-operations-v1") return category({ pending: "Shared pending operations", review: "Shared review operations", applied: "Shared applied operations" }, row?.status, "Shared unclassified operations");
  if (store === "pending") return row?.status === "review" ? "Library review edits" : row?.status === "pending" ? "Library pending edits" : "Library unclassified edits";
  return { baselines: "Library read cache", recovery: "Library recovery originals", access: "Library access metadata" }[store];
}

function addGroup(map, label, { approximateJsonUtf16Bytes, binaryBytes }) {
  const group = map.get(label) || { label, records: 0, approximateJsonUtf16Bytes: 0 };
  group.records++;
  group.approximateJsonUtf16Bytes += approximateJsonUtf16Bytes;
  if (binaryBytes) group.binaryBytes = (group.binaryBytes || 0) + binaryBytes;
  map.set(label, group);
}

// Both the bounded check and the extended history check use identical
// classifications. Only aggregate counters leave the inspection.
export function createInventory(spec, snapshotPolicy) {
  const report = empty(spec.label, "complete"), groups = new Map(), protection = new Map();
  const summaries = new Map(), pinned = new Set();
  function register(name) {
    const summary = {
      label: spec.labels?.[name] || storeLabels[name],
      totalRecords: null, scannedRecords: 0, approximateJsonUtf16Bytes: 0, binaryBytes: 0,
      status: "partial", stoppedBecause: null,
    };
    report.stores.push(summary);
    summaries.set(name, summary);
    return summary;
  }
  function record(name, value, { isLatestCache = false } = {}) {
    const summary = summaries.get(name);
    const size = measureStoredRow(value);
    addGroup(groups, classify(name, value, spec), size);
    if (isLatestCache) {
      if (typeof value?.sourceSnapshotId === "string") pinned.add(value.sourceSnapshotId);
      for (const ref of Array.isArray(value?.recentSnapshotRefs) ? value.recentSnapshotRefs : []) {
        if (typeof ref?.id === "string") pinned.add(ref.id);
      }
    }
    if (name === "snapshots") addGroup(protection, snapshotProtectionReason(value, {
      policy: summaries.get("latest")?.status === "complete" ? snapshotPolicy : undefined, pinned,
    }), size);
    report.records++;
    summary.scannedRecords++;
    report.approximateJsonUtf16Bytes += size.approximateJsonUtf16Bytes;
    summary.approximateJsonUtf16Bytes += size.approximateJsonUtf16Bytes;
    report.binaryBytes += size.binaryBytes;
    summary.binaryBytes += size.binaryBytes;
  }
  function summarize() {
    report.groups = [...groups.values()];
    report.protection = [...protection.values()];
    if (!report.unknownStores && report.stores.length && report.stores.every(store => Number.isInteger(store.totalRecords)))
      report.totalRecords = report.stores.reduce((total, store) => total + store.totalRecords, 0);
    return report;
  }
  return { report, summaries, register, record, summarize };
}

function inspectStore(store, summary, { maxRecords, maxBytes, isActive, record, onDone, onError }) {
  const workFirst = store.name === "latest";
  let deferredCache = false;
  const withinBudget = () => {
    if (summary.scannedRecords >= maxRecords) summary.stoppedBecause = "records";
    else if (summary.approximateJsonUtf16Bytes + summary.binaryBytes >= maxBytes) summary.stoppedBecause = "bytes";
    if (!summary.stoppedBecause) return true;
    onDone();
    return false;
  };
  const complete = () => {
    summary.status = "complete";
    onDone();
  };
  const readValue = (key, consume) => {
    const request = store.get(key);
    request.onerror = onError;
    request.onsuccess = () => {
      if (!isActive()) return;
      try { consume(request.result); }
      catch { onError(); }
    };
  };
  const request = workFirst ? store.openKeyCursor() : store.openCursor();
  request.onerror = onError;
  request.onsuccess = () => {
    if (!isActive()) return;
    try {
      const cursor = request.result;
      if (!cursor) {
        if (!deferredCache) complete();
        else if (withinBudget()) readValue("latest", value => {
          record(value, { isLatestCache: true });
          complete();
        });
        return;
      }
      // The latest cache shares its store with Sessions writes. Do not load
      // its payload while there are still work rows to inspect.
      if (workFirst && cursor.key === "latest") {
        deferredCache = true;
        cursor.continue();
        return;
      }
      if (!withinBudget()) return;
      const recordAndContinue = value => {
        record(value);
        cursor.continue();
      };
      if (workFirst) readValue(cursor.primaryKey, recordAndContinue);
      else recordAndContinue(cursor.value);
    } catch { onError(); }
  };
}

// Counts and approximate serialized sizes only. Never use the write-capable
// connection helper here: an inspection must never commit a schema upgrade.
// If a database vanishes after enumeration, abort its open. WebKit can retain
// a version-zero metadata placeholder even after that native abort; do not delete it.
function inspectDatabase(factory, spec, { timeoutMs, maxRecords, maxBytes, snapshotPolicy }) {
  return new Promise(resolve => {
    const { report, summaries, register, record, summarize } = createInventory(spec, snapshotPolicy);
    let database, transaction, request, ended = false;
    const finish = (status, stoppedBecause = null) => {
      if (ended) return;
      ended = true; clearTimeout(timer);
      report.status = status; report.stoppedBecause = stoppedBecause;
      for (const store of report.stores) {
        if (store.status !== "complete" && !store.stoppedBecause) store.stoppedBecause = stoppedBecause || "unavailable";
      }
      if (status !== "complete") { try { transaction?.abort(); } catch {} }
      database?.close(); resolve(summarize());
    };
    const timer = setTimeout(() => finish("partial", "timeout"), timeoutMs);
    try {
      request = factory.open(spec.name); // No version: never request an upgrade.
      request.onupgradeneeded = () => { request.transaction.abort(); };
      request.onerror = request.onblocked = () => finish("unavailable");
      request.onsuccess = () => {
        database = request.result;
        if (ended) { database.close(); return; }
        database.onversionchange = () => finish("partial");
        const stores = spec.stores.filter(name => database.objectStoreNames.contains(name));
        report.unknownStores = [...database.objectStoreNames].filter(name => !spec.stores.includes(name)).length;
        if (!stores.length) { finish("unavailable"); return; }
        try {
          transaction = database.transaction(stores, "readonly");
          transaction.oncomplete = () => {
            const incomplete = report.stores.find(store => store.status !== "complete");
            if (incomplete) finish("partial", incomplete.stoppedBecause);
            else if (report.unknownStores) finish("partial", "unknown-stores");
            else finish("complete");
          };
          transaction.onerror = transaction.onabort = () => finish("partial");

          // Reserve separate shares so the scan can describe retained work
          // even when unrelated history or cache uses up its own allowance.
          const storeMaxRecords = Math.floor(maxRecords / stores.length);
          const storeMaxBytes = Math.floor(maxBytes / stores.length);
          for (const store of stores) {
            const summary = register(store);
            const count = transaction.objectStore(store).count();
            count.onsuccess = () => { if (!ended) summary.totalRecords = count.result; };
            count.onerror = () => finish("partial");
          }

          const inspect = (name, onDone = () => {}) => {
            const summary = summaries.get(name);
            inspectStore(transaction.objectStore(name), summary, {
              maxRecords: storeMaxRecords, maxBytes: storeMaxBytes, isActive: () => !ended, onDone,
              onError: () => finish("partial"),
              record: (value, metadata) => record(name, value, metadata),
            });
          };
          const hasLatest = summaries.has("latest"), hasSnapshots = summaries.has("snapshots");
          for (const store of stores) {
            // Keep the latest pointer and snapshots in the same read-only
            // transaction. If the latest row was unread, stay conservative
            // about whether any inspected snapshot is ordinary history.
            if (store === "snapshots" && hasLatest) continue;
            if (store === "latest" && hasSnapshots) inspect(store, () => inspect("snapshots"));
            else inspect(store);
          }
        } catch { finish("unavailable"); }
      };
    } catch { finish("unavailable"); }
  });
}

export async function collectIndexedDbStorageHealth({ indexedDB, timeoutMs = 2000, maxRecords = 3000, maxBytes = 100 * 1024 * 1024, snapshotPolicy } = {}) {
  const unavailable = () => ({ status: "unavailable", databases: databases.map(spec => empty(spec.label, "unavailable")) });
  if (!indexedDB?.databases) return unavailable();
  let timer, available;
  try {
    available = await Promise.race([indexedDB.databases(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error()), timeoutMs);
    })]);
    if (!Array.isArray(available)) return unavailable();
  } catch { return unavailable(); }
  finally { clearTimeout(timer); }
  const rows = await Promise.all(databases.map(spec => available.some(row => row.name === spec.name)
    ? inspectDatabase(indexedDB, spec, { timeoutMs, maxRecords, maxBytes, snapshotPolicy }) : empty(spec.label, "absent")));
  return { status: rows.every(row => ["complete", "absent"].includes(row.status)) ? "complete" : "partial", databases: rows };
}
