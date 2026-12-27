import { listIcon } from "./scouting-list-icons.mjs";

const PAGE_SIZE = 16;
// Navigation belongs to the current workspace, never to shared scouting data.
const views = new WeakMap();

function getView(state) {
  let view = views.get(state);
  const lists = state.lists || [];
  if (!view || (view.id && !lists.some((list) => list.id === view.id))) {
    const initial = !state.favoriteRecordIds?.length && lists.find((list) => list.recordIds?.length);
    view = { id: initial?.id || "", query: "", limit: PAGE_SIZE };
    views.set(state, view);
  }
  return view;
}

function getSelection(state, deps) {
  const view = getView(state);
  const list = (state.lists || []).find((item) => item.id === view.id);
  const ids = deps.normalizeRecordIds(list ? list.recordIds : state.favoriteRecordIds);
  const suggested = Boolean(list && !ids.length && deps.canEdit() && state.favoriteRecordIds?.length);
  return {
    view, name: list?.name || "Favorites", count: ids.length, suggested,
    ids: suggested ? deps.normalizeRecordIds(state.favoriteRecordIds) : ids,
  };
}

function renderCollection(list, selected, canEdit, deps) {
  const { escapeHtml } = deps;
  const id = escapeHtml(list.id);
  const name = escapeHtml(list.name);
  const size = deps.normalizeRecordIds(list.recordIds).length;
  return `<article class="scouting-list-card${selected ? " is-current" : ""}">
    <button type="button" data-scouting-select-list="${id}" aria-pressed="${selected}" aria-controls="scouting-list-detail"
      aria-label="${name}" title="${name}">
      ${listIcon(id ? "list" : "star")}<span>${name}</span><small>${size}</small>
    </button>
    ${id && canEdit ? `<details class="scouting-list-menu" name="scouting-list-actions">
      <summary aria-label="List actions for ${name}" title="List actions for ${name}">${listIcon("ellipsis")}</summary>
      <div><button type="button" data-delete-scouting-list="${id}">Delete list</button></div>
    </details>` : ""}
  </article>`;
}

function renderSaveControl(id, name, selection, state, deps) {
  if (!deps.canEdit()) return "";
  const { escapeHtml } = deps;
  if (selection.suggested) {
    const label = escapeHtml(`Add ${name} to ${selection.name}`);
    return `<button type="button" class="scouting-list-save" data-scouting-copy-player="${escapeHtml(id)}"
      data-list-destination="${escapeHtml(selection.view.id)}" aria-label="${label}" title="${label}">${listIcon("plus")}</button>`;
  }
  if (!state.lists?.some((item) => item.id !== selection.view.id)) return "";
  const label = escapeHtml(`Add ${name} to list`);
  return `<details class="scouting-list-menu scouting-list-save-menu" name="scouting-list-actions">
    <summary data-scouting-list-destinations="${escapeHtml(id)}" aria-label="${label}" title="${label}">${listIcon("list-plus")}</summary>
    <div></div>
  </details>`;
}

function renderPlayer(id, player, selection, state, deps) {
  const { escapeHtml } = deps;
  const { name, position, club, season, avatar } = player;
  return `<div class="scouting-list-player-row">
    <button type="button" class="scouting-list-profile" data-open-scouting-record="${escapeHtml(id)}">
      <span class="scouting-list-identity">${avatar}<strong>${escapeHtml(name)}</strong></span>
      <span class="scouting-list-position">${escapeHtml(position || "–")}</span>
      <span class="scouting-list-club">${escapeHtml(club || "–")}</span>
      <span class="scouting-list-season">${escapeHtml(season || "–")}</span>
    </button>
    <div class="scouting-list-actions">
      ${renderSaveControl(id, name, selection, state, deps)}
      ${deps.renderComparePick(id, name, true, state)}
    </div>
  </div>`;
}

const fold = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function renderRows(selection, state, deps, offset = 0) {
  const { view, ids } = selection;
  if (!ids.length) return `<p class="scouting-list-empty">${view.id ? "No players saved" : "No favorite players"}</p>`;
  const read = deps.createListReader(state);
  const query = fold(view.query);
  const tokens = query.split(/\s+/);
  const matches = !query ? ids : ids.filter((id) => {
    const { name, club, position, league, season } = read(id, false);
    const text = fold([name, club, position, league, season].join(" "));
    return tokens.every((term) => text.includes(term));
  });
  if (!matches.length) return '<p class="scouting-list-empty" role="status">No matching players</p>';
  const page = matches.slice(offset, view.limit);
  const remaining = matches.length - view.limit;
  return `${!offset && query ? `<p class="scouting-list-match" role="status">${matches.length} of ${ids.length}</p>` : ""}
    ${!offset ? `<div class="scouting-list-columns" aria-hidden="true">
      <span>Player</span><span>Position</span><span>Club</span><span>Season</span>
    </div>` : ""}
    ${page.map((id) => renderPlayer(id, read(id, true), selection, state, deps)).join("")}
    ${remaining > 0 ? `<button type="button" data-scouting-list-more="${view.limit}">Show ${Math.min(PAGE_SIZE, remaining)} more</button>` : ""}`;
}

export function renderScoutingListsWorkspace(deps = {}) {
  const state = deps.ensureState();
  const canEdit = deps.canEdit();
  const selection = getSelection(state, deps);
  const { view, count, name, ids, suggested } = selection;
  const compared = (state.comparisonLab?.playerIds || []).filter((id) => id && (suggested || !ids.includes(id)));
  const favorites = { id: "", name: "Favorites", recordIds: state.favoriteRecordIds };
  return `<section class="scouting-lists-panel">
    <div class="scouting-list-library">
      <header class="scouting-section-head">
        <h2>Lists</h2>
        ${canEdit ? `<details class="scouting-list-create" name="scouting-list-actions">
          <summary>${listIcon("plus")}New list</summary>
          <form class="scouting-list-form" data-scouting-list-form>
            <label for="scouting-new-list-name">List name</label>
            <input id="scouting-new-list-name" name="name" placeholder="Summer shortlist" maxlength="80" required pattern=".*\\S.*" />
            <button type="submit" class="scouting-primary-button">Create list</button>
          </form>
        </details>` : ""}
      </header>
      <nav class="scouting-list-grid" aria-label="Player lists">
        ${[favorites, ...(state.lists || [])].map((list) => renderCollection(list, list.id === view.id, canEdit, deps)).join("")}
      </nav>
    </div>
    <section id="scouting-list-detail" aria-labelledby="scouting-list-heading" data-scouting-list-id="${deps.escapeHtml(view.id)}">
      <header class="scouting-list-detail-head">
        <div><h3 id="scouting-list-heading" tabindex="-1">${deps.escapeHtml(name)}</h3>
          <span>${count} ${count === 1 ? "player" : "players"}</span></div>
        ${ids.length > 1 || view.query ? `<label class="scouting-list-search">${listIcon("search")}
          <input type="search" aria-label="Search saved players" data-scouting-list-search
            value="${deps.escapeHtml(view.query)}" maxlength="100" placeholder="Search players or clubs" />
        </label>` : ""}
      </header>
      ${canEdit && view.id && compared.length ? `<button type="button" class="scouting-flow-link" data-add-compared="${deps.escapeHtml(view.id)}">${listIcon("list-plus")}Add ${compared.length} from Compare</button>` : ""}
      ${suggested ? '<h4 class="scouting-list-suggestions">Add from Favorites</h4>' : ""}
      <div class="scouting-list-players">${renderRows(selection, state, deps)}</div>
      <div role="status" class="scouting-sr-only" data-scouting-list-status></div>
    </section>
  </section>`;
}

export function handleScoutingListsInput(event, deps) {
  const input = event.target.closest("[data-scouting-list-search]");
  if (!input) return false;
  const state = deps.ensureState();
  const selection = getSelection(state, deps);
  selection.view.query = input.value;
  selection.view.limit = PAGE_SIZE;
  input.closest("#scouting-list-detail").querySelector(".scouting-list-players").innerHTML = renderRows(selection, state, deps);
  return true;
}

function selectList(id, deps) {
  const state = deps.ensureState();
  if (id && !state.lists.some((list) => list.id === id)) return;
  views.set(state, { id, query: "", limit: PAGE_SIZE });
  deps.renderActiveTabSurfaceOrWorkspace({ preserveFocus: false });
  const current = deps.getWorkspaceRoot().querySelector('[data-scouting-select-list][aria-pressed="true"]');
  current?.focus({ preventScroll: true });
  current?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function showDestinations(summary, deps) {
  const state = deps.ensureState();
  const { escapeHtml } = deps;
  const id = summary.dataset.scoutingListDestinations;
  const current = getView(state).id;
  const rect = summary.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom;
  summary.parentElement.classList.toggle("opens-above", below < 280 && rect.top > below);
  summary.nextElementSibling.innerHTML = state.lists.filter((list) => list.id !== current).map((list) => {
    const saved = list.recordIds.includes(id);
    return `<button type="button" data-scouting-copy-player="${escapeHtml(id)}" data-list-destination="${escapeHtml(list.id)}"
      ${saved ? 'disabled' : ""}>${listIcon(saved ? "check" : "list")}<span>${escapeHtml(list.name)}</span>
      ${saved ? '<span class="scouting-sr-only">Already saved</span>' : ""}</button>`;
  }).join("");
}

function copyToList(trigger, deps) {
  const state = deps.ensureState();
  const id = trigger.dataset.scoutingCopyPlayer;
  const list = state.lists.find((item) => item.id === trigger.dataset.listDestination);
  const selection = getSelection(state, deps);
  if (!deps.canEdit() || !list || !selection.ids.includes(id) || list.recordIds.includes(id)) return;
  if (selection.suggested) {
    selection.view.query = "";
    selection.view.limit = PAGE_SIZE;
  }
  const result = deps.addRecordToList(id, list.id);
  if (!result?.changed) return;
  const root = deps.getWorkspaceRoot();
  const row = Array.from(root.querySelectorAll(".scouting-list-player-row"))
    .find((item) => item.querySelector("[data-open-scouting-record]")?.dataset.openScoutingRecord === id);
  const save = row?.querySelector("[data-scouting-list-destinations]");
  if (save) {
    save.innerHTML = listIcon("check");
    save.title = `Added to ${list.name}`;
    save.classList.add("is-saved");
  }
  (save || row?.querySelector("[data-open-scouting-record]"))?.focus({ preventScroll: true });
  const status = root.querySelector("[data-scouting-list-status]");
  if (status) status.textContent = `Added to ${list.name}`;
}

export function handleScoutingListsClick(event, deps = {}) {
  const target = event.target;
  const batch = target.closest("[data-add-compared]");
  if (batch) {
    const result = deps.addComparedPlayers(batch.dataset.addCompared);
    if (result.changed) {
      const root = deps.getWorkspaceRoot();
      root.querySelector("#scouting-list-heading")?.focus({ preventScroll: true });
      const status = root.querySelector("[data-scouting-list-status]");
      if (status) status.textContent = `Added ${result.count} from Compare`;
    }
    return true;
  }
  const choice = target.closest("[data-scouting-select-list]");
  if (choice) {
    if (choice.getAttribute("aria-pressed") !== "true") selectList(choice.dataset.scoutingSelectList, deps);
    return true;
  }
  const destinations = target.closest("[data-scouting-list-destinations]");
  if (destinations) {
    if (!destinations.parentElement.open) showDestinations(destinations, deps);
    return true;
  }
  const copy = target.closest("[data-scouting-copy-player]");
  if (copy) {
    event.preventDefault();
    copyToList(copy, deps);
    return true;
  }
  const more = target.closest("[data-scouting-list-more]");
  if (more) {
    event.preventDefault();
    const state = deps.ensureState();
    const selection = getSelection(state, deps);
    const offset = Number(more.dataset.scoutingListMore);
    selection.view.limit = offset + PAGE_SIZE;
    more.insertAdjacentHTML("afterend", renderRows(selection, state, deps, offset));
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
  if (!listForm) return false;
  event.preventDefault();
  const result = deps.createList(new FormData(listForm).get("name"));
  if (result?.changed) selectList(result.listId, deps);
  return true;
}
