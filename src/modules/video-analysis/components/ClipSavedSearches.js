import { escapeHtml } from "./renderHelpers.js";

export function renderClipSavedSearches(searches = [], { analysis = false, canSave = true, outcome = "" } = {}) {
  const matching = searches.filter(search => {
    const query = search.search_json || search.searchJson || search.search;
    return Boolean(query?.intelligence?.queryText) === analysis;
  });
  return `<div class="video-analysis-clip-library-saved">
    ${outcome ? `<span class="video-analysis-clip-library-active-outcome">Outcome filter: ${escapeHtml(outcome)}</span>` : ""}
    <button type="button" data-video-analysis-save-search ${canSave ? "" : "disabled"}>Save search</button>
    ${matching.slice(0, 6).map(search => `<button type="button" data-video-analysis-apply-search="${escapeHtml(search.id || search.title)}">${escapeHtml(search.title || "Saved search")}</button>`).join("")}
  </div>`;
}
