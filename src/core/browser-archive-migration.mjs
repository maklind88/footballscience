import { archivePins, openArchiveDatabase, readStore, storedKeys } from "./browser-archive-read.mjs";
import { createArchiveEncoder, decodeArchived, isArchived, isArchiveBlock } from "./browser-archive-codec.mjs";
import { eligibleHistory, replaceHistory } from "./browser-archive-store.mjs";
import { withSnapshotHistoryLock } from "./snapshot-history-lock.mjs";
import { createWindowProbe } from "./storage-maintenance-window.mjs";

const databaseName = "football-science-data-safety-v1";
const read = (db, id) => readStore(db, "snapshots", store => store.get(id));

export async function migrateHistory({ win, scope, current, progress, probe = createWindowProbe, expand = false }) {
  const { indexedDB, navigator } = win;
  const result = { migrated: 0, verified: 0, skipped: 0, pinned: 0, unsupported: 0, images: 0,
    newImages: 0, rawBytes: 0, encodedBytes: 0, scanned: 0, total: 0, status: "stopped" };
  if (!scope || !current() || !navigator.locks?.request || !win.CompressionStream ||
      !win.DecompressionStream || !win.crypto?.subtle) return result;
  const db = await openArchiveDatabase(indexedDB, databaseName);
  try {
    const tx = db.transaction(["snapshots", "latest"]);
    if (["snapshots", "latest"].some(name => tx.objectStore(name).keyPath !== "id")) return result;
    const latest = await readStore(db, "latest", store => store.get("latest"));
    if (latest?.id !== "latest" || latest.saveContext?.scope !== scope || !latest.sourceSnapshotId) {
      result.status = "ownership";
      return result;
    }
    const pins = archivePins(latest);
    const ids = [];
    for await (const key of storedKeys(db, "snapshots", current)) {
      if (typeof key === "string" && !key.startsWith("!fs-block-v1:")) ids.push(key);
      if (ids.length > 20000) return result;
    }
    result.total = ids.length;
    const exclusive = await probe(win);
    const check = async () => {
      if (!current() || !await exclusive()) { result.status = "busy"; return false; }
      return current();
    };
    if (!await check()) return result;
    const encode = createArchiveEncoder(scope);
    for (const id of ids) {
      if (!current()) break;
      const row = await read(db, id);
      if (!current() || !row || row.id !== id) return result;
      result.scanned++;
      progress?.({ ...result });
      if (isArchiveBlock(row)) continue;
      if (isArchived(row) && row.scope === scope) {
        const saved = { manifest: row };
        const source = await decodeArchived(db, row, "snapshots", saved);
        if (expand) {
          saved.text = JSON.stringify(source);
          const committed = await withSnapshotHistoryLock(() =>
            replaceHistory(db, saved, current, check, true), { locks: navigator.locks });
          if (!committed.written || JSON.stringify(await read(db, id)) !== saved.text) return result;
          result.migrated++;
        }
        result.verified++;
        continue;
      }
      if (expand) continue;
      if (pins.has(id)) { result.pinned++; continue; }
      if (!eligibleHistory(row, scope, pins)) { result.skipped++; continue; }
      let prepared;
      try { prepared = await encode(row); }
      catch { result.unsupported++; continue; }
      if (!current()) break;
      const committed = await withSnapshotHistoryLock(() =>
        replaceHistory(db, prepared, current, check), { locks: navigator.locks });
      if (!committed.written) return result;
      result.migrated++;
      const saved = await read(db, id);
      if (JSON.stringify(saved) !== JSON.stringify(prepared.manifest) ||
          JSON.stringify(await decodeArchived(db, saved)) !== prepared.text) return result;
      result.verified++;
      result.images += saved.imageRefs.length;
      result.newImages += committed.images;
      result.rawBytes += saved.rawBytes;
      result.encodedBytes += committed.added;
    }
    if (current() && result.scanned === result.total) result.status = "complete";
  } catch {
    // No exception text or record metadata leaves this local maintenance action.
    // Completed versions are individually recoverable, even after interruption.
  } finally { db.close(); }
  return result;
}

export function mountMigration({ progress, current, scope, documentRef: doc }, report) {
  if (!report.standard && !report.archived) return;
  const host = doc.createElement("div");
  host.dataset.archiveAction = "";
  progress.after(host);
  const detail = doc.createElement("p"), button = doc.createElement("button");
  detail.setAttribute("aria-live", "polite");
  detail.textContent = "Store repeated images once and compress older backup versions for this account and team on this device. " +
    "Every version is checked before and after conversion. Current saves and sync queues stay as they are. " +
    "Use one Football Science tab. Keep the current app version to read compact copies.";
  button.type = "button";
  button.textContent = "Compact and verify local history";
  host.append(detail, button);
  button.addEventListener("click", async () => {
    const inspect = progress.previousElementSibling;
    if (!current() || button.disabled) return;
    inspect.disabled = button.disabled = true;
    detail.textContent = "Checking access to local history…";
    try {
      const result = await migrateHistory({ win: doc.defaultView, current, scope,
        progress: state => {
          detail.textContent = "Checking history " + state.scanned + " of " + state.total + " · " +
            state.verified + " verified. Close to pause. You can safely resume.";
        } });
      if (!current()) return;
      const heading = result.status === "complete" ? "History check finished." :
        result.status === "ownership" ? "The latest reference could not be confirmed for this account. No changes made." :
        result.status === "busy" ? "Use one Football Science tab and try again." :
        "Verification stopped. Keep browser data and retry with the current app.";
      const lines = [heading, result.migrated + " converted · " + result.verified + " verified including earlier conversions.",
        result.images + " embedded image occurrences · " + result.newImages + " new image blocks.",
        "Unchanged · " + result.pinned + " referenced, " + result.skipped + " outside scope or protected, " +
        result.unsupported + " unsupported.", "Run the inspection again for updated sizes."];
      try {
        const usage = await doc.defaultView.navigator.storage.estimate();
        lines.push("Current browser estimate · " + (usage.usage / 1048576).toFixed(2) + " MiB");
      } catch {}
      if (current()) {
        detail.style.whiteSpace = "pre-line";
        detail.textContent = lines.join("\n");
      }
    } catch {
      if (current()) detail.textContent = "History unavailable. Keep browser data and reopen this check.";
    } finally {
      inspect.disabled = button.disabled = false;
    }
  });
}
