const availabilityCellSelector = ".squad-table-availability .squad-availability-cell";

// A display-only handover between renders, never a cache of Medical source data.
export function createSquadAvailabilityDisplay({ getWorkspace, getCurrentUser, getTeam, getAvailabilityRange = () => null, getScope = () => {
  const user = getCurrentUser?.();
  return user ? JSON.stringify([user, getTeam?.(user)?.id, new Date().toDateString()]) : "";
} }) {
  let scope = "";
  let cellsByPlayer = new Map();

  function getDisplayScope() {
    const teamScope = getScope();
    return teamScope ? JSON.stringify([teamScope, getAvailabilityRange()]) : "";
  }

  function capture() {
    const nextScope = getDisplayScope();
    const cells = new Map();
    if (nextScope && nextScope === scope) {
      getWorkspace()?.querySelectorAll?.("[data-player-profile-select]").forEach((row) => {
        const cell = row.querySelector(availabilityCellSelector);
        if (!cell || (cell.getAttribute("aria-busy") === "true" && !cell.hasAttribute("data-availability-refreshing"))) return;
        cells.set(row.dataset.playerProfileSelect, cell.cloneNode(true));
      });
    }
    scope = nextScope;
    cellsByPlayer = cells;
  }

  function restore() {
    if (!scope || scope !== getDisplayScope()) {
      cellsByPlayer.clear();
      return;
    }
    getWorkspace()?.querySelectorAll?.("[data-player-profile-select]").forEach((row) => {
      const previous = cellsByPlayer.get(row.dataset.playerProfileSelect);
      const pending = row.querySelector(`${availabilityCellSelector}[aria-busy="true"]`);
      if (!pending || !previous) return;
      const cell = previous.cloneNode(true);
      cell.setAttribute("aria-busy", "true");
      cell.setAttribute("data-availability-refreshing", "");
      cell.title = "Updating availability; showing previous calculation.";
      pending.replaceWith(cell);
    });
    cellsByPlayer.clear();
  }

  return { capture, restore };
}
