import { escapeHtml } from "./renderHelpers.js";

export function renderClipSavedSearches(searches = [], { analysis = false, canSave = true } = {}) {
  const matching = searches.filter(search => {
    const query = search.search_json || search.searchJson || search.search;
    // Old two-search comparisons are not single filters.
    if (query?.intelligence?.cohortA && query.intelligence.cohortB) return false;
    return Boolean(query?.intelligence?.queryText) === analysis;
  });
  if (!canSave && !matching.length) return "";
  return `<div class="video-analysis-clip-library-saved">
    ${canSave ? '<button type="button" data-video-analysis-save-search>Save search</button>' : ""}
    ${matching.slice(0, 6).map(search => `<button type="button" data-video-analysis-apply-search="${escapeHtml(search.id || search.title)}">${escapeHtml(search.title || "Saved search")}</button>`).join("")}
  </div>`;
}
