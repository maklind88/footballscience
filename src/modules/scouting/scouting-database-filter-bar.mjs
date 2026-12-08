import { defaultScoutingState } from "./scouting-defaults.mjs";
import { normalizeScoutingCountryFilters } from "./scouting-player-country.mjs";

function normalizeText(value = "", maxLength = 160) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function escapeMarkup(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function numericFilter(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

function titleCase(value = "") {
  return normalizeText(value, 80)
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

export function getScoutingDatabaseActiveFilters(filters = {}, options = {}) {
  const entries = [];
  const add = (field, label, value, resetFields = [field]) => {
    const normalizedValue = normalizeText(value, 180);
    if (normalizedValue) {
      entries.push({ field, label, value: normalizedValue, resetFields });
    }
  };
  const metricIds = Array.isArray(filters.metricIds)
    ? filters.metricIds.map((metricId) => normalizeText(metricId, 120)).filter(Boolean)
    : [];
  const query = normalizeText(filters.query, 120);
  const marketStatus = normalizeText(filters.marketStatus, 40);
  const signalMode = normalizeText(filters.signalMode, 40);
  const roleProfileId = normalizeText(filters.roleProfileId, 120);
  const sortMetricId = normalizeText(filters.sortMetricId, 120);

  add("query", "Search", query ? `“${query}”` : "");
  if (filters.league && filters.league !== "all") add("league", "League", filters.league);
  if (filters.team && filters.team !== "all") add("team", "Team", filters.team);
  const countryLabels = normalizeScoutingCountryFilters(filters.countries ?? filters.country)
    .map((id) => options.getCountryLabel?.(id) || id);
  if (countryLabels.length) {
    const value = countryLabels.slice(0, 3).join(", ");
    add("countries", "Countries", countryLabels.length > 3 ? `${value} +${countryLabels.length - 3}` : value);
  }
  if (filters.season && filters.season !== "all") add("season", "Season", filters.season);
  if (filters.position && filters.position !== "all") add("position", "Position", filters.position);
  if (marketStatus && marketStatus !== "all") {
    add("marketStatus", "Market", options.getMarketStatusLabel?.(marketStatus) || titleCase(marketStatus));
  }
  if (numericFilter(filters.minMinutes)) add("minMinutes", "Minutes", `${numericFilter(filters.minMinutes).toLocaleString("en-US")}+`);
  if (numericFilter(filters.maxMinutes)) add("maxMinutes", "Max minutes", numericFilter(filters.maxMinutes).toLocaleString("en-US"));
  if (numericFilter(filters.minAge)) add("minAge", "Age", `${numericFilter(filters.minAge)}+`);
  if (numericFilter(filters.maxAge)) add("maxAge", "Max age", numericFilter(filters.maxAge));
  if (metricIds.length) {
    const labels = metricIds.map((metricId) => options.getMetricLabel?.(metricId) || metricId);
    add("metricIds", "Metrics", labels.length > 2 ? `${labels.slice(0, 2).join(", ")} +${labels.length - 2}` : labels.join(", "), ["metricIds", "metricId", "metricMin"]);
  }
  if (numericFilter(filters.metricMin) && metricIds.length) add("metricMin", "Metric floor", `P${numericFilter(filters.metricMin)}`);
  if (roleProfileId && roleProfileId !== "all") {
    add("roleProfileId", "Player type", options.getRoleProfileLabel?.(roleProfileId) || titleCase(roleProfileId));
  }
  if (signalMode && signalMode !== "all") add("signalMode", "Decision lens", options.getSignalModeLabel?.(signalMode) || titleCase(signalMode));
  if (numericFilter(filters.roleFitMin)) add("roleFitMin", "Role fit", `P${numericFilter(filters.roleFitMin)}`);
  if (numericFilter(filters.roleFloorMin)) add("roleFloorMin", "Role floor", `P${numericFilter(filters.roleFloorMin)}`);
  if (sortMetricId && sortMetricId !== "minutes") {
    add("sortMetricId", "Sort", options.getMetricLabel?.(sortMetricId) || titleCase(sortMetricId));
  }
  return entries;
}

export function renderScoutingDatabaseFilterBar(filters = {}, options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : escapeMarkup;
  const activeFilters = getScoutingDatabaseActiveFilters(filters, options);
  if (!activeFilters.length) {
    return `<div class="scouting-active-filter-bar" data-scouting-active-filter-bar hidden></div>`;
  }
  return `
    <div class="scouting-active-filter-bar" data-scouting-active-filter-bar aria-label="Applied player filters">
      <div class="scouting-active-filter-list">
        ${activeFilters.map((filter) => `
          <button
            type="button"
            class="scouting-active-filter"
            data-scouting-clear-filter="${escapeHtml(filter.field)}"
            data-scouting-clear-filter-fields="${escapeHtml(filter.resetFields.join(","))}"
            aria-label="Remove ${escapeHtml(filter.label)} filter: ${escapeHtml(filter.value)}"
          >
            <span>${escapeHtml(filter.label)}</span>
            <strong>${escapeHtml(filter.value)}</strong>
            <i aria-hidden="true">×</i>
          </button>
        `).join("")}
      </div>
      <button type="button" class="scouting-clear-filters" data-scouting-clear-all-filters>Clear all</button>
    </div>
  `;
}

export function resetScoutingDatabaseFilterFields(filters = {}, fields = []) {
  const defaults = defaultScoutingState.databaseFilters;
  const next = { ...(filters || {}) };
  const requestedFields = Array.isArray(fields) ? fields : String(fields || "").split(",");
  requestedFields.map((field) => normalizeText(field, 80)).filter(Boolean).forEach((field) => {
    next[field] = Object.hasOwn(defaults, field) ? defaults[field] : "";
  });
  next.offset = 0;
  next.fsdbCursor = "";
  next.fsdbCursorStack = [];
  return next;
}

export function resetAllScoutingDatabaseFilters(filters = {}) {
  return {
    ...defaultScoutingState.databaseFilters,
    source: filters.source,
    fsdbGenderSegment: filters.fsdbGenderSegment,
    offset: 0,
    fsdbCursor: "",
    fsdbCursorStack: [],
  };
}
