const text = value => String(value ?? "").trim();
const nameKey = player => text(player?.name || player?.playerName || player?.displayName || player?.display_name || player?.playerLabel || player?.player_label || player?.player_name)
  .normalize("NFC").toLowerCase().replace(/\s+/g, " ");
const numberKey = player => text(player?.number ?? player?.shirtNumber ?? player?.shirt_number ?? player?.squadNumber);

function ids(player) {
  if (!player || typeof player !== "object") return [text(player)].filter(Boolean);
  return [player.playerId, player.player_id, player.profileId, player.squadPlayerId,
    player.id, player.medicalPlayerId, player.sourceId].map(text).filter(Boolean);
}

// A read projection for the current team. Never write a filtered snapshot back to its source.
// A legacy Medical or GPS record may only have a name, or use a different local identifier.
export function createArchivedPlayerVisibility(profileState) {
  const archived = profileState?.archivedPlayers;
  if (!Array.isArray(archived) || !archived.length) return () => false;
  const active = Array.isArray(profileState?.players) ? profileState.players : [];
  const archivedIds = new Set(archived.flatMap(ids));
  const activeIds = new Set(active.flatMap(ids));
  const names = new Map();
  for (const player of archived) {
    const key = nameKey(player);
    if (key) names.set(key, [...(names.get(key) || []), numberKey(player)]);
  }
  for (const player of active) {
    if (!archivedIds.has(text(player?.id))) names.delete(nameKey(player));
  }
  return player => {
    for (const id of ids(player)) {
      if (archivedIds.has(id)) return true;
      if (activeIds.has(id)) return false;
    }
    const matches = names.get(nameKey(player));
    const number = numberKey(player);
    return Boolean(matches && (!number || matches.some(value => !value || value === number)));
  };
}
