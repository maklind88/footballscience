export function showAdminSection(workspace, section) {
  const panels = Array.from(workspace.querySelectorAll("[data-admin-panel]"));
  if (!panels.some((panel) => panel.dataset.adminPanel === section)) return;

  for (const button of workspace.querySelectorAll("[data-admin-section]")) {
    if (button.dataset.adminSection === section) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  for (const panel of panels) {
    panel.hidden = panel.dataset.adminPanel !== section;
  }
}

const normalizeSearchText = (value) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function filterAdminUsers(workspace, query) {
  const directory = workspace.querySelector?.("[data-admin-user-directory]");
  if (!directory) return;

  const terms = normalizeSearchText(query).trim().split(/\s+/).filter(Boolean);
  const activeOnly = directory.dataset?.presenceFilter === "active";
  let visibleUsers = 0;
  for (const group of directory.querySelectorAll("[data-admin-user-group]")) {
    let visibleInGroup = 0;
    for (const row of group.querySelectorAll("[data-admin-user-search]")) {
      const searchableText = normalizeSearchText(row.dataset.adminUserSearch) +
        (row.dataset.presenceActive === "true" ? " active now" : "");
      row.hidden = (activeOnly && row.dataset.presenceActive !== "true") || !terms.every((term) => searchableText.includes(term));
      if (!row.hidden) visibleInGroup += 1;
    }
    group.hidden = Boolean(terms.length || activeOnly) && visibleInGroup === 0;
    visibleUsers += visibleInGroup;
  }
  directory.querySelector("[data-admin-user-count]").textContent = String(visibleUsers);
  const empty = directory.querySelector("[data-admin-user-empty]");
  empty.hidden = (!terms.length && !activeOnly) || visibleUsers > 0;
  empty.textContent = activeOnly && !terms.length ? "No staff currently active." : "No users match your search.";
}
