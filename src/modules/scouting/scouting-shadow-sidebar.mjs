function renderBoardControls(boards, activeBoard, canEdit, deps) {
  const { escapeHtml } = deps;
  const boardId = escapeHtml(activeBoard?.id || "");
  const visibility = deps.normalizeShadowBoardVisibility(activeBoard?.visibility);
  return `
    <section class="scouting-shadow-rail-section" aria-labelledby="scouting-shadow-board-heading">
      <div class="scouting-shadow-rail-heading">
        <h3 id="scouting-shadow-board-heading">Boards <span>${boards.length}</span></h3>
        ${canEdit ? `
          <details class="scouting-shadow-new-board">
            <summary aria-label="New board" title="New board">+</summary>
            <form data-create-scouting-shadow-board-form>
              <label for="scouting-shadow-new-board-name">Board name</label>
              <input id="scouting-shadow-new-board-name" name="name" maxlength="100" autocomplete="off" required />
              <button type="submit">Create board</button>
            </form>
          </details>` : ""}
      </div>
      <select class="scouting-shadow-board-picker" data-select-scouting-shadow-board aria-label="Active board">
        ${boards.map((board) => `<option value="${escapeHtml(board.id)}" ${board.id === activeBoard?.id ? "selected" : ""}>${escapeHtml(board.ownerName && board.ownerName !== "You" ? `${board.name} (${board.ownerName})` : board.name)}</option>`).join("")}
      </select>
      <div class="scouting-shadow-sharing">
        ${canEdit ? '<label for="scouting-shadow-board-sharing">Sharing</label>' : "<span>Sharing</span>"}
        ${canEdit ? `
          <select id="scouting-shadow-board-sharing" data-scouting-shadow-board-visibility="${boardId}">
            ${deps.getShadowBoardVisibilityOptions().map((option) => `<option value="${escapeHtml(option.value)}" ${visibility === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}
          </select>` : `<span>${escapeHtml(deps.getShadowBoardVisibilityLabel(visibility))}</span>`}
      </div>
    </section>
  `;
}

function renderFavoritePlacement(recordId, name, slots, deps) {
  const { escapeHtml } = deps;
  const options = slots.map(({ slot, records }) => {
    const assigned = records.some((record) => deps.getRecordId(record) === recordId);
    return `<option value="${escapeHtml(slot.id)}" ${assigned ? "disabled" : ""}>${escapeHtml(slot.label)}${assigned ? " (already placed)" : records.length ? ` (${records.length} saved)` : ""}</option>`;
  }).join("");
  return `
    <details class="scouting-shadow-favorite-placement" name="scouting-shadow-favorite-placement">
      <summary data-scouting-shadow-place-for="${escapeHtml(recordId)}" aria-label="Place ${escapeHtml(name)} on board" title="Choose position">+</summary>
      <form data-scouting-place-shadow-favorite="${escapeHtml(recordId)}">
        <select name="slot" aria-label="Position for ${escapeHtml(name)}" required>
          <option value="" selected disabled>Choose position</option>
          ${options}
        </select>
        <button type="submit">Add as first choice</button>
      </form>
    </details>
  `;
}

function renderFavorite(record, slots, canEdit, deps) {
  const { escapeHtml } = deps;
  const id = deps.getRecordId(record);
  const name = deps.getRecordName(record);
  const position = deps.getRecordPosition(record);
  const team = deps.getRecordTeam(record);
  const placements = slots.filter(({ records }) => records.some((candidate) => deps.getRecordId(candidate) === id));
  return `
    <article class="scouting-shadow-favorite" draggable="${canEdit}" data-scouting-drag-favorite-record="${escapeHtml(id)}">
      <button type="button" class="scouting-shadow-favorite-profile" data-open-scouting-record="${escapeHtml(id)}" title="${escapeHtml(name)}">
        ${deps.renderRecordAvatar(record)}
        <span class="scouting-shadow-favorite-copy">
          <strong>${escapeHtml(name)}</strong>
          ${position || team ? `<span title="${escapeHtml([position, team].filter(Boolean).join(" / "))}">${escapeHtml([position.split(" / ")[0], team].filter(Boolean).join(" / "))}</span>` : ""}
          ${placements.length ? `<small>On board: ${placements.map(({ slot }) => escapeHtml(slot.label)).join(", ")}</small>` : ""}
        </span>
      </button>
      ${deps.renderComparePick?.(id, name, true) || ""}
      ${canEdit && placements.length < slots.length ? renderFavoritePlacement(id, name, slots, deps) : ""}
    </article>
  `;
}

function matchesFavoriteSearch(record, tokens, deps) {
  if (!tokens.length) return true;
  const searchable = [deps.getRecordName(record), deps.getRecordTeam(record), deps.getRecordPosition(record), deps.getRecordLeague(record)]
    .join(" ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return tokens.every((token) => searchable.includes(token));
}

function renderFavorites(state, slots, canEdit, deps) {
  const favoriteIds = deps.normalizeRecordIds(state.favoriteRecordIds);
  const query = deps.shadowFavoriteSearchQuery || "";
  const tokens = query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().split(/\s+/).filter(Boolean);
  const records = [];
  let matchCount = 0;
  for (const id of favoriteIds) {
    if (!tokens.length && records.length === 30) break;
    const record = deps.getStoredPlayerRecord(id, state);
    if (record && matchesFavoriteSearch(record, tokens, deps)) {
      matchCount += 1;
      if (records.length < 30) records.push(record);
    }
  }
  const total = tokens.length ? matchCount : favoriteIds.length;
  return `
    <section class="scouting-shadow-rail-section" aria-labelledby="scouting-shadow-favorites-heading">
      <div class="scouting-shadow-rail-heading"><h3 id="scouting-shadow-favorites-heading">Favorites <span>${favoriteIds.length}</span></h3></div>
      ${favoriteIds.length ? `
        <input type="text" inputmode="search" class="scouting-shadow-favorite-search"
          value="${deps.escapeHtml(query)}" maxlength="80" autocomplete="off" aria-label="Search favorites"
          placeholder="Search favorites" data-scouting-shadow-favorite-search />
        <div class="scouting-shadow-favorites-list">
          ${records.map((record) => renderFavorite(record, slots, canEdit, deps)).join("")}
        </div>
        ${!records.length ? `<p class="scouting-shadow-rail-status" role="status">No matching favorites</p>` : ""}
        ${total > records.length ? `<p class="scouting-shadow-rail-status">Showing ${records.length} of ${total}</p>` : ""}` : `
        <p class="scouting-shadow-rail-status">No favorites yet</p>
        <button type="button" class="scouting-shadow-browse" data-scouting-shadow-browse>Browse players</button>`}
    </section>
  `;
}

export function renderScoutingShadowSidebar({ state, boards, activeBoard, slots, canEdit }, deps) {
  return `
    <aside class="scouting-shadow-side scouting-shadow-rail" aria-label="Shadow XI boards and favorites">
      ${renderBoardControls(boards, activeBoard, canEdit, deps)}
      ${renderFavorites(state, slots, canEdit, deps)}
    </aside>
  `;
}
