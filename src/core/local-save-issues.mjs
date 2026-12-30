// Advisory save failures belong to a module, principal scope and report generation.
// They contain no draft data and never authorize replay or a central receipt.
export function createLocalSaveIssues({ readManifest, mutateManifest, status, getScope, isProtectedKey, createId }) {
  const unpersisted = new Map();
  const identity = issue => JSON.stringify([issue.scope, issue.key]);
  const valid = issue => issue && typeof issue.id === "string" && typeof issue.scope === "string" &&
    typeof issue.message === "string" && isProtectedKey(issue.key);
  const stored = manifest => Array.isArray(manifest.localSaveIssues) ? manifest.localSaveIssues.filter(valid) : [];
  const current = manifest => {
    const rows = new Map(stored(manifest).map(issue => [issue.id, issue]));
    for (const issue of unpersisted.values()) rows.set(issue.id, issue);
    return [...rows.values()];
  };
  const scope = () => String(getScope() || "");
  const remember = issue => {
    status.lastError = issue.message;
    status.lastErrorIssueId = issue.id;
    status.lastErrorIssueMessage = issue.message;
  };

  function report(key, message, kind) {
    const issue = { id: createId(), key, scope: scope(), message, source: "write", cacheSeparated: true };
    if (kind === "quota" || kind === "storage") issue.kind = kind;
    if (key === "football-medical-team-v1") issue.medicalWrite = true;
    unpersisted.set(identity(issue), issue);
    const persisted = mutateManifest(manifest => {
      manifest.localSaveIssues = [...current(manifest).filter(row => identity(row) !== identity(issue)), issue];
      manifest.lastKey = key;
      manifest.lastError = message;
      manifest.lastErrorIssueId = issue.id;
    });
    remember(issue);
    if (persisted && stored(readManifest()).some(row => row.id === issue.id)) unpersisted.delete(identity(issue));
    return { key, scope: issue.scope, ids: [issue.id] };
  }

  function capture(key) {
    const owner = scope();
    const ids = current(readManifest()).filter(issue => issue.key === key && issue.scope === owner).map(issue => issue.id);
    return ids.length ? { key, scope: owner, ids } : null;
  }

  function resolve(captured) {
    if (!captured || captured.scope !== scope()) return;
    const ids = new Set(captured.ids);
    if (!current(readManifest()).some(row => ids.has(row.id))) return;
    const persisted = mutateManifest(manifest => {
      // Retire only reports observed before the successful write. A concurrent
      // report (including another tab's) must survive even for the same module.
      manifest.localSaveIssues = current(manifest).filter(row => !ids.has(row.id));
      if (ids.has(manifest.lastErrorIssueId)) {
        const remaining = manifest.localSaveIssues.find(row => row.scope === scope());
        manifest.lastError = remaining?.message || "";
        manifest.lastErrorIssueId = remaining?.id || "";
      }
    });
    // A failed metadata write must retain the warning, including its in-memory fallback.
    if (!persisted || stored(readManifest()).some(row => ids.has(row.id))) return;
    for (const [key, issue] of unpersisted) if (ids.has(issue.id)) unpersisted.delete(key);
    if (ids.has(status.lastErrorIssueId) && status.lastError === status.lastErrorIssueMessage) {
      const remaining = current(readManifest()).find(row => row.scope === scope());
      status.lastError = remaining?.message || "";
      status.lastErrorIssueId = remaining?.id || "";
      status.lastErrorIssueMessage = remaining?.message || "";
    }
  }

  function error(manifest = readManifest()) {
    const issue = current(manifest).find(row => row.scope === scope());
    if (issue) return issue.message;
    // Keep unowned legacy/operational failures visible. Never infer their owner from
    // lastKey, which ordinary writes may already have replaced in older versions.
    const otherError = !status.lastErrorIssueId || status.lastError !== status.lastErrorIssueMessage;
    return (otherError ? status.lastError : "") || (!manifest.lastErrorIssueId ? manifest.lastError : "") || "";
  }

  function hasCurrent() {
    const owner = scope();
    return current(readManifest()).some(issue => issue.scope === owner);
  }

  // Send only scoped module names and failure categories to Storage health.
  // Error messages may contain private content or details from another scope.
  function summaries(manifest = readManifest()) {
    const owner = scope();
    if (!owner) return [];
    return current(manifest).filter(row => row.scope === owner).map(row => ({
      key: row.key,
      quota: row.kind === "quota" || row.message === `Failed to execute 'setItem' on 'Storage': Setting the value of '${row.key}' exceeded the quota.`,
      ...(row.kind === "storage" ? { storageUnavailable: true } : {}),
      confirmedWriteAttempt: row.key === "football-medical-team-v1" ? row.medicalWrite === true : row.cacheSeparated === true,
    }));
  }

  // Older clients used the same message for a failed Medical read cache and
  // a failed edit. Never discard that report or treat it as a save receipt.
  function legacyMedicalQuota(manifest, verifiedRead = false) {
    const key = "football-medical-team-v1";
    const owner = scope();
    const entry = manifest.entries?.[key];
    if (!owner || entry?.pendingCentralSync || entry?.localWritePrepared || entry?.deletedAt ||
        (entry?.principalScope && entry.principalScope !== owner) || status.lastError) return null;
    const rows = current(manifest).filter(row => row.scope === owner);
    const row = rows[0];
    // The first cache-aware client could also report a failed refresh while
    // retiring a marker with no corresponding local generation. Keep the report.
    const emptyMarker = entry?.principalScope === owner && entry.pendingCentralSync === false &&
      entry.writes === 0 && entry.hash === "" && entry.size === 0 && entry.updatedAt === "" &&
      Number.isSafeInteger(entry.pendingBaseRevision) && entry.pendingBaseRevision > 0 &&
      Number.isSafeInteger(entry.serverRevision) && entry.serverRevision > entry.pendingBaseRevision;
    if (rows.length !== 1 || !row.id || row.key !== key || row.medicalWrite ||
        (row.cacheSeparated && !emptyMarker && !verifiedRead) || (row.source && row.source !== "write") ||
        (manifest.lastError && (manifest.lastErrorIssueId !== row.id || manifest.lastError !== row.message))) return null;
    return row.message === `Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.` ? row : null;
  }

  // Earlier builds reported Chrome's failed Sessions cache refresh as an edit.
  // A real edit reported by this build must never qualify for this migration.
  let checkingCache = false;
  async function reconcileSessionCache(manifest, bridge, onChange) {
    const key = "football-session-planner-v3";
    const owner = scope();
    if (checkingCache || !owner || !bridge?.isSessionCacheConfirmed) return;
    const message = `Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.`;
    const previous = stored(manifest).find(row => row.scope === owner && row.key === key && !row.source && row.message === message);
    if (!previous) return;
    checkingCache = true;
    try {
      if (!await bridge.isSessionCacheConfirmed() || owner !== scope()) return;
      const latest = readManifest();
      if (latest.entries?.[key]?.pendingCentralSync || latest.entries?.[key]?.localWritePrepared ||
          !stored(latest).some(row => row.id === previous.id && row.scope === owner && row.message === message && row.key === key && !row.source)) return;
      resolve({ key, scope: owner, ids: [previous.id] });
      if (!stored(readManifest()).some(row => row.id === previous.id)) onChange();
    } catch {
      // An unavailable journal or unverified cache cannot clear a warning.
    } finally { checkingCache = false; }
  }

  return { report, capture, resolve, error, hasCurrent, reconcileSessionCache, legacyMedicalQuota, summaries };
}
