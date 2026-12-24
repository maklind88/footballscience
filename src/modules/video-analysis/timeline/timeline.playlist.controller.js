import { escapeHtml } from "../components/renderHelpers.js";
import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { activeAnalysisTimeline } from "../domain/timelineWorkspace.model.js";
import { renderClipReview } from "./timeline.clip-review.js";
import { chooseReviewDestination, reviewSaveDraft } from "./timeline.playlist-destination.js";

const snapshot = (review, playlist) => JSON.stringify({
  key: playlist.key, label: playlist.label.trim(), clipIds: review.entries.map(entry => entry.clip.id),
  edits: review.entries.map(entry => entry.clip.playlistEdits || {}),
});

export function createReviewPlaylist(review, row, state) {
  const playlist = {
    key: row?.query.playlistKey || globalThis.crypto.randomUUID(), rowId: row?.id || "",
    label: row?.label || review.title, revision: activeAnalysisTimeline(state.timelineWorkspace)?.revision || 0,
    saved: Boolean(row), pending: false, error: "",
  };
  playlist.baseline = snapshot(review, playlist);
  return playlist;
}

export const reviewPlaylistDirty = (review, playlist) => review.hasDrafts() || snapshot(review, playlist) !== playlist.baseline;

const saveStatus = (review, playlist) => playlist.pending ? "Saving..."
  : reviewPlaylistDirty(review, playlist) ? "Unsaved" : playlist.saved ? "Saved" : "Not saved";

const playlistTitle = (review, playlist) => `${playlist.label.trim() || "Untitled playlist"}${review.entries.length > 1 ? ` (${review.entries.length})` : ""}`;

export function updateReviewPlaylistStatus(dialog, review, playlist) {
  const heading = dialog.querySelector("[data-playlist-title]");
  if (heading) heading.textContent = playlistTitle(review, playlist);
  const status = dialog.querySelector("[data-playlist-status]");
  if (status) {
    status.textContent = saveStatus(review, playlist);
    status.classList.toggle("is-unsaved", reviewPlaylistDirty(review, playlist));
  }
  const present = dialog.querySelector("[data-playlist-present]");
  if (present) {
    present.disabled = playlist.pending || reviewPlaylistDirty(review, playlist);
    present.title = present.disabled ? "Save the playlist before presenting" : "Present";
  }
}

export function renderReviewPlaylistIdentity(review, playlist, canEdit, presenting = false) {
  const title = escapeHtml(presenting ? playlist.label.trim() || "Untitled playlist" : playlistTitle(review, playlist));
  const kind = presenting ? "Presentation" : playlist.saved ? "Playlist" : review.entries.length > 1 ? "Clip selection" : "Clip";
  return `
    <div class="video-analysis-clip-review__identity-meta">
      <span>${kind}</span>
      ${!presenting && (playlist.saved || review.entries.length > 1) ? `<span>${review.entries.length} ${review.entries.length === 1 ? "clip" : "clips"}</span>` : ""}
      ${presenting ? "" : `<span class="video-analysis-clip-review__save-status${reviewPlaylistDirty(review, playlist) ? " is-unsaved" : ""}" role="status" data-playlist-status>${saveStatus(review, playlist)}</span>`}
    </div>
    <h2 id="video-analysis-clip-editor-title"${presenting ? "" : ' data-playlist-title class="video-analysis-clip-review__sr-only"'}>${title}</h2>
    ${presenting ? "" : `<div class="video-analysis-clip-review__name">
      <input type="text" id="video-analysis-review-name" data-playlist-name aria-label="Playlist name" maxlength="120" value="${escapeHtml(playlist.label)}" ${!canEdit || playlist.pending ? "disabled" : ""}>
      ${canEdit ? `<label for="video-analysis-review-name" title="Rename playlist">${playerHeaderIcon("pencil")}</label>` : ""}
    </div>`}`;
}

export function renderReviewPlaylistTools(review, playlist, canEdit, presenting = false) {
  if (presenting) return `<button type="button" data-playlist-end-presentation>${playerHeaderIcon("minimize")} Exit presentation</button>`;
  const saveLabel = playlist.saved ? "Save playlist" : "Add to playlist";
  return `
    ${canEdit ? `<button type="button" class="video-analysis-review-playlist__icon" data-playlist-copy aria-label="Copy playlist" title="Copy playlist" ${playlist.pending ? "disabled" : ""}>${playerHeaderIcon("copy")}</button>
    <button type="button"${playlist.saved ? ' class="video-analysis-review-playlist__icon"' : ' aria-haspopup="dialog"'} data-playlist-save aria-label="${saveLabel}" title="${saveLabel}" ${playlist.pending || !review.entries.length ? "disabled" : ""}>${playlist.saved ? playerHeaderIcon("save") : `${playerHeaderIcon("plus")} Add to playlist`}</button>` : ""}
    ${playlist.saved ? `<button type="button" data-playlist-present ${playlist.pending || reviewPlaylistDirty(review, playlist) ? 'disabled title="Save the playlist before presenting"' : ""}>${playerHeaderIcon("play")} Present</button>` : ""}`;
}

export function renderReviewPlaylist(review, playlist, activeId) {
  return `<section class="video-analysis-review-playlist" data-review-playlist aria-label="Playlist clips">
    ${renderClipReview(review, activeId)}
    <p class="video-analysis-clip-editor__error" role="alert" ${playlist.error ? "" : "hidden"}>${escapeHtml(playlist.error)}</p>
  </section>`;
}

export function bindReviewPlaylist({ dialog, review, playlist, getState, save, applyDrafts, busy, presenting, refresh, setPending, pause, refreshClip }) {
  let dragId = "";
  let suppressClick = false;
  const item = target => target?.closest?.("[data-clip-review-select]");
  const move = (id, targetId, after) => {
    if (busy() || presenting() || !getState().canEdit || !review.move(id, targetId, after)) return;
    refresh();
    const button = [...dialog.querySelectorAll("[data-clip-review-select]")].find(element => element.dataset.clipReviewSelect === id);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  dialog.addEventListener("dragstart", event => {
    const button = item(event.target);
    if (!button) return;
    if (busy() || presenting() || !getState().canEdit) { event.preventDefault(); return; }
    dragId = button.dataset.clipReviewSelect;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", dragId);
  });
  dialog.addEventListener("dragover", event => {
    const button = item(event.target);
    if (!dragId || !button || busy()) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    dialog.querySelectorAll("[data-playlist-drop]").forEach(element => element.removeAttribute("data-playlist-drop"));
    const bounds = button.getBoundingClientRect();
    button.dataset.playlistDrop = event.clientX > bounds.x + bounds.width / 2 ? "after" : "before";
    const list = button.closest("ol");
    const rect = list.getBoundingClientRect();
    if (event.clientX > rect.right - 40) list.scrollLeft += 24;
    if (event.clientX < rect.left + 40) list.scrollLeft -= 24;
  });
  dialog.addEventListener("drop", event => {
    const button = item(event.target);
    if (!dragId || !button) return;
    event.preventDefault();
    const id = dragId;
    dragId = "";
    suppressClick = true;
    move(id, button.dataset.clipReviewSelect, button.dataset.playlistDrop === "after");
  });
  dialog.addEventListener("dragend", () => {
    dragId = "";
    dialog.querySelectorAll("[data-playlist-drop]").forEach(element => element.removeAttribute("data-playlist-drop"));
  });
  dialog.addEventListener("pointerdown", () => { suppressClick = false; }, true);
  dialog.addEventListener("keydown", event => {
    const button = item(event.target);
    if (!button || !event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const id = button.dataset.clipReviewSelect;
    const index = review.entries.findIndex(entry => entry.clip.id === id);
    const after = event.key === "ArrowRight";
    move(id, review.entries[index + (after ? 1 : -1)]?.clip.id, after);
  });
  dialog.addEventListener("input", event => {
    if (!event.target.matches("[data-playlist-name]") || busy()) return;
    playlist.label = event.target.value;
    updateReviewPlaylistStatus(dialog, review, playlist);
  });
  dialog.addEventListener("click", async event => {
    if (suppressClick && item(event.target)) { event.stopImmediatePropagation(); suppressClick = false; return; }
    if (busy() || !getState().canEdit) return;
    if (event.target.closest("[data-playlist-copy]")) {
      playlist.key = globalThis.crypto.randomUUID();
      playlist.rowId = "";
      playlist.saved = false;
      playlist.label = `${playlist.label.trim()} copy`.slice(0, 120);
      playlist.error = "";
      refresh();
      const input = dialog.querySelector("[data-playlist-name]");
      input.focus(); input.select();
    }
    if (event.target.closest("[data-playlist-save]")) await persist();
  }, true);

  async function persist() {
    if (playlist.pending || busy() || !getState().canEdit) return false;
    let destination;
    if (!playlist.saved) {
      pause();
      const choice = await chooseReviewDestination({ dialog, review, playlist, getState });
      if (!choice || busy() || !getState().canEdit) return false;
      destination = choice.entry;
      if (!destination) playlist.label = choice.title;
    }
    let saved = false;
    try {
      applyDrafts();
      playlist.pending = true;
      playlist.error = "";
      setPending(true);
      refresh();
      const { draft, entries } = reviewSaveDraft(getState(), review, playlist, destination);
      const result = await save(draft);
      if (destination) {
        review.entries.splice(0, review.entries.length, ...entries);
        review.title = result.row.label;
        dialog.classList.toggle("is-row-review", entries.length > 1);
      }
      playlist.key = draft.key;
      playlist.timelineId = result.timelineId;
      playlist.rowId = result.row.id;
      playlist.revision = result.revision;
      playlist.label = result.row.label;
      playlist.saved = true;
      playlist.baseline = snapshot(review, playlist);
      saved = true;
    } catch (error) {
      playlist.error = error.message || "Could not save playlist. Your changes are still here.";
    }
    finally {
      playlist.pending = false;
      setPending(false);
      if (dialog.isConnected) {
        if (saved && destination) refreshClip();
        else refresh();
        dialog.querySelector("[data-playlist-save]")?.focus();
      }
    }
    return saved;
  }
  return persist;
}
