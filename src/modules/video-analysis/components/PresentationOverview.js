import { canDeletePlaylist, filteredPlaylistLibrary, playlistLibraryEntries } from "../services/playlistLibraryService.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { escapeHtml } from "./renderHelpers.js";

function dateLabel(value) {
  const date = new Date(value || "");
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function renderPlaylist(item, state) {
  const title = escapeHtml(item.title);
  const key = escapeHtml(item.key);
  const attributes = item.kind !== "presentation" ? `data-playlist-library-open="${key}"`
    : `data-video-analysis-presentation-open="${escapeHtml(item.presentation.id || "")}"`;
  const playAttributes = item.kind !== "presentation" ? attributes
    : `data-video-analysis-presentation-present="${escapeHtml(item.presentation.id || "")}"`;
  const busy = state.playlistLibrary?.openingKey ? "disabled" : "";
  const count = item.clipCount == null ? "" : `${item.clipCount} ${item.clipCount === 1 ? "clip" : "clips"}`;
  const updated = item.draft ? "Not saved" : dateLabel(state.playlistLibrary?.inboxOnly ? item.share?.sharedAt : item.updatedAt);
  const remove = item.draft ? "Discard draft" : "Delete playlist";
  return `<li class="video-analysis-playlist-library__row" data-playlist-library-item="${key}">
    <button type="button" class="video-analysis-playlist-library__title" title="Open ${title}" ${attributes} ${busy}>
      <strong>${title}</strong>${item.matchTitle ? `<span>${escapeHtml(item.matchTitle)}</span>` : ""}
      ${item.share ? `<span class="fs-playlist-from">Shared by ${escapeHtml(item.share.sharedBy)}</span>` : ""}
    </button>
    <div class="video-analysis-playlist-library__metadata">
      <span class="video-analysis-playlist-library__count">${count}</span>
      <span class="video-analysis-playlist-library__date">${escapeHtml(updated)}</span>
    </div>
    <div class="video-analysis-playlist-library__actions">
      <button type="button" class="video-analysis-playlist-library__play" ${playAttributes} title="Play ${title}" aria-label="Play ${title}" ${busy}>${playerHeaderIcon("play")}</button>
      ${!item.draft && item.kind !== "review" && state.canEdit ? `<button type="button" data-playlist-share="${key}" title="Share ${title}" aria-label="Share ${title}" aria-haspopup="dialog" ${busy}>${playerHeaderIcon("share2")}</button>` : ""}
      ${canDeletePlaylist(state, item) ? `<button type="button" data-playlist-delete="${key}" title="${remove}" aria-label="${remove}: ${title}" aria-haspopup="dialog" ${busy || (state.playlistLibrary?.status === "loading" ? "disabled" : "")}>${playerHeaderIcon("trash2")}</button>` : ""}
    </div>
  </li>`;
}

export function renderPresentationOverview(state = {}) {
  const library = state.playlistLibrary || {};
  const all = playlistLibraryEntries(state);
  const received = all.filter(item => item.share).length;
  const entries = filteredPlaylistLibrary(state, all);
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const page = Math.max(0, Math.min(Number(state.presentation?.libraryPage) || 0, totalPages - 1));
  const sort = state.presentation?.librarySort || "updated";
  const search = String(state.presentation?.librarySearch || "");
  const total = library.inboxOnly ? received : all.length;
  const counter = search.trim() ? `${entries.length} of ${total} playlists` : `${total} ${total === 1 ? "playlist" : "playlists"}`;
  return `<section class="video-analysis-playlist-library" aria-label="Playlist library">
    <header>
      <div>
        <h2>${library.sharedKey ? "Shared playlist" : "Playlists"}</h2>
        ${library.sharedKey ? "" : `<p class="video-analysis-playlist-library__summary">${counter}</p>`}
      </div>
      <button type="button" class="video-analysis-playlist-library__new" data-video-analysis-presentation-new ${state.canEdit ? "" : "disabled"}>
        ${playerHeaderIcon("plus")}<span>New playlist</span>
      </button>
    </header>
    ${library.sharedKey ? '<div><button type="button" data-playlist-show-all>All playlists</button></div>' : `<div class="video-analysis-playlist-library__toolbar">
      <label class="video-analysis-playlist-library__search">
        ${playerHeaderIcon("search")}
        <input type="search" aria-label="Search playlists" placeholder="Search playlists" data-video-analysis-presentation-library-search value="${escapeHtml(search)}">
      </label>
      <label class="video-analysis-playlist-library__sort">
        <select aria-label="Sort playlists" data-playlist-library-sort>
          ${[["updated", library.inboxOnly ? "Last shared" : "Last updated"], ["name", "Name"], ["clips", "Clip count"]].map(([value, label]) => `<option value="${value}" ${sort === value ? "selected" : ""}>${label}</option>`).join("")}
        </select>
        ${playerHeaderIcon("chevronDown")}
      </label>
      ${received || library.inboxOnly ? `<button type="button" data-playlist-inbox aria-pressed="${Boolean(library.inboxOnly)}">Shared with me (${received})</button>` : ""}
    </div>`}
    ${library.inboxError ? `<p role="alert">${escapeHtml(library.inboxError)} <button type="button" data-playlist-library-retry>Retry</button></p>` : ""}
    ${library.status === "loading" ? '<p role="status">Loading playlists...</p>' : ""}
    ${library.error ? `<p role="alert">${escapeHtml(library.error)} <button type="button" data-playlist-library-retry>Retry</button></p>` : ""}
    ${entries.length ? `<div class="video-analysis-playlist-library__entries">
      <div class="video-analysis-playlist-library__columns" aria-hidden="true">
        <span>Playlist</span><span>Clips</span><span>${library.inboxOnly ? "Shared" : "Updated"}</span>
      </div>
      <ul class="video-analysis-playlist-library__list" aria-label="Saved playlists">
        ${entries.slice(page * pageSize, (page + 1) * pageSize).map(item => renderPlaylist(item, state)).join("")}
      </ul>
    </div>` : ""}
    ${!entries.length && library.status !== "loading" && !library.error
      ? `<p class="video-analysis-playlist-library__empty">${library.sharedKey ? "This playlist is unavailable for this team." : search.trim() && total ? "No matching playlists" : "No playlists yet"}</p>` : ""}
    ${totalPages > 1 ? `<nav class="video-analysis-playlist-library__pages" aria-label="Playlist pages">
      <span>${page * pageSize + 1}&ndash;${Math.min((page + 1) * pageSize, entries.length)} of ${entries.length}</span>
      <button type="button" data-playlist-library-page="${page - 1}" aria-label="Previous page" ${page ? "" : "disabled"}>${playerHeaderIcon("chevronLeft")}</button>
      <button type="button" data-playlist-library-page="${page + 1}" aria-label="Next page" ${page + 1 < totalPages ? "" : "disabled"}>${playerHeaderIcon("chevronRight")}</button>
    </nav>` : ""}
  </section>`;
}
