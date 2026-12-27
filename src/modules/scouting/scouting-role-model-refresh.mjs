// The database can arrive after typing has started. Refresh the catalogue
// and matches in place. Keep the actual form nodes, including draft KPIs,
// selection, composition, undo history and the open/closed picker.
export function refreshRoleModelOptions(overlay, markup) {
  const doc = overlay.ownerDocument;
  const template = doc.createElement("template");
  template.innerHTML = markup;
  const fresh = template.content;
  const list = overlay.querySelector(".scouting-role-metric-list");
  const options = fresh.querySelector("datalist");
  if (list && options) {
    const ids = new Set([...list.children].map(row => row.dataset.metricId));
    for (const row of fresh.querySelectorAll("[data-role-model-metric-row]")) {
      if (ids.has(row.dataset.metricId)) continue;
      ids.add(row.dataset.metricId);
      list.append(row);
    }
    overlay.querySelector("datalist").replaceWith(options);
    const count = "[data-scouting-role-model-metric-selected-count]";
    overlay.querySelector(count).parentElement.replaceWith(fresh.querySelector(count).parentElement);
  }
  const side = overlay.querySelector(".scouting-role-model-side");
  if (side && !side.contains(doc.activeElement)) {
    side.replaceWith(fresh.querySelector(".scouting-role-model-side"));
  }
}
