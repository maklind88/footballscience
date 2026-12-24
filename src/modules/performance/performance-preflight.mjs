import { inspectBatch, entryIdentity, overlaps } from "./performance-intake.mjs";

export async function readUTF8(file) {
  if (file.size > 160000) throw new Error("Split into batches of up to 160 kB.");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
}

// Read only. Browser files and future connectors feed the same bounded sequence.
// Keep raw rows and identifiers out of the returned report.
export async function checkSources(kind, inputs, scope, mapping = {}, saved = [], signal) {
  const reports = [],
    seen = new Map(),
    bySession = new Map();
  const existing = new Set(saved.map(entryIdentity));
  let total = 0;
  const issue = (report, row, message) => {
    if (!report.issues.has(row)) report.issues.set(row, message);
  };
  for await (const input of inputs) {
    signal?.throwIfAborted();
    if (reports.length >= 20) throw new Error("Select up to 20 files from one week.");
    const report = { file: reports.length + 1, rows: 0, existing: 0, issues: new Map() };
    reports.push(report);
    let batch;
    try {
      const raw = typeof input.raw === "string" ? input.raw : await readUTF8(input);
      batch = inspectBatch(kind, raw, scope, mapping, saved, input.links || []);
    } catch (error) {
      issue(report, 0, error instanceof SyntaxError ? "Invalid JSON" : error.message);
      continue;
    }
    signal?.throwIfAborted();
    report.rows = batch.count;
    total += batch.count;
    if (total > 2000) throw new Error("Split into groups of up to 2,000 rows.");
    for (const error of batch.issues) issue(report, error.row, error.message);
    for (const item of batch.items) {
      const key = entryIdentity(item);
      const prior = seen.get(key);
      const flag = (other, reason) => {
        issue(report, item.row, reason + " in file " + other.report.file + ", row " + other.item.row);
        issue(other.report, other.item.row, reason + " in file " + report.file + ", row " + item.row);
      };
      if (existing.has(key)) report.existing++;
      if (prior) flag(prior, "Same record");
      else seen.set(key, { report, item });
      if (kind !== "drill") continue;
      const session = JSON.stringify([item.activityId, item.playerId]);
      const intervals = bySession.get(session) || [];
      for (const other of intervals) {
        if (other.report !== report && overlaps(other.item, item)) flag(other, "Overlapping interval");
      }
      intervals.push({ report, item });
      bySession.set(session, intervals);
    }
  }
  return reports.map(({ issues, ...stats }) => ({
    ...stats,
    issues: [...issues].map(([row, message]) => ({ row, message })),
  }));
}
