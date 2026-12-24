export function createSquadArchiveAction({
  getBridge, getSaveEntry, flushWrites, writeRoster, changeArchive, canManageArchive, isLocalDevelopment,
}) {
  return async (playerId, archived) => {
    if (!canManageArchive()) return false;
    if (isLocalDevelopment()) return changeArchive(playerId, archived);

    const bridge = getBridge();
    const scope = bridge?.getReadScope?.();
    if (!scope || !bridge.isHydrated?.()) return false;
    const canConfirmRoster = () => scope === bridge.getReadScope() && !getSaveEntry()?.pendingCentralSync;
    try {
      if (getSaveEntry()?.pendingCentralSync) await flushWrites();
      if (!canConfirmRoster()) return false;
      // Materialize a seeded roster before sending a move against its IDs.
      const hasCentralRoster = () => Number(getSaveEntry()?.serverRevision) > 0 ||
        Number(bridge.getStatus?.()?.metadata?.["football-player-profiles-v1"]?.revision) > 0;
      if (!hasCentralRoster()) {
        if (!writeRoster()) return false;
        await flushWrites();
        if (!canConfirmRoster() || !hasCentralRoster()) return false;
      }
      if (!canManageArchive() || !changeArchive(playerId, archived)) return false;
      void flushWrites().catch(() => {});
      return true;
    } catch {
      return false;
    }
  };
}
