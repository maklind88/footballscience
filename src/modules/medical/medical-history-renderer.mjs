import { createMedicalDisplayHelpers } from "./medical-display-helpers.mjs";

export function createMedicalHistoryRenderer({
  escapeHtml, formatMedicalDateLabel, getMedicalHistoryEvents, getMedicalHistorySearchQuery,
  getMedicalHistoryDateFilter, getMedicalHistoryPlayerFilter, renderSeason,
  renderMedicalPlayerAvatar = createMedicalDisplayHelpers({ escapeHtml }).renderMedicalPlayerAvatar,
}) {
  const historyDateLabel = date => {
    const label = formatMedicalDateLabel(date);
    const year = String(date).match(/^(\d{4})-/)?.[1];
    return year && !String(label).includes(year) ? `${label} ${year}` : label;
  };

  function renderEntry(event, visible) {
    const { player, coachShared } = event;
    return `
      <button type="button" class="medical-history-entry" data-medical-select-player="${escapeHtml(player.id)}"
        data-medical-history-row data-medical-history-row-visible="${visible}" ${visible ? "" : "hidden"}>
        <span class="medical-history-identity">
          ${renderMedicalPlayerAvatar(player, "medical-report-avatar")}
          <span><strong>${escapeHtml(player.name)}</strong><small>${escapeHtml(player.position || "Player")}</small></span>
        </span>
        <span class="medical-history-type">${escapeHtml(event.type)}</span>
        <span class="medical-history-detail"><strong>${escapeHtml(event.title)}</strong><small>${escapeHtml(event.detail)}</small></span>
        <span class="medical-history-visibility${coachShared ? " is-approved" : ""}">
          <strong>${coachShared ? "Approved" : "Private"}</strong><small>${coachShared ? "coach-safe" : "medical only"}</small>
        </span>
      </button>`;
  }

  function renderDays(events, visibleCount) {
    // Keep the selector's exact order and one paging window across date boundaries.
    return events.map((event, index) => {
      const firstOfDay = !index || event.date !== events[index - 1].date;
      const lastOfDay = event.date !== events[index + 1]?.date || index === events.length - 1;
      const heading = firstOfDay ? `<section class="medical-history-day">
        <h4><time datetime="${escapeHtml(event.date)}">${escapeHtml(historyDateLabel(event.date))}</time></h4>` : "";
      return heading + renderEntry(event, index < visibleCount) + (lastOfDay ? "</section>" : "");
    }).join("");
  }

  const normalizeHistoryFilterText = (value) =>
    String(value ?? "")
      .trim()
      .toLowerCase();

  const getHistoryDateOptions = (events) =>
    Array.from(new Set(events.map((event) => event.date).filter(Boolean))).sort((first, second) => second.localeCompare(first));

  const getHistoryPlayerOptions = (events) =>
    Array.from(
      events
        .filter((event) => event.player?.id)
        .reduce((players, event) => players.set(event.player.id, event.player), new Map())
        .values()
    ).sort((first, second) => String(first.name || "").localeCompare(String(second.name || "")));

  const eventMatchesHistorySearch = (event, query) => {
    if (!query) return true;
    const haystack = [
      event.date,
      formatMedicalDateLabel(event.date),
      event.player?.name,
      event.player?.position,
      event.type,
      event.title,
      event.detail,
      event.coachShared ? "approved coach-safe" : "private medical only",
    ]
      .map(normalizeHistoryFilterText)
      .join(" ");
    return haystack.includes(query);
  };

  const renderHistoryFilters = ({ dateOptions, playerOptions, selectedDate, selectedPlayerId, searchQuery, filtered }) => `
<form class="medical-ops-history-controls" id="medicalHistoryFilterForm" data-medical-history-filter-form aria-label="Filter medical history">
<label class="medical-ops-history-search">
<span>Search</span>
<span class="medical-player-search">
<span class="medical-player-search-icon" aria-hidden="true"></span>
<input type="search" name="historySearch" value="${escapeHtml(searchQuery)}" placeholder="Search medical history" data-medical-history-search>
</span>
</label>
<label>
<span>Date</span>
<select name="historyDate" data-medical-history-date-filter>
<option value="all"${selectedDate === "all" ? " selected" : ""}>All dates</option>
${dateOptions.map((date) => `<option value="${escapeHtml(date)}"${date === selectedDate ? " selected" : ""}>${escapeHtml(historyDateLabel(date))}</option>`).join("")}
</select>
</label>
<label>
<span>Player</span>
<select name="historyPlayer" data-medical-history-player-filter>
<option value="all"${selectedPlayerId === "all" ? " selected" : ""}>All players</option>
${playerOptions.map((player) => `<option value="${escapeHtml(player.id)}"${player.id === selectedPlayerId ? " selected" : ""}>${escapeHtml(player.name)}</option>`).join("")}
</select>
</label>
<div class="medical-history-filter-actions">
  <button type="button" data-medical-subtab="recovery" class="medical-history-recovery">Recovery</button>
  ${filtered ? '<button type="button" data-medical-history-reset>Clear filters</button>' : ""}
  <button type="submit" class="medical-ops-history-search-button">Search</button>
</div>
</form>
`;

  return function renderHistory(summary, reportDate) {
    const historyPageSize = 25;
    const allEvents = getMedicalHistoryEvents(300);
    const dateOptions = getHistoryDateOptions(allEvents);
    const playerOptions = getHistoryPlayerOptions(allEvents);
    const selectedDateCandidate = String(getMedicalHistoryDateFilter() || "all");
    const selectedPlayerCandidate = String(getMedicalHistoryPlayerFilter() || "all");
    const selectedDate = selectedDateCandidate === "all" || dateOptions.includes(selectedDateCandidate) ? selectedDateCandidate : "all";
    const selectedPlayerId =
      selectedPlayerCandidate === "all" || playerOptions.some((player) => player.id === selectedPlayerCandidate) ? selectedPlayerCandidate : "all";
    const searchQuery = String(getMedicalHistorySearchQuery() || "");
    const normalizedQuery = normalizeHistoryFilterText(searchQuery);
    const filteredEvents = allEvents
      .filter((event) => selectedDate === "all" || event.date === selectedDate)
      .filter((event) => selectedPlayerId === "all" || event.player?.id === selectedPlayerId)
      .filter((event) => eventMatchesHistorySearch(event, normalizedQuery));
    const initialVisibleCount = Math.min(filteredEvents.length, historyPageSize);
    const filtered = normalizedQuery || selectedDate !== "all" || selectedPlayerId !== "all";
    const squad = summary ? renderSeason(summary, reportDate) : "";
    return `
<section class="medical-report-history" aria-label="Medical history">
  ${renderHistoryFilters({ dateOptions, playerOptions, selectedDate, selectedPlayerId, searchQuery, filtered })}
  ${filtered && squad ? `<details class="medical-history-summary"><summary>Squad summary</summary>${squad}</details>` : squad}
  <div class="medical-ops-history-table" data-medical-history-table data-medical-history-page-size="${historyPageSize}">
    ${filteredEvents.length
      ? renderDays(filteredEvents, initialVisibleCount)
      : `<p class="medical-history-empty">${allEvents.length ? "No medical history matches the current filters." : "No medical history yet."}</p>`}
    ${filteredEvents.length > historyPageSize ? `
    <div class="medical-ops-history-pager" data-medical-history-pager>
      <span data-medical-history-page-status aria-live="polite">Showing ${initialVisibleCount} of ${filteredEvents.length}</span>
      <button type="button" data-medical-history-show-more data-medical-history-page-size="${historyPageSize}">Show 25 more</button>
    </div>` : ""}
  </div>
</section>`;
  };
}
