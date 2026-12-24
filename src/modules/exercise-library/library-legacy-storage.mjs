import { libraryRecords, librarySaveKeys, sameLibraryRecord } from "./library-save-protocol.mjs";

const [primary] = librarySaveKeys;
const backup = "football-session-exercise-library-backup-v1";
const manifestKey = "football-data-safety-v1";
const kind = "library-legacy-pair-v1";
const unchanged = status => ({ status, bytes: 0 });

function capture(read, scope) {
  const manifest = JSON.parse(read(manifestKey));
  const entries = manifest?.entries;
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) return null;
  const pair = [primary, backup];
  if (manifest.localSaveIssues?.some(row => pair.includes(row.key)) ||
      (manifest.lastError && pair.includes(manifest.lastKey) && !manifest.lastErrorIssueId)) return null;
  for (const key of pair) {
    const entry = entries[key];
    if (entry && (typeof entry !== "object" || Array.isArray(entry) || entry.pendingCentralSync ||
        entry.localWritePrepared || entry.deletedAt || (entry.principalScope && entry.principalScope !== scope))) return null;
  }
  return { value: read(primary), backupValue: read(backup),
    entry: entries[primary] ?? null, backupEntry: entries[backup] ?? null };
}

function matchingPair(pair) {
  if (typeof pair?.value !== "string" || typeof pair.backupValue !== "string") return false;
  const items = libraryRecords(pair.value), copy = JSON.parse(pair.backupValue);
  return items.length > 0 && copy?.schema === backup && copy.count === items.length &&
    typeof copy.savedAt === "string" && Number.isFinite(Date.parse(copy.savedAt)) &&
    JSON.stringify(copy.exercises) === JSON.stringify(items);
}

function authorized(pair, scope, serverValue, serverBackup, originals) {
  // A live library can have grown since the old copy was saved. The prior
  // scoped, verified archive can also prove ownership of those exact bytes.
  const primaryKnown = pair.value === serverValue ||
    originals.some(row => row.scope === scope && row.key === primary && row.value === pair.value &&
      row.metadata?.ownership === "central-content-match");
  const backupKnown = pair.backupEntry?.principalScope === scope || pair.backupValue === serverBackup;
  if (!primaryKnown) {
    // Ownership alone does not prove a saved generation. Accept an exact
    // server backup or an older list whose records all still exist unchanged.
    const items = JSON.parse(pair.backupValue).exercises;
    if (JSON.stringify(items) !== pair.value) return false;
    if (pair.backupValue !== serverBackup) {
      const current = new Map(libraryRecords(serverValue).map(item => [item.id, item]));
      if (!items.every(item => sameLibraryRecord(item, current.get(item.id)))) return false;
    }
  }
  // Without independent ownership, permit only a standard envelope around
  // the authorized exercises. Extra fields may contain another user's data.
  return backupKnown || Object.keys(JSON.parse(pair.backupValue)).every(key =>
    ["schema", "savedAt", "count", "exercises"].includes(key));
}

function validBaseline(row, scope, value, revision) {
  return row?.key === primary && row.scope === scope && row.revision === revision && row.value === value;
}

// This is a relocation, not a replay. Native removals must bypass the patched
// application write path, which would otherwise enqueue a server deletion.
export async function relocateLegacyLibrary({ client, scope, isCurrent, canWrite, readNative, removeNative,
  revision, serverValue, serverBackup, exclusive }) {
  const current = () => scope && isCurrent() && canWrite(primary) && client.centralValue(primary) === serverValue;
  try {
    if (!current() || !Number.isSafeInteger(revision) || revision < 1 ||
        typeof serverValue !== "string" || !libraryRecords(serverValue).length) return unchanged("unverified");
    const pair = capture(readNative, scope);
    if (!matchingPair(pair) || pair.entry?.serverRevision > revision) return unchanged("retained");
    const store = client.store;
    const baseline = await store.baseline(scope, primary);
    if (!validBaseline(baseline, scope, serverValue, revision) || !(await store.mayReadOffline(scope, primary)) ||
        (await store.list(scope)).length || !current()) return unchanged("pending");
    if (!authorized(pair, scope, serverValue, serverBackup, await store.list(scope, "recovery")) ||
        !current()) return unchanged("owner");
    if (!await exclusive()) return unchanged("busy");
    if (!current()) return unchanged("changed");
    const { value, ...metadata } = pair;
    const identity = { kind, savedAt: JSON.parse(pair.backupValue).savedAt, entry: pair.entry, backupEntry: pair.backupEntry };
    const archived = await store.archive(scope, primary, value, { ...metadata, kind }, identity);
    // Verify the same recovery path used by export, in a separate transaction
    // after commit. The complete original backup envelope is retained verbatim.
    const exported = await client.exportRecovery();
    const saved = exported.recovery.find(row => row.id === archived.id);
    if (!saved || saved.scope !== scope || saved.key !== primary || saved.value !== value ||
        JSON.stringify(saved.metadata) !== JSON.stringify({ ...metadata, kind }) || exported.pending.length ||
        !exported.baselines.some(row => validBaseline(row, scope, serverValue, revision)) ||
        !await store.mayReadOffline(scope, primary)) return unchanged("unverified");
    if (!await exclusive()) return unchanged("busy");
    // No yield between the last context, generation and native byte checks
    // and release. A partial removal always leaves both copies in recovery.
    const latest = capture(readNative, scope);
    if (!current() || latest?.value !== value || latest.backupValue !== pair.backupValue ||
        JSON.stringify(latest.entry) !== JSON.stringify(pair.entry) ||
        JSON.stringify(latest.backupEntry) !== JSON.stringify(pair.backupEntry)) return unchanged("changed");
    removeNative(backup);
    if (readNative(backup) !== null || readNative(primary) !== value || !current()) return unchanged("changed");
    removeNative(primary);
    if (readNative(primary) !== null) return unchanged("changed");
    return { status: "moved", bytes: 2 * (primary.length + backup.length + value.length + pair.backupValue.length) };
  } catch { return unchanged("unavailable"); }
}
