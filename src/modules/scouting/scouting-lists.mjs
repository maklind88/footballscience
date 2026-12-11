function renderListPage(ids, state, deps, offset = 0) {
  const pageSize = 16;
  const page = ids.slice(offset, offset + pageSize);
  const remaining = ids.length - offset - page.length;
  return page.map((id) => deps.renderStoredPlayerButton(id, state)).join("") +
    (remaining ? `<button type="button" data-scouting-list-more="${offset + page.length}">Show ${Math.min(pageSize, remaining)} more</button>` : "");
}

export function renderScoutingListsWorkspace(deps = {}) {
  const state = deps.ensureState();
  const canEdit = deps.canEdit();
  const favoriteRecordIds = deps.normalizeRecordIds(state.favoriteRecordIds);
  const lists = Array.isArray(state.lists) ? state.lists : [];
  const escapeHtml = deps.escapeHtml;
  return `
    <section class="scouting-lists-panel">
      <header class="scouting-section-head">
        <div>
          <h2>Lists</h2>
        </div>
        ${canEdit ? `
          <details class="scouting-list-create">
            <summary class="scouting-secondary-button">New list</summary>
            <form class="scouting-list-form" data-scouting-list-form>
              <label for="scouting-new-list-name">List name</label>
              <input id="scouting-new-list-name" name="name" placeholder="e.g. Summer shortlist" required />
              <button type="submit" class="scouting-primary-button">Create list</button>
            </form>
          </details>
        ` : ""}
      </header>
      <div class="scouting-list-grid">
        <article class="scouting-list-card is-featured">
          <div class="scouting-list-card-head">
            <div><h3>Favorites</h3>${favoriteRecordIds.length ? `<p class="placeholder-tag">${favoriteRecordIds.length} ${favoriteRecordIds.length === 1 ? "player" : "players"}</p>` : ""}</div>
          </div>
          <div class="scouting-list-players">
            ${
              favoriteRecordIds.length
                ? renderListPage(favoriteRecordIds, state, deps)
                : `<p class="scouting-list-empty">No favorite players</p>`
            }
          </div>
        </article>
        ${lists
          .map((list) => {
            const recordIds = deps.normalizeRecordIds(list.recordIds);
            return `
              <article class="scouting-list-card" data-scouting-list-id="${escapeHtml(list.id)}">
                <div class="scouting-list-card-head">
                  <div>
                    <h3>${escapeHtml(list.name)}</h3>
                    ${recordIds.length ? `<p class="placeholder-tag">${recordIds.length} ${recordIds.length === 1 ? "player" : "players"}</p>` : ""}
                  </div>
                  ${
                    canEdit
                      ? `
                        <details class="scouting-list-menu">
                          <summary aria-label="List actions for ${escapeHtml(list.name)}">...</summary>
                          <div>
                            <button type="button" data-delete-scouting-list="${escapeHtml(list.id)}">Delete list</button>
                          </div>
                        </details>
                      `
                      : ""
                  }
                </div>
                <div class="scouting-list-players">
                  ${
                    recordIds.length
                      ? renderListPage(recordIds, state, deps)
                      : `<p class="scouting-list-empty">No players saved</p>`
                  }
                </div>
              </article>
            `;
          })
          .join("")}
      </div>
  </section>
  `;
}

export function handleScoutingListsClick(event, deps = {}) {
  const target = event.target;
  const more = target.closest("[data-scouting-list-more]");
  if (more) {
    event.preventDefault();
    const state = deps.ensureState();
    const listId = more.closest(".scouting-list-card").dataset.scoutingListId;
    const ids = listId === undefined ? state.favoriteRecordIds : state.lists.find((list) => list.id === listId)?.recordIds;
    const offset = Number(more.dataset.scoutingListMore);
    more.insertAdjacentHTML("afterend", renderListPage(deps.normalizeRecordIds(ids), state, deps, offset));
    const next = more.nextElementSibling?.querySelector("button");
    more.remove();
    next?.focus();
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

export function handleScoutingListsSubmit(event, deps = {}) {
  const listForm = event.target.closest("[data-scouting-list-form]");
  if (!listForm) {
    return false;
  }
  event.preventDefault();
  deps.createList(new FormData(listForm).get("name"));
  return true;
}
