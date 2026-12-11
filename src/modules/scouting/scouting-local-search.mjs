// Only filter rows already displayed in the panel. No database requests or saved state.
const fold = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function handleScoutingLocalSearch(input) {
  const picker = input.closest(".scouting-squad-picker input");
  const reports = input.closest("[data-scouting-report-search]");
  if (!picker && !reports) return false;
  const root = input.closest(picker ? "dialog" : ".scouting-reports-list");
  const tokens = fold(input.value).split(/\s+/);
  let visible = 0;
  for (const row of root.querySelectorAll(picker ? "[data-scouting-place-player]" : ".scouting-target-card")) {
    const text = fold(row.textContent);
    row.hidden = !tokens.every((token) => text.includes(token));
    if (!row.hidden) visible++;
  }
  root.querySelector(picker ? '[role="status"]' : "[data-scouting-report-empty]").hidden = Boolean(visible);
  return true;
}
