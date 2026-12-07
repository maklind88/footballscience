const FAVORITES_COLLECTION_ID = "favorites";

let selectedCollectionId = FAVORITES_COLLECTION_ID;
let savedPlayerSearchQuery = "";
let savedPlayerSortMode = "saved";

function getInitials(value = "") {
  return String(value || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase() || "SP";
}

function getCollections(state = {}, deps = {}) {
  const favorites = deps.normalizeRecordIds(state.favoriteRecordIds);
  const lists = Array.isArray(state.lists) ? state.lists : [];
  return [
    {
      id: FAVORITES_COLLECTION_ID,
      name: "Favorites",
      recordIds: favorites,
      system: true,
    },
    ...lists.map((list) => ({
      id: list.id,
      name: list.name,
      recordIds: deps.normalizeRecordIds(list.recordIds),
      system: false,
    })),
  ];
}

function getSelectedCollection(collections = []) {
  const selected = collections.find((collection) => collection.id === selectedCollectionId);
  if (selected) {
    return selected;
  }
  selectedCollectionId = FAVORITES_COLLECTION_ID;
  return collections[0];
}

function getPlayerView(recordId, state = {}, deps = {}) {
  const record = deps.getStoredPlayerRecord(recordId, state);
  const name = record ? deps.getRecordName(record) : "Saved player";
  const club = record ? deps.getRecordTeam(record) : "";
  const league = record ? deps.getRecordLeague(record) : "";
  const position = record ? deps.getRecordPosition(record) : "";
  return {
    club,
    id: recordId,
    initials: getInitials(name),
    league,
    name,
    position,
    searchValue: [name, club, league, position].join(" ").toLocaleLowerCase(),
  };
}

function sortPlayerViews(players = []) {
  if (savedPlayerSortMode === "name") {
    return [...players].sort((a, b) => a.name.localeCompare(b.name));
  }
  if (savedPlayerSortMode === "club") {
    return [...players].sort((a, b) => (a.club || a.league).localeCompare(b.club || b.league) || a.name.localeCompare(b.name));
  }
  return players;
}

function renderCollectionButton(collection = {}, escapeHtml = (value) => String(value || "")) {
  const active = collection.id === selectedCollectionId;
  return `
    <button
      type="button"
      class="scouting-collection-item${active ? " is-active" : ""}"
      data-scouting-select-list="${escapeHtml(collection.id)}"
      aria-current="${active ? "true" : "false"}"
    >
      <span class="scouting-collection-icon" aria-hidden="true">${collection.system ? "★" : ""}</span>
      <span class="scouting-collection-copy">
        <strong>${escapeHtml(collection.name)}</strong>
        <small>${collection.recordIds.length} ${collection.recordIds.length === 1 ? "player" : "players"}</small>
      </span>
      <span class="scouting-collection-count">${collection.recordIds.length}</span>
    </button>
  `;
}

function renderPlayerRow(player = {}, collection = {}, canEdit = false, escapeHtml = (value) => String(value || "")) {
  const context = [player.club, player.league].filter(Boolean).filter((value, index, values) => values.indexOf(value) === index).join(" · ");
  return `
    <article class="scouting-saved-player-row" data-scouting-saved-player>
      <button
        type="button"
        class="scouting-saved-player-open"
        data-open-scouting-record="${escapeHtml(player.id)}"
        aria-label="Open ${escapeHtml(player.name)}"
      >
        <span class="scouting-saved-player-avatar" aria-hidden="true">${escapeHtml(player.initials)}</span>
        <span class="scouting-saved-player-identity">
          <strong>${escapeHtml(player.name)}</strong>
          <small>${escapeHtml(context || "No club information")}</small>
        </span>
        <span class="scouting-saved-player-position">${escapeHtml(player.position || "Player")}</span>
      </button>
      ${
        canEdit
          ? `
            <button
              type="button"
              class="scouting-saved-player-remove"
              data-remove-scouting-record-from-list="${escapeHtml(collection.id)}"
              data-scouting-record-id="${escapeHtml(player.id)}"
              aria-label="Remove ${escapeHtml(player.name)} from ${escapeHtml(collection.name)}"
              title="Remove from list"
            >×</button>
          `
          : ""
      }
    </article>
  `;
}

function renderEmptyList(collection = {}, query = "", escapeHtml = (value) => String(value || "")) {
  if (query) {
    return `
      <div class="scouting-saved-empty" data-scouting-list-empty>
        <span class="scouting-saved-empty-icon" aria-hidden="true">⌕</span>
        <strong>No saved player matches “${escapeHtml(query)}”</strong>
        <button type="button" class="scouting-secondary-button" data-clear-scouting-list-search>Clear search</button>
      </div>
    `;
  }
  return `
    <div class="scouting-saved-empty" data-scouting-list-empty>
      <span class="scouting-saved-empty-icon" aria-hidden="true">+</span>
      <strong>${collection.system ? "No favorite players" : "No players saved"}</strong>
      <button type="button" class="scouting-primary-button" data-scouting-open-database>Open database</button>
    </div>
  `;
}

export function renderScoutingListsWorkspace(deps = {}) {
  const state = deps.ensureState();
  const canEdit = deps.canEdit();
  const escapeHtml = deps.escapeHtml;
  const collections = getCollections(state, deps);
  const selectedCollection = getSelectedCollection(collections);
  const uniquePlayerCount = new Set(collections.flatMap((collection) => collection.recordIds)).size;
  const normalizedQuery = deps.normalizeText(savedPlayerSearchQuery, 120).toLocaleLowerCase();
  const playerViews = sortPlayerViews(
    selectedCollection.recordIds
      .map((recordId) => getPlayerView(recordId, state, deps))
      .filter((player) => !normalizedQuery || player.searchValue.includes(normalizedQuery))
  );
  return `
    <section class="scouting-lists-panel" aria-labelledby="scouting-saved-players-title">
      <header class="scouting-lists-overview">
        <div>
          <p class="placeholder-tag">Scouting board</p>
          <h2 id="scouting-saved-players-title">Saved players</h2>
        </div>
        <dl class="scouting-lists-stats" aria-label="Saved player overview">
          <div><dt>Players</dt><dd>${uniquePlayerCount}</dd></div>
          <div><dt>Collections</dt><dd>${collections.length}</dd></div>
          <div><dt>Favorites</dt><dd>${collections[0].recordIds.length}</dd></div>
        </dl>
      </header>

      <div class="scouting-lists-workspace">
        <aside class="scouting-collections-rail" aria-label="Scouting collections">
          <div class="scouting-collections-head">
            <strong>Collections</strong>
            <span>${collections.length}</span>
          </div>
          <nav class="scouting-collection-nav" aria-label="Saved scouting lists">
            ${collections.map((collection) => renderCollectionButton(collection, escapeHtml)).join("")}
          </nav>
          ${
            canEdit
              ? `
                <form class="scouting-list-form" data-scouting-list-form>
                  <label class="scouting-sr-only" for="scouting-new-list-name">New list name</label>
                  <input id="scouting-new-list-name" name="name" placeholder="New list" maxlength="80" required />
                  <button type="submit" aria-label="Create scouting list" title="Create list">+</button>
                </form>
              `
              : ""
          }
        </aside>

        <section class="scouting-list-detail" aria-labelledby="scouting-active-list-title">
          <header class="scouting-list-detail-head">
            <div>
              <p class="placeholder-tag">${selectedCollection.system ? "Favorites" : `${selectedCollection.recordIds.length} saved`}</p>
              <h3 id="scouting-active-list-title">${escapeHtml(selectedCollection.name)}</h3>
            </div>
            <div class="scouting-list-detail-actions">
              <button type="button" class="scouting-secondary-button" data-scouting-open-database>Add players</button>
              ${
                canEdit && !selectedCollection.system
                  ? `
                    <details class="scouting-list-menu">
                      <summary aria-label="List actions for ${escapeHtml(selectedCollection.name)}">•••</summary>
                      <div>
                        <button type="button" data-delete-scouting-list="${escapeHtml(selectedCollection.id)}">Delete list</button>
                      </div>
                    </details>
                  `
                  : ""
              }
            </div>
          </header>

          <div class="scouting-list-toolbar">
            <label class="scouting-list-search">
              <span class="scouting-sr-only">Search saved players</span>
              <input
                type="search"
                value="${escapeHtml(savedPlayerSearchQuery)}"
                placeholder="Search this list"
                autocomplete="off"
                data-scouting-list-search
              />
              ${savedPlayerSearchQuery ? `<button type="button" data-clear-scouting-list-search aria-label="Clear saved player search">×</button>` : ""}
            </label>
            <label class="scouting-list-sort">
              <span>Sort</span>
              <select data-scouting-list-sort aria-label="Sort saved players">
                <option value="saved"${savedPlayerSortMode === "saved" ? " selected" : ""}>Recently saved</option>
                <option value="name"${savedPlayerSortMode === "name" ? " selected" : ""}>Player name</option>
                <option value="club"${savedPlayerSortMode === "club" ? " selected" : ""}>Club</option>
              </select>
            </label>
          </div>

          <div class="scouting-list-result-meta" role="status" aria-live="polite">
            <span>${playerViews.length} ${playerViews.length === 1 ? "player" : "players"}</span>
            ${normalizedQuery ? `<span>Filtered from ${selectedCollection.recordIds.length}</span>` : ""}
          </div>
          <div class="scouting-saved-player-list">
            ${
              playerViews.length
                ? playerViews.map((player) => renderPlayerRow(player, selectedCollection, canEdit, escapeHtml)).join("")
                : renderEmptyList(selectedCollection, savedPlayerSearchQuery, escapeHtml)
            }
          </div>
        </section>
      </div>
    </section>
  `;
}

export function handleScoutingListsClick(event, deps = {}) {
  const target = event.target;
  const selectListTrigger = target.closest("[data-scouting-select-list]");
  if (selectListTrigger) {
    event.preventDefault();
    selectedCollectionId = selectListTrigger.dataset.scoutingSelectList || FAVORITES_COLLECTION_ID;
    savedPlayerSearchQuery = "";
    deps.refreshListsWorkspace?.({ preserveFocus: true });
    return true;
  }
  const clearSearchTrigger = target.closest("[data-clear-scouting-list-search]");
  if (clearSearchTrigger) {
    event.preventDefault();
    savedPlayerSearchQuery = "";
    deps.refreshListsWorkspace?.({ preserveFocus: true });
    return true;
  }
  const removeRecordTrigger = target.closest("[data-remove-scouting-record-from-list]");
  if (removeRecordTrigger) {
    event.preventDefault();
    event.stopPropagation();
    const listId = removeRecordTrigger.dataset.removeScoutingRecordFromList;
    const recordId = removeRecordTrigger.dataset.scoutingRecordId;
    if (listId === FAVORITES_COLLECTION_ID) {
      deps.toggleFavorite?.(recordId);
    } else {
      deps.removeRecordFromList?.(recordId, listId);
    }
    return true;
  }
  const openDatabaseTrigger = target.closest("[data-scouting-open-database]");
  if (openDatabaseTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.setActiveTab?.("database");
    return true;
  }
  const deleteListTrigger = target.closest("[data-delete-scouting-list]");
  if (deleteListTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.deleteList(deleteListTrigger.dataset.deleteScoutingList);
    return true;
  }
  const addToListTrigger = target.closest("[data-add-scouting-record-to-list]");
  if (addToListTrigger) {
    event.stopPropagation();
    const listSelect = deps.getWorkspaceRoot()?.querySelector("[data-scouting-profile-list]");
    deps.addRecordToList(addToListTrigger.dataset.addScoutingRecordToList, listSelect?.value);
    return true;
  }
  return false;
}

export function handleScoutingListsInput(event, deps = {}) {
  const searchInput = event.target.closest("[data-scouting-list-search]");
  if (!searchInput) {
    return false;
  }
  savedPlayerSearchQuery = deps.normalizeText(searchInput.value, 120);
  deps.refreshListsWorkspace?.({ preserveFocus: true });
  return true;
}

export function handleScoutingListsChange(event, deps = {}) {
  const sortSelect = event.target.closest("[data-scouting-list-sort]");
  if (!sortSelect) {
    return false;
  }
  savedPlayerSortMode = ["saved", "name", "club"].includes(sortSelect.value) ? sortSelect.value : "saved";
  deps.refreshListsWorkspace?.({ preserveFocus: true });
  return true;
}

export function handleScoutingListsSubmit(event, deps = {}) {
  const listForm = event.target.closest("[data-scouting-list-form]");
  if (!listForm) {
    return false;
  }
  event.preventDefault();
  const result = deps.createList(new FormData(listForm).get("name"));
  if (result?.changed && result.listId) {
    selectedCollectionId = result.listId;
    savedPlayerSearchQuery = "";
    deps.refreshListsWorkspace?.({ preserveFocus: true });
  }
  return true;
}
