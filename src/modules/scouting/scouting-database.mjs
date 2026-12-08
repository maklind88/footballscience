import {
  handleScoutingCountryPickerClick,
  handleScoutingCountryPickerInput,
  handleScoutingCountryPickerSubmit,
} from "./scouting-country-picker.mjs";

export function renderScoutingDatabaseWorkspace(deps = {}) {
  const databaseError = deps.databaseError || "";
  if (databaseError) {
    const filters = deps.normalizeDatabaseFilters(deps.ensureState().databaseFilters);
    const isFootballScienceDb = filters.source === "fsdb";
    const isAuthError = /sign(?:ed)? in|authenticated|session/i.test(databaseError);
    return `
      <section class="scouting-load-panel">
        <h2>${deps.escapeHtml(isFootballScienceDb ? (isAuthError ? "Football Science DB needs an active session" : "Football Science DB failed to load") : "Scouting database failed to load")}</h2>
        <p>${deps.escapeHtml(databaseError)}</p>
        ${
          isFootballScienceDb && isAuthError
            ? `<button type="button" class="scouting-primary-button" data-scouting-sign-in>Sign in again</button>`
            : `<button type="button" class="scouting-primary-button" data-scouting-retry-database>${deps.escapeHtml(isFootballScienceDb ? "Retry Football Science DB" : "Retry database")}</button>`
        }
      </section>
    `;
  }
  const database = deps.getDatabase();
  if (!database) {
    const state = deps.ensureState();
    const filters = deps.normalizeDatabaseFilters(state.databaseFilters);
    const isFootballScienceDb = filters.source === "fsdb";
    const isLoading = Boolean(deps.isDatabaseLoading);
    const fsdbSegmentLabel = deps.getFootballScienceDbGenderSegmentLabel(filters.fsdbGenderSegment);
    return `
      <section class="scouting-load-panel${isLoading ? " is-loading" : ""}" role="status" aria-live="polite">
        ${
          isLoading
            ? `
              <div class="scouting-database-progress" aria-hidden="true">
                <span></span>
              </div>
            `
            : ""
        }
        <h2>${isLoading ? (isFootballScienceDb ? `Loading ${fsdbSegmentLabel} source enrichment` : "Preparing player database") : isFootballScienceDb ? "Source enrichment is handled inside Scouting" : "Player database"}</h2>
        ${
          isLoading
            ? ""
            : isFootballScienceDb
              ? ""
              : `
                <div class="scouting-load-actions">
                  <button type="button" class="scouting-primary-button" data-scouting-load-database>Open player database</button>
                </div>
              `
        }
        ${isFootballScienceDb ? deps.renderFootballScienceDbQualityPanel() : ""}
      </section>
    `;
  }
  const results = deps.getDatabaseResultsMarkup();
  const state = deps.ensureState();
  const filters = deps.normalizeDatabaseFilters(state.databaseFilters);
  const isFootballScienceDb = deps.normalizeText(database.source, 40) === "fsdb";
  const advanced = deps.isAdvancedDatabaseMode();
  const advancedPanelsMarkup = advanced
    ? deps.renderAdvancedDatabasePanelsMarkup(results.visibleRecords, state, results.records.length, { lightweight: true })
    : "";
  if (isFootballScienceDb) {
    deps.queueFootballScienceDbQualityLoad();
  }
  return `
    <section class="scouting-database-panel">
      <div class="scouting-database-workbench">
        <div class="scouting-database-main">
          <section class="scouting-database-toolbar" aria-label="Player database controls">
            <div class="scouting-database-results-header">
              <div class="scouting-database-results-title">
                <h2>Player database</h2>
              </div>
              ${deps.renderSavedViewsButton()}
            </div>
            <div class="scouting-database-search-row">
              <div class="scouting-database-search-dock" data-scouting-database-search-dock></div>
              ${deps.renderAdvancedFiltersButton(filters)}
            </div>
            ${deps.renderDatabaseControls()}
            ${deps.renderDatabaseFilterBar?.(filters) || ""}
            <div class="scouting-database-result-bar">
              <div class="scouting-result-summary" data-scouting-result-summary role="status" aria-live="polite">${deps.escapeHtml(results.summary)}</div>
              <div class="scouting-database-results-actions" data-scouting-paging-slot>${deps.renderDatabasePagingControls(results.paging)}</div>
            </div>
          </section>
          ${advancedPanelsMarkup}
          <div class="scouting-record-table${advanced ? "" : " is-discovery-table"}">
            ${renderScoutingRecordListHeader()}
            <div class="scouting-record-grid" data-scouting-record-grid>
              ${results.html}
            </div>
          </div>
        </div>
        ${isFootballScienceDb ? `<aside class="scouting-database-side">${deps.renderFootballScienceDbQualityPanel()}</aside>` : ""}
      </div>
    </section>
  `;
}

export function handleScoutingDatabaseClick(event, deps = {}) {
  if (handleScoutingCountryPickerClick(event, deps)) return true;
  const target = event.target;
  const clearSearchTrigger = target.closest("[data-scouting-clear-search]");
  if (clearSearchTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.clearDatabaseFilterFields?.(["query"]);
    return true;
  }
  const clearFilterTrigger = target.closest("[data-scouting-clear-filter]");
  if (clearFilterTrigger) {
    event.preventDefault();
    event.stopPropagation();
    const fields = String(clearFilterTrigger.dataset.scoutingClearFilterFields || clearFilterTrigger.dataset.scoutingClearFilter || "")
      .split(",")
      .map((field) => field.trim())
      .filter(Boolean);
    deps.clearDatabaseFilterFields?.(fields);
    return true;
  }
  const clearAllFiltersTrigger = target.closest("[data-scouting-clear-all-filters]");
  if (clearAllFiltersTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.clearAllDatabaseFilters?.();
    return true;
  }
  const retryTrigger = target.closest("[data-scouting-retry-database]");
  if (retryTrigger) {
    deps.setDatabaseError("");
    deps.queueDatabaseLoad(deps.renderActiveTabSurfaceOrWorkspace);
    deps.renderActiveTabSurfaceOrWorkspace({ preserveFocus: true });
    return true;
  }
  const signInTrigger = target.closest("[data-scouting-sign-in]");
  if (signInTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.requestSignIn();
    return true;
  }
  const loadTrigger = target.closest("[data-scouting-load-database]");
  if (loadTrigger) {
    deps.queueDatabaseLoad(deps.renderActiveTabSurfaceOrWorkspace);
    deps.renderActiveTabSurfaceOrWorkspace({ preserveFocus: true });
    return true;
  }
  const refreshQualityTrigger = target.closest("[data-refresh-fsdb-quality]");
  if (refreshQualityTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.queueFootballScienceDbQualityLoad({ force: true });
    deps.renderWorkspace({ preserveFocus: true });
    return true;
  }
  const openFsdbProfileTrigger = target.closest("[data-open-fsdb-profile]");
  if (openFsdbProfileTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.openFootballScienceDbProfileFromQueue({
      id: openFsdbProfileTrigger.dataset.fsdbProfileId || openFsdbProfileTrigger.dataset.openFsdbProfile,
      fsdbId: openFsdbProfileTrigger.dataset.fsdbProfileFsdbId,
    });
    return true;
  }
  const loadFsdbProfileTrigger = target.closest("[data-load-fsdb-profile]");
  if (loadFsdbProfileTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.hydrateFootballScienceDbProfileDetails(loadFsdbProfileTrigger.dataset.loadFsdbProfile, { force: true });
    return true;
  }
  const pageTrigger = target.closest("[data-scouting-page-offset]");
  if (pageTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.setDatabasePageOffset(pageTrigger.dataset.scoutingPageOffset);
    return true;
  }
  const cursorPageTrigger = target.closest("[data-scouting-page-cursor]");
  if (cursorPageTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.setDatabasePageCursor(cursorPageTrigger.dataset.scoutingPageCursor, cursorPageTrigger.dataset.scoutingNextCursor || "");
    return true;
  }
  const refreshImportHistoryTrigger = target.closest("[data-refresh-scouting-import-history]");
  if (refreshImportHistoryTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.loadImportHistory({ force: true });
    return true;
  }
  const rollbackImportTrigger = target.closest("[data-rollback-scouting-import]");
  if (rollbackImportTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.rollbackImport(rollbackImportTrigger.dataset.rollbackScoutingImport);
    return true;
  }
  const advancedFiltersTrigger = target.closest("[data-toggle-scouting-advanced-filters]");
  if (advancedFiltersTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.setAdvancedFiltersOpen(!deps.getAdvancedFiltersOpen());
    return true;
  }
  const advancedModeTrigger = target.closest("[data-toggle-scouting-database-mode]");
  if (advancedModeTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.setAdvancedDatabaseMode(!deps.isAdvancedDatabaseMode());
    return true;
  }
  const metricFilterSummary = target.closest("[data-scouting-metric-filter-summary]");
  if (metricFilterSummary) {
    event.preventDefault();
    event.stopPropagation();
    const details = metricFilterSummary.closest("[data-scouting-metric-filter-details]");
    const open = !details?.open;
    deps.setDatabaseMetricFilterOpen(open);
    if (open && !details?.querySelector("[data-scouting-metric-filter-search]")) {
      deps.refreshDatabaseSurface({ controls: true });
      return true;
    }
    if (details) {
      details.open = open;
    }
    return true;
  }
  const resetRangeFilterTrigger = target.closest("[data-reset-scouting-range-filter]");
  if (resetRangeFilterTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.resetRangeFilter(resetRangeFilterTrigger.dataset.resetScoutingRangeFilter);
    return true;
  }
  const openImportTrigger = target.closest("[data-scouting-import-open]");
  if (openImportTrigger) {
    if (!deps.canAdministerData?.()) {
      return true;
    }
    deps.getWorkspaceRoot()?.querySelector("[data-scouting-import-file]")?.click();
    return true;
  }
  const openSettingsPanelTrigger = target.closest("[data-open-scouting-settings-panel]");
  if (openSettingsPanelTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.openSettingsPanel(openSettingsPanelTrigger.dataset.openScoutingSettingsPanel);
    return true;
  }
  const closeSettingsPanelTrigger = target.closest("[data-close-scouting-settings-panel]");
  if (closeSettingsPanelTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.closeSettingsPanel();
    return true;
  }
  const settingsOverlay = target.closest("[data-scouting-settings-overlay]");
  if (settingsOverlay && target === settingsOverlay) {
    deps.closeSettingsPanel();
    return true;
  }
  const datasourceToggle = target.closest("[data-scouting-datasource-toggle]");
  if (datasourceToggle) {
    window.setTimeout(() => deps.loadImportHistory(), 0);
    return true;
  }
  const applyImportTrigger = target.closest("[data-apply-scouting-import]");
  if (applyImportTrigger) {
    if (!deps.canAdministerData?.()) return true;
    deps.applyImportDraft();
    return true;
  }
  const cancelImportTrigger = target.closest("[data-cancel-scouting-import]");
  if (cancelImportTrigger) {
    if (!deps.canAdministerData?.()) return true;
    deps.cancelImportOperation?.();
    return true;
  }
  const presetImportTrigger = target.closest("[data-scouting-import-preset]");
  if (presetImportTrigger) {
    if (!deps.canAdministerData?.()) return true;
    deps.applyImportSourcePreset(presetImportTrigger.dataset.scoutingImportPreset);
    return true;
  }
  const clearImportTrigger = target.closest("[data-clear-scouting-import]");
  if (clearImportTrigger) {
    if (!deps.canAdministerData?.()) return true;
    deps.clearImportedDatabase();
    return true;
  }
  const openSavedViewsTrigger = target.closest("[data-open-scouting-saved-views]");
  if (openSavedViewsTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.openSavedViews();
    return true;
  }
  const closeSavedViewsTrigger = target.closest("[data-close-scouting-saved-views]");
  if (closeSavedViewsTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.closeSavedViews();
    return true;
  }
  const saveCurrentViewTrigger = target.closest("[data-save-scouting-current-view]");
  if (saveCurrentViewTrigger) {
    event.preventDefault();
    event.stopPropagation();
    const form = saveCurrentViewTrigger.closest("[data-scouting-saved-view-form]");
    const input = form?.querySelector("[data-scouting-saved-view-name]");
    deps.createSavedView(input?.value || "");
    return true;
  }
  const savedViewsOverlay = target.closest("[data-scouting-saved-views-overlay]");
  if (savedViewsOverlay && target === savedViewsOverlay) {
    deps.closeSavedViews();
    return true;
  }
  const applySavedViewTrigger = target.closest("[data-apply-scouting-saved-view]");
  if (applySavedViewTrigger) {
    deps.setSavedViewsOpen(false);
    deps.applySavedView(applySavedViewTrigger.dataset.applyScoutingSavedView);
    return true;
  }
  const applyPresetViewTrigger = target.closest("[data-apply-scouting-preset-view]");
  if (applyPresetViewTrigger) {
    deps.setSavedViewsOpen(false);
    deps.applyPresetView(applyPresetViewTrigger.dataset.applyScoutingPresetView);
    return true;
  }
  const deleteSavedViewTrigger = target.closest("[data-delete-scouting-saved-view]");
  if (deleteSavedViewTrigger) {
    event.stopPropagation();
    deps.deleteSavedView(deleteSavedViewTrigger.dataset.deleteScoutingSavedView);
    return true;
  }
  return false;
}

export function handleScoutingDatabaseInput(event, deps = {}) {
  if (handleScoutingCountryPickerInput(event)) return true;
  const target = event.target;
  const importSeasonInput = target.closest("[data-scouting-import-season]");
  if (importSeasonInput) {
    if (!deps.canAdministerData?.()) return true;
    deps.updateImportSeasonDraft(importSeasonInput.value);
    return true;
  }
  const databaseSearchInput = target.closest("[data-scouting-database-search-input]");
  if (databaseSearchInput) {
    deps.setDatabaseSearchDraft(databaseSearchInput.value);
    deps.queueDatabaseLiveSearch?.(databaseSearchInput.value);
    return true;
  }
  const savedViewNameInput = target.closest("[data-scouting-saved-view-name]");
  if (savedViewNameInput) {
    deps.setSavedViewNameDraft(savedViewNameInput.value);
    return true;
  }
  const metricFilterSearchInput = target.closest("[data-scouting-metric-filter-search]");
  if (metricFilterSearchInput) {
    deps.setDatabaseMetricFilterOpen(true);
    deps.setDatabaseMetricFilterQuery(deps.normalizeText(metricFilterSearchInput.value, 80));
    deps.refreshDatabaseSurface({ controls: true });
    return true;
  }
  const teamFilterInput = target.closest("[data-scouting-team-filter]");
  if (teamFilterInput) {
    deps.updateTeamFilterSuggestions?.(teamFilterInput);
    return true;
  }
  const filterInput = target.closest("[data-scouting-filter]");
  if (!filterInput || filterInput.dataset.scoutingFilter === "query" || filterInput.tagName === "SELECT") {
    return false;
  }
  if (filterInput.type === "range") {
    deps.updateRangeFilterDisplay(filterInput);
    return true;
  }
  applyDatabaseFilterInput(filterInput, deps);
  return true;
}

export function handleScoutingDatabaseChange(event, deps = {}) {
  const target = event.target;
  const importFileInput = target.closest("[data-scouting-import-file]");
  if (importFileInput) {
    if (!deps.canAdministerData?.()) return true;
    const nextFile = importFileInput.files?.[0];
    importFileInput.value = "";
    deps.loadImportFile(nextFile).catch((error) => {
      deps.setImportDraftFailure(error, nextFile?.name || "");
    });
    return true;
  }
  const importSheetInput = target.closest("[data-scouting-import-sheet]");
  if (importSheetInput) {
    if (!deps.canAdministerData?.()) return true;
    deps.setImportDraftPatch({ selectedSheet: importSheetInput.value });
    return true;
  }
  const importMapInput = target.closest("[data-scouting-import-map]");
  if (importMapInput) {
    if (!deps.canAdministerData?.()) return true;
    deps.setImportMapField(importMapInput.dataset.scoutingImportMap, importMapInput.value);
    return true;
  }
  const metricFilterChoice = target.closest("[data-scouting-metric-filter]");
  if (metricFilterChoice) {
    deps.setDatabaseMetricFilterOpen(true);
    const filters = deps.normalizeDatabaseFilters(deps.ensureState().databaseFilters);
    const selectedMetricIds = new Set(
      Array.isArray(filters.metricIds) && filters.metricIds.length
        ? filters.metricIds
        : filters.metricId && filters.metricId !== "all"
          ? [filters.metricId]
          : []
    );
    const metricId = deps.normalizeText(metricFilterChoice.value, 120);
    if (metricId) {
      if (metricFilterChoice.checked) {
        selectedMetricIds.add(metricId);
      } else {
        selectedMetricIds.delete(metricId);
      }
    }
    const nextMetricIds = Array.from(selectedMetricIds);
    deps.setDatabaseFilter("metricIds", nextMetricIds);
    const metricMin = Number(deps.normalizeDatabaseFilters(deps.ensureState().databaseFilters).metricMin);
    if (nextMetricIds.length && (!Number.isFinite(metricMin) || metricMin <= 0)) {
      deps.setDatabaseFilter("metricMin", 75);
    } else if (!nextMetricIds.length && Number.isFinite(metricMin) && metricMin > 0) {
      deps.setDatabaseFilter("metricMin", 0);
    }
    deps.refreshDatabaseSurface({ controls: true });
    if (deps.isDatabaseLoaded()) deps.scheduleDatabaseFilterRefresh({ immediate: true });
    return true;
  }
  const filterInput = target.closest("[data-scouting-filter]");
  if (!filterInput) {
    return false;
  }
  applyDatabaseFilterInput(filterInput, deps);
  return true;
}

export function handleScoutingDatabaseSubmit(event, deps = {}) {
  if (handleScoutingCountryPickerSubmit(event, deps)) return true;
  const target = event.target;
  const pageJumpForm = target.closest("[data-scouting-page-jump-form]");
  if (pageJumpForm) {
    event.preventDefault();
    deps.setDatabasePageNumber(new FormData(pageJumpForm).get("page"));
    return true;
  }
  const databaseSearchForm = target.closest("[data-scouting-database-search-form]");
  if (databaseSearchForm) {
    event.preventDefault();
    const query = new FormData(databaseSearchForm).get("query");
    deps.cancelDatabaseLiveSearch?.();
    deps.setDatabaseSearchDraft(null);
    const state = deps.ensureState?.();
    const activeTab = state?.activeTab;
    if (deps.isDatabaseLoading?.() && (activeTab !== "database" || state?.databaseFilters?.query !== query)) {
      deps.clearDatabaseLoadState?.();
    }
    deps.setDatabaseFilter("query", query, { freshSearch: Boolean(activeTab && activeTab !== "database") });
    deps.setActiveTab?.("database");
    if (deps.isDatabaseLoaded()) {
      deps.refreshDatabaseFilterBar?.();
      deps.scheduleDatabaseFilterRefresh({ immediate: true });
    } else {
      deps.queueDatabaseLoad?.(deps.renderActiveTabSurfaceOrWorkspace);
      deps.renderActiveTabSurfaceOrWorkspace?.({ preserveFocus: true });
    }
    return true;
  }
  const savedViewForm = target.closest("[data-scouting-saved-view-form]");
  if (savedViewForm) {
    if (!deps.canEdit()) {
      return true;
    }
    event.preventDefault();
    deps.createSavedView(new FormData(savedViewForm).get("name"));
    savedViewForm.reset();
    return true;
  }
  return false;
}

function applyDatabaseFilterInput(filterInput, deps) {
  const filterField = filterInput.dataset.scoutingFilter;
  deps.setDatabaseFilter(filterField, filterInput.value);
  if (filterField === "source") {
    deps.renderActiveTabSurfaceOrWorkspace({ preserveFocus: true });
    const nextFilters = deps.normalizeDatabaseFilters(deps.ensureState().databaseFilters);
    if (nextFilters.source === "fsdb" && nextFilters.fsdbGenderSegment) {
      deps.queueDatabaseLoad(deps.renderActiveTabSurfaceOrWorkspace);
    }
    return;
  }
  if (filterField === "fsdbGenderSegment") {
    deps.renderActiveTabSurfaceOrWorkspace({ preserveFocus: true });
    if (deps.normalizeDatabaseFilters(deps.ensureState().databaseFilters).source === "fsdb") {
      deps.queueDatabaseLoad(deps.renderActiveTabSurfaceOrWorkspace);
    }
    return;
  }
  deps.refreshDatabaseFilterBar?.();
  if (deps.isDatabaseLoaded()) {
    deps.scheduleDatabaseFilterRefresh({ immediate: filterInput.tagName === "SELECT" || filterInput.type === "range" });
  }
}

function renderScoutingRecordListHeader() {
  return `
    <div class="scouting-record-table-head" aria-hidden="true">
      <span class="scouting-record-head-cell scouting-record-head-cell--spacer"></span>
      <span class="scouting-record-head-cell">Player</span>
      <span class="scouting-record-head-cell scouting-record-discovery-heading">Country</span>
      <span class="scouting-record-head-cell">Position</span>
      <span class="scouting-record-head-cell">Age</span>
      <span class="scouting-record-head-cell">Club</span>
      <span class="scouting-record-head-cell scouting-record-discovery-heading">Season</span>
      <span class="scouting-record-head-cell scouting-record-discovery-heading scouting-record-minutes-heading">Minutes</span>
      <span class="scouting-record-head-cell scouting-record-analysis-heading">Nationality</span>
      <span class="scouting-record-head-cell scouting-record-analysis-heading">Best role</span>
      <span class="scouting-record-head-cell scouting-record-analysis-heading">Recommendation</span>
      <span class="scouting-record-head-cell scouting-record-analysis-heading">Actions</span>
    </div>
  `;
}
