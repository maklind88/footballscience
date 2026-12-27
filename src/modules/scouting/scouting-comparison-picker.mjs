import { listIcon } from "./scouting-list-icons.mjs";

const savedViews = new WeakMap();
const chunkSize = 12;

export function setComparisonSource(state, id) {
  savedViews.set(state, { id, limit: chunkSize });
}

function getSource(state) {
  const lists = (state.lists || []).filter((list) => list.recordIds?.length);
  const favorites = { id: "", name: "Favorites", recordIds: state.favoriteRecordIds || [] };
  const all = favorites.recordIds.length ? [favorites, ...lists] : lists;
  const view = savedViews.get(state);
  const source = all.find((item) => item.id === view?.id) || all[0];
  return { all, source, limit: view && source?.id === view.id ? view.limit : chunkSize };
}

export function expandComparisonSource(state) {
  const { source, limit } = getSource(state);
  if (source) savedViews.set(state, { id: source.id, limit: limit + chunkSize });
}

function renderChoice(id, player, disabled, chosen, deps) {
  const { escapeHtml } = deps;
  const { name, avatar, position, club, season } = player;
  return `<button type="button" class="scouting-compare-option" data-add-scouting-comparison-player="${escapeHtml(id)}"
    ${disabled || chosen ? "disabled" : ""} title="${escapeHtml(chosen ? "Already selected" : disabled ? "Comparison full" : "Add to comparison")}">
    ${avatar}
    <span class="scouting-compare-option-text">
      <strong>${escapeHtml(name)}</strong>
      ${club ? `<span>${escapeHtml(club)}</span>` : ""}
      <small>${escapeHtml([position, season].filter(Boolean).join(" · "))}</small>
    </span>
    ${listIcon(chosen ? "check" : "plus")}
    <span class="scouting-sr-only">${chosen ? "Already selected" : "Add to comparison"}</span>
  </button>`;
}

function renderSaved(state, selected, deps) {
  const { all, source, limit } = getSource(state);
  if (!source) return "";
  const { escapeHtml } = deps;
  const remaining = [...new Set(source.recordIds)].filter((id) => !selected.has(id));
  if (!remaining.length && all.length === 1) return "";
  const read = deps.createListReader(state);
  const count = Math.min(chunkSize, remaining.length - limit);
  return `<section class="scouting-compare-favorites">
    ${all.length > 1 ? `<label class="scouting-compare-source">${listIcon("list")}<select aria-label="Saved lists" data-comparison-source>
      ${all.map(({ id, name }) => `<option value="${escapeHtml(id)}" ${id === source.id ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}
    </select></label>` : `<h3 class="${source.id ? "" : "is-favorites"}">${listIcon(source.id ? "list" : "star")}${escapeHtml(source.name)}</h3>`}
    <div class="scouting-compare-options">
      ${remaining.slice(0, limit).map((id) => renderChoice(id, read(id, true), false, false, deps)).join("") ||
        '<p class="scouting-muted">All players selected</p>'}
      ${count > 0 ? `<button type="button" data-comparison-more>Show ${count} more</button>` : ""}
    </div>
  </section>`;
}

function renderMatches(query, selected, deps) {
  const { escapeHtml, comparisonSearchCache: cache } = deps;
  const seen = new Set();
  const choices = [];
  for (const record of cache?.records || []) {
    const id = deps.getRecordId(record);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    choices.push(renderChoice(id, {
      name: deps.getRecordName(record), avatar: deps.getRecordAvatar(record),
      position: deps.getRecordPosition(record), season: deps.getRecordSeason(record),
      club: deps.getRecordTeam(record) || deps.getRecordLeague(record),
    }, selected.size >= 4, selected.has(id), deps));
  }
  const loading = cache?.status === "pending" || cache?.status === "loading";
  const message = query.length < 2 ? "Enter at least two letters" : loading ? "Searching..."
    : cache?.error || "No matching players";
  return `<div class="scouting-compare-options" data-scouting-comparison-candidate-area
      role="group" aria-label="Comparison player search results" aria-busy="${loading}">
    ${choices.join("") || `<p class="scouting-muted" role="status">${escapeHtml(message)}</p>`}
  </div>`;
}

export function renderComparisonPicker(state, selected, deps) {
  const query = deps.comparisonPlayerSearchQuery || "";
  const full = selected.size === 4;
  return `<aside class="scouting-compare-picker" aria-label="Player selection">
    <label class="scouting-compare-search">
      ${listIcon("search")}
      <input type="search" aria-label="Search player" placeholder="Player, club or league" autocomplete="off"
        data-scouting-comparison-player-search value="${deps.escapeHtml(query)}" maxlength="120" ${full ? "disabled" : ""} />
    </label>
    ${full ? '<p class="scouting-muted" role="status">4 of 4 players selected</p>' :
      query ? renderMatches(query, selected, deps) : renderSaved(state, selected, deps)}
  </aside>`;
}

export function renderComparisonMetrics(options, selected, deps) {
  const { escapeHtml } = deps;
  const query = deps.comparisonMetricFilterQuery || "";
  const open = deps.comparisonMetricMenuOpen;
  const filter = query.trim().toLowerCase();
  const full = selected.length >= 12;
  let visible = 0;
  const canEdit = deps.canEdit();
  const choices = options.map(({ id, label }) => {
    const checked = selected.includes(id);
    const matches = `${label} ${id}`.toLowerCase().includes(filter);
    if (matches) visible += 1;
    return `<label ${matches ? "" : "hidden"}>
      <input type="checkbox" name="metricIds" value="${escapeHtml(id)}" ${checked ? "checked" : ""}
        data-scouting-comparison-metric-checkbox="${escapeHtml(id)}" ${!canEdit || (full && !checked) ? "disabled" : ""} />
      <span>${escapeHtml(label)}</span>
    </label>`;
  }).join("");
  return `<div class="scouting-compare-metrics">
    <details data-scouting-comparison-metric-details ${open ? "open" : ""}>
      <summary data-scouting-comparison-metric-summary>
        ${listIcon("sliders")}Metrics${selected.length ? `<small>${selected.length}</small>` : ""}
      </summary>
      <div class="scouting-compare-menu">
        <input type="search" aria-label="Search metrics" placeholder="Search metrics" value="${escapeHtml(query)}" data-scouting-comparison-metric-search />
        <div class="scouting-compare-checkboxes">${choices}
          <p role="status" ${visible ? "hidden" : ""}>No matching metrics</p>
        </div>
        <div><span>${selected.length} / 12 selected</span><button type="button" data-compare-metrics-done>Done</button></div>
      </div>
    </details>
  </div>`;
}
