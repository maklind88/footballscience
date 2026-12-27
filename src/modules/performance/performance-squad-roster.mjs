export function selectActivePerformanceProfiles(state) {
  if (!Array.isArray(state?.players)) return [];
  const removed = new Set([state.removedPlayerIds, state.deletedPlayerIds, state.removedIds].filter(Array.isArray).flat());
  const counts = new Map();
  for (const { id } of state.players.filter(Boolean)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return state.players.filter((player) => {
    const id = player?.id;
    return typeof id === "string" && id.trim() && id.length <= 193 && counts.get(id) === 1
      && !removed.has(id) && !player.archivedAt && !player.deletedAt;
  });
}

export function selectPerformanceSquadPlayers(state) {
  return selectActivePerformanceProfiles(state).filter((player) => {
    const type = String(player.rosterType || player.roster_type || player.playerType || player.player_type || player.squadType || "")
      .trim().toLowerCase().replace(/[\s_]+/g, "-");
    // Squad normalizes the explicit roster type before deriving countsInSquad.
    // Older profiles without a type use the saved membership flag.
    if (type) return type === "squad" || type === "squad-player";
    const membership = String(player.countsInSquad ?? player.counts_in_squad ?? "").trim().toLowerCase();
    return !["false", "0", "off"].includes(membership);
  });
}

// Staff reporting only. This is never an account check or an authorization decision.
export function isReportingPlayer(player) {
  if (player.isTestPlayer === true || player.is_test_player === true || player.isTestAccount === true) return false;
  return String(player.name ?? "").toLowerCase().trim().replace(/\s+/g, " ") !== "test spelare";
}

const groupNames = ["Goalkeeper", "Defender", "Midfielder", "Forward"];

export function positionLabel(player) {
  const value = String(player.position || player.roleGroup || "").trim();
  return groupNames.find(name => name.toLowerCase() === value.toLowerCase()) || value;
}

export function positionGroup(player) {
  const group = String(player.roleGroup || "").trim().toLowerCase();
  return groupNames.find(name => name.toLowerCase() === group) || positionLabel(player);
}
