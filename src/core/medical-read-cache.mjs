import { exclusiveWindow } from "./storage-maintenance-window.mjs";

// Only an exact, oversized server mirror may leave localStorage. Nothing
// here writes to the clinical journal, acknowledges a save or resolves a report.
const storageKey = "football-data-safety-v1";

export async function releaseMedicalReadCache({ win, key, scope, revision, value, read, remove, isCurrent, useMemory }) {
  const locks = win.navigator.locks;
  if (!locks || !scope || !Number.isSafeInteger(revision) || revision < 1 || !win.indexedDB?.databases) return;
  function safe() {
    if (!isCurrent() || read(key) !== value || read(storageKey + ":medical-recovery")) return false;
    const manifest = JSON.parse(read(storageKey));
    if (!manifest?.entries || typeof manifest.entries !== "object" || Array.isArray(manifest.entries)) return false;
    const entry = manifest.entries[key];
    if (entry && (typeof entry !== "object" || Array.isArray(entry) || entry.localWritePrepared ||
        entry.pendingCentralSync || entry.deletedAt || entry.serverRevision > revision ||
        (entry.principalScope && entry.principalScope !== scope))) return false;
    const issues = manifest.localSaveIssues || [];
    if (issues.some(row => row.key === key && (row.scope !== scope || row.medicalWrite ||
        row.message !== `Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.`))) return false;
    return !manifest.lastError || manifest.lastKey !== key || issues.some(row =>
      row.key === key && row.id && row.id === manifest.lastErrorIssueId && row.message === manifest.lastError);
  }
  await locks.request("footballscience-medical-read-cache", { ifAvailable: true }, async lock => {
    if (!lock || !safe()) return;
    const databases = await win.indexedDB.databases();
    if (databases.some(db => db.name === "football-science-medical-drafts-v1")) return;
    if (!await exclusiveWindow(win) || !safe()) return;
    // Keep the existing authorized projection available continuously. Going
    // through the regular Storage wrapper would enqueue a clinical deletion.
    remove(key);
    if (read(key) === null) useMemory();
  });
}
