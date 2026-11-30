function searchText(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase().trim();
}

export function mountStaffDirectorySearch(workspace, query, onQueryChange) {
  const input = workspace.querySelector?.("[data-staff-search]");
  if (!input) return;
  const rows = Array.from(workspace.querySelectorAll(".staff-user-row"));
  const details = workspace.querySelector("[data-staff-details]");
  const unselected = workspace.querySelector("[data-staff-unselected]");
  const empty = workspace.querySelector("[data-staff-search-empty]");
  const count = workspace.querySelector("[data-staff-match-count]");

  function filter() {
    const terms = searchText(input.value).split(/\s+/).filter(Boolean);
    let visible = 0;
    let selectedVisible = false;
    for (const row of rows) {
      const text = searchText(row.textContent || "");
      row.hidden = !terms.every((term) => text.includes(term));
      if (row.hidden) continue;
      visible += 1;
      selectedVisible ||= row.classList.contains("is-selected");
    }
    if (empty) empty.hidden = !terms.length || visible > 0;
    if (count) count.textContent = terms.length ? `${visible} of ${rows.length}` : String(rows.length);
    if (details) details.hidden = !selectedVisible;
    if (unselected) unselected.hidden = selectedVisible || rows.length === 0;
  }

  input.value = query;
  input.addEventListener("input", () => {
    onQueryChange(input.value);
    filter();
  });
  filter();
}
