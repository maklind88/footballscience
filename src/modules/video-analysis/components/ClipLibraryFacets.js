import { miniGamePrinciples } from "../constants/miniGamePrinciples.js";
import { videoAnalysisOutcomes } from "../constants/outcomes.js";
import { videoAnalysisSubPhases } from "../constants/subPhases.js";
import { clipLibraryFacetValues } from "../services/clipLibraryService.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { escapeHtml } from "./renderHelpers.js";
import { ownerLabel, tagOwner } from "../timeline/timeline.staff.js";

const facet = (key, label, plural, options) => ({ key, label, plural, options });

function renderFacet({ key, label, plural, options }, value, expanded) {
  const selected = clipLibraryFacetValues(value);
  if (!expanded && !selected.length) return "";
  const labels = new Map(options.filter(([id]) => id));
  for (const id of selected) if (!labels.has(id)) labels.set(id, id);
  const activeLabels = selected.map(id => labels.get(id));
  const summary = selected.length > 1 ? `${selected.length} ${plural}` : activeLabels[0] || `All ${plural}`;
  if (!expanded) return `<button type="button" data-clip-facet="${key}" data-clip-facet-clear
    aria-label="Clear ${label} filter: ${escapeHtml(summary)}" title="${escapeHtml(activeLabels.join(", "))}">
    <span>${escapeHtml(summary)}</span>${playerHeaderIcon("x")}</button>`;
  return `<details class="video-analysis-clip-facet" data-clip-facet="${key}" name="video-analysis-clip-facet">
    <summary aria-label="Filter by ${label}" title="${escapeHtml(activeLabels.join(", ") || summary)}"${selected.length ? ' class="is-filtered"' : ""}>
      <span>${escapeHtml(summary)}</span>${playerHeaderIcon("chevronDown")}
    </summary>
    <div class="video-analysis-clip-facet__panel" role="group" aria-label="${label} options">
      <div class="video-analysis-clip-facet__header"><strong>${label}</strong>
        ${selected.length ? `<button type="button" data-clip-facet-clear aria-label="Clear ${label} filter">Clear</button>` : ""}
      </div>
      <div class="video-analysis-clip-facet__options" data-clip-facet-options>
        ${[...labels].map(([id, name]) => `<label><input type="checkbox" data-clip-facet-value value="${escapeHtml(id)}"${selected.includes(id) ? " checked" : ""}><span>${escapeHtml(name)}</span></label>`).join("") || `<span class="video-analysis-clip-library-muted">No ${plural} available</span>`}
      </div>
    </div>
  </details>`;
}

export function renderClipLibraryFacets(state, filters, expanded) {
  const staff = new Map(state.staff?.names || []);
  if (state.staff?.viewerId) staff.set(state.staff.viewerId, "My tags");
  for (const clip of [...(state.clips || []), ...(state.clipLibrary?.browse?.clips || [])]) {
    const id = tagOwner(clip);
    if (id && !staff.has(id)) staff.set(id, ownerLabel(state, clip));
  }
  const facets = [
    facet("subPhase", "sub-phase", "sub-phases", videoAnalysisSubPhases.map(value => [value, value])),
    facet("playerId", "player", "players", (state.players || []).map(player => [player.id, player.name])),
    facet("miniGamePrincipleId", "MG principle", "MG principles", miniGamePrinciples.map(item => [item.id, item.label])),
    facet("outcome", "outcome", "outcomes", videoAnalysisOutcomes.map(value => [value, value])),
    facet("ownerId", "staff", "staff", [...staff]),
  ];
  return {
    count: facets.filter(item => clipLibraryFacetValues(filters[item.key]).length).length,
    content: facets.map(item => renderFacet(item, filters[item.key], expanded)).join(""),
  };
}
