export function renderScoutingDatabaseWorkspace(deps = {}) {
  const search = `<div class="scouting-database-search-dock" data-scouting-database-search-dock>${deps.renderDatabaseSearch?.() || ""}</div>`;
  const databaseError = deps.databaseError || "";
  if (databaseError) {
    const filters = deps.normalizeDatabaseFilters(deps.ensureState().databaseFilters);
    const isFootballScienceDb = filters.source === "fsdb";
    const isAuthError = /sign(?:ed)? in|authenticated|session/i.test(databaseError);
    return `
      ${search}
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
      ${search}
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
              ${search}
              ${deps.renderAdvancedFiltersButton(filters)}
            </div>
            ${deps.renderDatabaseControls()}
            ${deps.renderDatabaseFilterBar?.(filters) || ""}
            <div class="scouting-database-result-bar">
              <div class="scouting-result-context">
                <label class="scouting-sort-field">
                  <span>Sort by</span>
                  <select data-scouting-filter="sortMetricId" aria-label="Sort by">
                    ${Array.from(new Map([...(deps.getMetricOptions?.() || []), { id: "role-fit", label: "Role fit" }].map((item) => [item.id, item])).values(), (metric) => `<option value="${deps.escapeHtml(metric.id)}" ${filters.sortMetricId === metric.id ? "selected" : ""}>${deps.escapeHtml(metric.label)}</option>`).join("")}
                  </select>
                </label>
                <div class="scouting-result-summary" data-scouting-result-summary role="status" aria-live="polite">${deps.escapeHtml(results.summary)}</div>
                ${deps.canRestorePreviousSearch ? `<button type="button" class="scouting-flow-link" data-scouting-restore-search>Restore previous search</button>` : ""}
              </div>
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
