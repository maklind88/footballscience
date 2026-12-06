import { clipLibraryBrowseFilters, clipLibraryFilterSignature, clipLibrarySavedFilterEntries } from "../services/clipLibraryService.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { optionList } from "./renderHelpers.js";

export function renderClipLibrarySavedFilters(state) {
  const filters = clipLibraryBrowseFilters(state);
  const options = clipLibrarySavedFilterEntries(state);
  const signature = clipLibraryFilterSignature(filters, state);
  const active = state.clipLibrary?.savedFilterId;
  const picked = options.find(item => item.id === active && clipLibraryFilterSignature(item.filters, state) === signature);
  return `<div class="video-analysis-clip-library-saved video-analysis-clip-library-presets">
    <select aria-label="Saved filters" data-clip-library-saved-filter ${options.length ? "" : "disabled"}>
      <option value="">Saved filters</option>${optionList(options, picked?.id, item => item.id, item => item.title)}
    </select>
    <button type="button" data-clip-library-save-filter>${playerHeaderIcon("save")}Save filter</button>
  </div>`;
}
