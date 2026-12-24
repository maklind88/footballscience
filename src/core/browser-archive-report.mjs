import { databases, classify } from "./indexeddb-storage-health.mjs";
import { openArchiveDatabase, readStore, storedKeys, archivePins } from "./browser-archive-read.mjs";
import { isReviewableSnapshot } from "./snapshot-history-format.mjs";

const known = [...databases,
  { name: "football-science-presentation-media", label: "Presentation attachments", stores: ["attachments"] },
  { name: "football-science-video-thumbnails", label: "Video previews", stores: ["clipThumbnails"] },
  { name: "football-science-video-handles", label: "Video references", stores: ["videoHandles"] },
  { name: "football-science-tracking-preannotation-reviews", label: "Tracking drafts", stores: ["drafts"] },
  { name: "football-science-local-tracking-workspaces", label: "Tracking", stores: ["tracks", "chunks", "corrections"] },
];
const encoder = new TextEncoder();
const size = bytes => (bytes / 1048576).toFixed(2) + " MiB";
const fixed = (report, label, bytes) => {
  const group = report.groups[label] ||= { rows: 0, bytes: 0 };
  group.rows++;
  group.bytes += bytes;
};

function describe(row, report, store, spec, scope, keys, pins) {
  let binary = 0;
  const text = JSON.stringify(row, (_, value) => {
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) { binary += value.byteLength; return null; }
    if (value instanceof Blob) { binary += value.size; return null; }
    return value;
  });
  if (typeof text !== "string") throw new Error("Unsupported record");
  const bytes = encoder.encode(text).length + binary;
  const label = databases.includes(spec) ? classify(store, row, spec) : spec.label;
  fixed(report, label || "Other records", bytes);
  report.rows++;
  for (const match of text.matchAll(/data:image\/[^"\\\s]+/gi)) {
    report.images++;
    report.imageBytes += encoder.encode(match[0]).length;
  }
  if (store !== "snapshots") return;
  const context = row?.saveContext;
  const entries = Object.values(context?.entries || {});
  const own = context?.scope === scope;
  if (pins.has(row?.id)) report.pinned++;
  if (!context?.scope) report.unscoped++;
  else if (!own) report.other++;
  else if (entries.some(entry => entry?.principalScope && entry.principalScope !== scope)) report.mixed++;
  else report.matching++;
  if (entries.some(entry => entry?.pendingCentralSync || entry?.localWritePrepared)) report.flagged++;
  if (isReviewableSnapshot(row, scope, keys)) report.reviewable++;
  if (row?.schema === "football-science-backup-v1" && row.app === "Football Science") report.standard++;
  report.largest = Math.max(report.largest, bytes);
}

// Returns only fixed group names and measurements. A scope match is not a grant to open, sync or delete a copy.
export async function measureArchive({ indexedDB, current, scope, storageLabels, update }) {
  const available = (await indexedDB.databases()).map(row => row.name);
  const keys = new Set(Object.keys(storageLabels || {}));
  const report = { rows: 0, groups: {}, images: 0, imageBytes: 0, pinned: 0, flagged: 0,
    unscoped: 0, mixed: 0, matching: 0, other: 0, standard: 0, reviewable: 0, largest: 0,
    unknown: available.filter(name => !known.some(spec => spec.name === name)).length, changed: 0 };
  for (const spec of known) {
    if (!current()) throw new Error("Inspection cancelled");
    if (!available.includes(spec.name)) continue;
    const db = await openArchiveDatabase(indexedDB, spec.name);
    try {
      for (const name of db.objectStoreNames) {
        if (!spec.stores.includes(name)) { report.unknown++; continue; }
        const pins = name === "snapshots" && db.objectStoreNames.contains("latest")
          ? archivePins(await readStore(db, "latest", store => store.get("latest"))) : new Set();
        const count = await readStore(db, name, store => store.count());
        let scanned = 0;
        for await (const key of storedKeys(db, name, current)) {
          const row = await readStore(db, name, store => store.get(key));
          if (!current()) throw new Error("Inspection cancelled");
          if (row === undefined) { report.changed++; continue; }
          describe(row, report, name, spec, scope, keys, pins);
          scanned++;
          if (scanned % 10 === 1) update?.(spec.label, scanned, count);
        }
        if (count !== scanned || count !== await readStore(db, name, store => store.count())) report.changed++;
      }
    } finally { db.close(); }
  }
  return report;
}

export async function inspectArchive(options) {
  const { progress, current, navigatorRef } = options;
  const update = (label, n, count) => {
    progress.textContent = "Reading " + label + " · " + n + " of " + count + ". Close to stop.";
  };
  const report = await measureArchive({ ...options, update });
  const usage = await navigatorRef.storage?.estimate?.().catch(() => null);
  if (!current()) return;
  const lines = [
    "Inspected " + report.rows + " local records across accounts. " + report.unknown +
      " unknown databases or stores. Changes detected during inspection: " + report.changed + ".",
    "Sizes are estimates of UTF-8 JSON plus binary data. Embedded images are included in these totals.",
    ...Object.entries(report.groups).map(([label, value]) => label + " · " + value.rows + " · " + size(value.bytes)),
    "Embedded image occurrences · " + report.images + " · " + size(report.imageBytes),
    "Backup envelopes · " + report.standard + " · Largest history record " + size(report.largest),
    "History scope · " + report.matching + " matching, " + report.mixed + " mixed, " + report.other + " other, " +
      report.unscoped + " missing. Whole copies eligible for review · " + report.reviewable,
    "Referenced history · " + report.pinned + ". Historical pending or prepared markers · " + report.flagged +
      " copies. These markers do not measure current unsent edits.",
  ];
  if (usage) lines.push("Browser estimate · " + size(usage.usage) +
    (usage.usageDetails ? " · IndexedDB " + size(usage.usageDetails.indexedDB || 0) +
    " · Cache " + size(usage.usageDetails.caches || 0) : ""));
  progress.style.whiteSpace = "pre-line";
  progress.textContent = lines.join("\n");
}
