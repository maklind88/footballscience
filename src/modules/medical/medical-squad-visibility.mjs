// Only project display reads. The clinical store, protected recovery copies and
// individual lookups used by Team → Archived players keep their full history.
export function projectMedicalForDisplay(state, isArchived) {
  if (!state || typeof state !== "object") return state;
  const hidden = new Set();
  const players = Array.isArray(state.players) ? state.players.filter(player => {
    if (!player || !isArchived(player)) return true;
    hidden.add(player.id);
    return false;
  }) : state.players;
  const visible = id => !hidden.has(id) && !isArchived(id);
  const visibleRows = rows => Array.isArray(rows) ? rows.filter(row => visible(row?.playerId)) : rows;
  const records = visibleRows(state.records);
  const injuryPlans = visibleRows(state.injuryPlans);
  const selectedPlayerId = visible(state.selectedPlayerId) ? state.selectedPlayerId : "";
  if (!hidden.size && records?.length === state.records?.length && injuryPlans?.length === state.injuryPlans?.length
    && selectedPlayerId === state.selectedPlayerId) return state;
  return {
    ...state, players, records, injuryPlans, selectedPlayerId,
    // A recovery preview's free-text summary can name the last player edited.
    dataSafety: state.dataSafety && { ...state.dataSafety, lastClinicalChangeSummary: "" },
  };
}

export function projectMedicalInbox(data, isArchived) {
  if (!Array.isArray(data?.queue)) return data;
  const queue = data.queue.filter(row => !isArchived({ playerId: row?.playerId, name: row?.playerName }));
  return { ...data, queue };
}
