// The manifest is shared by tabs and accounts. Filtering the indicator must
// never acknowledge, clear or replay any of the work it describes.
export function projectSaveStatusScope(manifest, central, scope) {
  let ownedPending = false;
  let unknownPending = false;
  let pendingAt = "";
  for (const entry of Object.values(manifest.entries || {})) {
    if (!entry?.pendingCentralSync) continue;
    if (!entry.principalScope || !scope) {
      unknownPending = true;
    } else if (entry.principalScope === scope) {
      ownedPending = true;
      if (entry.updatedAt > pendingAt) pendingAt = entry.updatedAt;
    }
  }

  // Only a successful operation with a known owner can confirm a read or save.
  const savedAt = scope && central.lastSavedScope === scope ? central.lastSavedAt || "" : "";
  const fetchedAt = scope && central.lastFetchedScope === scope ? central.lastFetchedAt || "" : "";
  return {
    savedAt, fetchedAt, ownedPending,
    pending: ownedPending || unknownPending,
    pendingAt: unknownPending ? "" : pendingAt,
  };
}
