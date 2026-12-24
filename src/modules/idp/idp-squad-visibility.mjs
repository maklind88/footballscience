import { createArchivedPlayerVisibility } from "../squad/archived-player-visibility.mjs";
import { idpInitialUiState } from "./idp-state.mjs";

// IDP rows can outlive Squad membership and may arrive after the roster has changed.
export function createIdpSquadVisibility(store, getSquadState) {
  let previous;
  const visible = entries => {
    const isArchived = createArchivedPlayerVisibility(getSquadState());
    return entries.filter(entry => !isArchived(entry.profile));
  };

  function clearArchivedSelection() {
    const { ui, playerDetail, dashboardPlayers } = store.getState();
    const isArchived = createArchivedPlayerVisibility(getSquadState());
    if (!isArchived(ui.selectedPlayerId) && !isArchived(playerDetail?.profile)) return false;
    store.setState({
      playerDetail: null,
      dashboardPlayers: visible(dashboardPlayers),
      ui: { ...idpInitialUiState, ownerFilter: ui.ownerFilter, statusFilter: ui.statusFilter, searchQuery: ui.searchQuery },
    });
    return true;
  }

  function syncRoster() {
    const current = JSON.stringify((getSquadState().archivedPlayers || []).map(p => p.id).sort());
    const changed = previous !== undefined && previous !== current;
    previous = current;
    if (changed && !clearArchivedSelection()) {
      store.setState({ dashboardPlayers: visible(store.getState().dashboardPlayers) });
    }
    return changed;
  }

  return { visible, clearArchivedSelection, syncRoster, isArchived: id => createArchivedPlayerVisibility(getSquadState())(id) };
}
