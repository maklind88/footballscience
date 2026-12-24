// Compare the recoverable contents, never only a short hash or the snapshot time.
// New recovery metadata must create a new snapshot even when module values match.
export function sameSnapshotContents(previous, next) {
  if (!previous || previous.schema !== next.schema || previous.app !== next.app) return false;
  const fields = ["storage", "recoveryCopies", "recoverySeparations", "recoveryState", "saveContext"];
  // Only known capture/display fields and our lookup hints may be ignored.
  // Unknown future metadata is conservative recovery content, not decoration.
  const descriptive = new Set(["id", "createdAt", "reason", "source", "summary", "sourceSnapshotId", "recentSnapshotRefs"]);
  const compared = new Set([...fields, ...Object.keys(previous), ...Object.keys(next)].filter(field => !descriptive.has(field)));
  return [...compared].every(field => Object.hasOwn(previous, field) && Object.hasOwn(next, field) &&
    JSON.stringify(previous[field]) === JSON.stringify(next[field]));
}

// A server read can separate the local copy from a read-only view, then
// reconnect it on the next startup. Search only within that passive transition.
// This is a lookup guard, never evidence of a match: reuse still compares all fields.
function samePassiveGeneration(row, snapshot) {
  const passive = reason => reason === "startup" || reason === "pagehide";
  return passive(row?.reason) && passive(snapshot.reason) &&
    typeof snapshot.saveContext?.scope === "string" && snapshot.saveContext.scope &&
    sameSnapshotContents({ ...row, recoverySeparations: snapshot.recoverySeparations,
      recoveryState: snapshot.recoveryState }, snapshot);
}

// A bounded hint on the existing latest row avoids scanning large historical
// payloads. History rows and exported backup envelopes keep their old format.
// Old clients can drop the hint: that only loses deduplication, never recovery.
const referenceLimit = 8;
function recentReferences(previous) {
  const rows = Array.isArray(previous?.recentSnapshotRefs) ? previous.recentSnapshotRefs.slice(0, referenceLimit) : [];
  const scope = previous?.saveContext?.scope;
  const candidates = [{ scope, id: previous?.sourceSnapshotId }, ...rows];
  const seen = new Set();
  return candidates.filter(row => {
    if (typeof row?.scope !== "string" || !row.scope || typeof row.id !== "string" || !row.id || seen.has(row.scope)) return false;
    seen.add(row.scope); return true;
  }).slice(0, referenceLimit).map(({ scope, id }) => ({ scope, id }));
}

// Read/compare/write share a transaction, including verification of the actual
// referenced history row. Hints or hashes alone never prove recoverable content.
// Success means transaction completion, not request success.
export function storeDistinctSnapshot(database, snapshotStore, latestStore, snapshot, { restoreCheckpoint = false } = {}) {
  return new Promise((resolve, reject) => {
    let result, failure, previous, references, previousBacking;
    const transaction = database.transaction([snapshotStore, latestStore], "readwrite");
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(failure || transaction.error || new Error("Snapshot transaction failed."));
    transaction.onabort = () => reject(failure || transaction.error || new Error("Snapshot transaction aborted."));
    const historyStore = transaction.objectStore(snapshotStore);
    const latest = transaction.objectStore(latestStore);
    const read = latest.get("latest");
    const pointTo = row => {
      const scope = row.saveContext?.scope;
      const recentSnapshotRefs = typeof scope === "string" && scope
        ? [{ scope, id: row.id }, ...references.filter(ref => ref.scope !== scope)].slice(0, referenceLimit)
        : references;
      const writeLatest = () => latest.put({ ...row, id: "latest", sourceSnapshotId: row.id, recentSnapshotRefs });
      if (!previous || sameSnapshotContents(previous, row)) {
        writeLatest();
        return;
      }

      // Some legacy writers left the only copy in latest. Never replace it
      // until its exact backing exists or the old payload is retained in history.
      const preserveAndPoint = (backing) => {
        if (!backing || backing.id !== previous.sourceSnapshotId || !sameSnapshotContents(previous, backing)) {
          historyStore.add({ ...previous, id: `snapshot-orphan:${snapshot.id}`, retainedOrphan: true });
        }
        writeLatest();
      };
      if (typeof previous.sourceSnapshotId !== "string" || !previous.sourceSnapshotId || previousBacking !== undefined) {
        preserveAndPoint(previousBacking);
        return;
      }
      const backing = historyStore.get(previous.sourceSnapshotId);
      backing.onsuccess = () => {
        try { preserveAndPoint(backing.result); }
        catch (error) { failure = error; transaction.abort(); }
      };
    };
    const append = () => {
      const existing = historyStore.getKey(snapshot.id);
      existing.onsuccess = () => {
        try {
          if (existing.result !== undefined) throw new Error("Snapshot identity already exists; existing work was retained.");
          historyStore.put(snapshot);
          pointTo(snapshot);
          result = { written: true, createdAt: snapshot.createdAt };
        } catch (error) { failure = error; transaction.abort(); }
      };
    };
    const matches = row => sameSnapshotContents(row, snapshot) &&
      (!restoreCheckpoint || row.reason === "before-restore");
    const reuse = row => {
      if (typeof row?.id !== "string" || !row.id || typeof row.createdAt !== "string" || !row.createdAt ||
          !matches(row)) return false;
      pointTo(row);
      result = { written: false, createdAt: row.createdAt };
      return true;
    };
    const findRetained = (passiveOnly = false) => {
      // The eight hints are an optimization, not a reason to duplicate unchanged
      // recovery data forever. Bound this exceptional lookup by rows and bytes;
      // an exhausted budget appends normally and never deletes or retags history.
      let records = 0, bytes = 0;
      const request = historyStore.openCursor(null, "prev");
      request.onsuccess = () => {
        try {
          const cursor = request.result;
          if (!cursor) { append(); return; }
          if (passiveOnly && cursor.primaryKey === previousBacking.id) {
            // Already read and verified in this transaction.
            if (++records >= 32) append(); else cursor.continue();
            return;
          }
          const row = cursor.value;
          bytes += (JSON.stringify(row)?.length || 0) * 2;
          records++;
          if (bytes > 8 * 1024 * 1024) { append(); return; }
          if (row?.saveContext?.scope === snapshot.saveContext.scope) {
            if (passiveOnly && !samePassiveGeneration(row, snapshot)) { append(); return; }
            if (row?.id === cursor.primaryKey && reuse(row)) return;
          }
          if (records >= 32) { append(); return; }
          cursor.continue();
        } catch (error) { failure = error; transaction.abort(); }
      };
    };
    read.onsuccess = () => {
      try {
        previous = read.result;
        references = recentReferences(previous);
        const consecutive = typeof previous?.sourceSnapshotId === "string" && previous.sourceSnapshotId &&
          typeof previous.createdAt === "string" && previous.createdAt && matches(previous);
        const sourceId = consecutive ? previous.sourceSnapshotId
          : references.find(ref => ref.scope === snapshot.saveContext?.scope)?.id;
        if (!sourceId) {
          if (references.length === referenceLimit && typeof snapshot.saveContext?.scope === "string" && snapshot.saveContext.scope)
            findRetained();
          else append();
          return;
        }
        const history = historyStore.get(sourceId);
        history.onsuccess = () => {
          try {
            const row = history.result;
            if (sourceId === previous?.sourceSnapshotId) previousBacking = row ?? null;
            if (row?.id === sourceId && typeof row.createdAt === "string" && row.createdAt && matches(row)) {
              // Keep the legacy full latest copy current for all existing readers.
              // An unchanged consecutive copy needs no write at all.
              if (!consecutive) pointTo(row);
              result = { written: false, createdAt: row.createdAt };
            } else if (!restoreCheckpoint && row?.id === sourceId && previousBacking === row &&
                JSON.stringify(row.recoverySeparations) !== JSON.stringify(snapshot.recoverySeparations) &&
                samePassiveGeneration(row, snapshot) && sameSnapshotContents(previous, row)) {
              findRetained(true);
            } else append();
          } catch (error) { failure = error; transaction.abort(); }
        };
      } catch (error) { failure = error; transaction.abort(); }
    };
  });
}
