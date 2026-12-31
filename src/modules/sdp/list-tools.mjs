import { icon, personSearch } from "./day-identity.mjs";

export const panelToggle = (f, ref) =>
  `data-action="listPanel" data-ref="${ref}" aria-controls="sd-${ref}" aria-expanded="${f.panel === ref}"`;

export function listSearch(f, active, placeholder) {
  return `<div class="sd-find">
    ${personSearch(f, placeholder)}
    <button type="button" ${panelToggle(f, "filters")}>${icon("filters")}<span>Filters</span>${active ? `<b>${active}</b>` : ""}</button>
  </div>`;
}

export function listResults(f, active, count, total, noun) {
  if (!active && !f.search?.trim()) return "";
  return `<div class="sd-directory-result"><span role="status">${count} of ${total} ${noun}</span>
    <button type="button" data-action="listPanel" data-ref="clear">Clear all</button></div>`;
}
