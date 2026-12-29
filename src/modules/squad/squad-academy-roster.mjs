// Academy references the same Squad guest IDs. A batch must reach the Squad
// writer in one piece so a partially imported roster can never be planned.
export function prepareAcademyRoster(state, rows, { validatePlayerProfileFormValues, comparePlayerProfiles, recordPlayerProfileChange }) {
  const next = { ...state, players: [...state.players] };
  const additions = new Set();
  const resolved = rows.map(row => {
    if (row.playerId) {
      const profile = next.players.find(p => p.id === row.playerId);
      if (!profile || profile.archivedAt || profile.countsInSquad !== false ||
        !["academy","guest"].includes(profile.rosterType)) throw new Error("Check this guest in Squad Room.");
      return row;
    }
    const result = validatePlayerProfileFormValues({
      name: row.name, rosterType: "academy", countsInSquad: false, temporaryGroup: "Academy",
      primaryRole: "", position: "", squadStatus: "development",
    }, { existingPlayers: [...next.players, ...(next.archivedPlayers || [])] });
    if (!result.ok || !result.player) throw new Error(result.errors?.[0] || "Could not create the guest profile.");
    const player = result.player;
    if (next.players.some(p => p.id === player.id) || state.removedPlayerIds?.includes(player.id) ||
        state.archivedPlayers?.some(p => p.id === player.id)) throw new Error("The guest identity is already in use.");
    next.players.push(player);
    additions.add(player.id);
    recordPlayerProfileChange("player-added", player, [{ field: "Roster type", from: "-", to: "Academy training" }],
      { state: next, summary: "Added an Academy training guest" });
    return { ...row, playerId: player.id };
  });
  if (additions.size) next.players.sort(comparePlayerProfiles);
  return { next, resolved };
}
