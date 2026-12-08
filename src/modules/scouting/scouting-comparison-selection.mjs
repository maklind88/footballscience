export function renderScoutingComparisonSelection(recordId, name, { canEdit, selectedIds, compact = false, escapeHtml } = {}) {
  if (!canEdit || !recordId) return "";
  const selected = selectedIds.includes(recordId);
  const label = `${selected ? "Remove" : "Add"} ${name} ${selected ? "from" : "to"} Compare`;
  return `<button type="button" class="scouting-compare-pick${compact ? " is-icon" : ""}${selected ? " is-selected" : ""}"
    data-scouting-compare-pick="${escapeHtml(recordId)}" data-scouting-compare-name="${escapeHtml(name)}"
    aria-pressed="${selected}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
    ${compact ? '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="7" height="14" rx="1.5"/><rect x="14" y="5" width="7" height="14" rx="1.5"/></svg>' : '<span data-scouting-compare-pick-text>Compare</span>'}
  </button>`;
}

export function syncScoutingComparisonSelection(root, selectedIds) {
  const selected = new Set(selectedIds);
  root?.querySelectorAll("[data-scouting-compare-pick]").forEach((button) => {
    const on = selected.has(button.dataset.scoutingComparePick);
    const label = `${on ? "Remove" : "Add"} ${button.dataset.scoutingCompareName} ${on ? "from" : "to"} Compare`;
    button.classList.toggle("is-selected", on);
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", label);
    button.title = label;
  });
  const count = root?.querySelector("[data-scouting-compare-count]");
  if (count) {
    count.textContent = String(selected.size);
    count.hidden = !selected.size;
  }
}
