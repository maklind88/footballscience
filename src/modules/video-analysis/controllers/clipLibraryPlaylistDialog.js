import { clipPlaylistDestinations, saveClipDestination } from "../services/clipPlaylistDestination.js";

export function openClipLibraryPlaylistDialog({ trigger, clip, run, library, isCurrent }) {
  return openPlaylistDestinationDialog({
    trigger, label: trigger.dataset.clipLabel, isCurrent,
    async loadEntries() {
      await library.load();
      const state = run.store.getState();
      return state.playlistLibrary?.status === "ready" ? clipPlaylistDestinations(state, clip) : null;
    },
    onSave: ({ entry, title }) => saveClipDestination({ run, clip, entry, title, isCurrent }),
    onClose() {
      const buttons = trigger.ownerDocument.querySelectorAll("[data-clip-library-add]");
      Array.from(buttons).find(button => button.dataset.clipLibraryAdd === clip.id)?.focus({ preventScroll: true });
    },
  });
}

export function openPlaylistDestinationDialog({
  trigger, label, initialName = "", clipCount = 1, loadEntries, onSave, onClose, isCurrent,
}) {
  const doc = trigger.ownerDocument;
  if (doc.querySelector(".video-analysis-playlist-destination[open]")) return false;
  const owner = trigger.closest("dialog");
  const dialog = doc.createElement("dialog");
  dialog.className = "video-analysis-save-filter-dialog video-analysis-playlist-destination";
  dialog.setAttribute("aria-labelledby", "playlist-destination-title");
  dialog.innerHTML = `
    <form>
      <header><h2 id="playlist-destination-title">Add to playlist</h2><p></p></header>
      <div class="video-analysis-save-filter-dialog__body">
        <div role="group" aria-label="Destination">
          <button type="button" data-existing>Existing playlist</button>
          <button type="button" data-create>New playlist</button>
        </div>
        <label>Playlist<select name="playlist" required></select></label>
        <label hidden>Playlist name<input name="playlistName" required maxlength="120" autocomplete="off"></label>
        <small role="status" hidden></small>
        <p role="alert" hidden></p>
        <button type="button" data-retry hidden>Retry</button>
      </div>
      <footer><button type="button" data-cancel>Cancel</button><button type="submit">Add clip</button></footer>
    </form>`;
  dialog.querySelector("header p").textContent = label;
  const form = dialog.querySelector("form");
  const select = form.elements.playlist;
  const name = form.elements.playlistName;
  name.value = initialName.slice(0, name.maxLength);
  const existing = form.querySelector("[data-existing]");
  const create = form.querySelector("[data-create]");
  const retry = form.querySelector("[data-retry]");
  const cancel = form.querySelector("[data-cancel]");
  const submit = form.querySelector('[type="submit"]');
  const error = form.querySelector('[role="alert"]');
  const notice = form.querySelector('[role="status"]');
  let entries = [];
  let creating = false;
  let loading = true;
  let saving = false;
  let loadError = "";

  function update(message = "") {
    existing.setAttribute("aria-pressed", String(!creating));
    create.setAttribute("aria-pressed", String(creating));
    existing.disabled = create.disabled = saving || loading;
    select.parentElement.hidden = creating;
    select.disabled = creating || loading || saving || !entries.length;
    name.parentElement.hidden = !creating;
    name.disabled = !creating || saving;
    cancel.disabled = saving;
    const selected = creating ? null : entries.find(entry => entry.key === select.value);
    const count = selected?.addCount ?? clipCount;
    notice.hidden = count >= clipCount;
    notice.textContent = notice.hidden ? "" : `${clipCount - count} already in this playlist`;
    const amount = clipCount === 1 ? "clip" : `${count} ${count === 1 ? "clip" : "clips"}`;
    submit.disabled = saving || loading || !(creating ? name.value.trim() : selected && !selected.unavailable);
    submit.textContent = saving ? "Saving..." : `${creating ? "Create & add" : "Add"} ${amount}`;
    retry.hidden = creating || !loadError;
    error.textContent = message || (creating ? "" : loadError);
    error.hidden = !error.textContent;
  }

  function switchMode(toNew) {
    creating = toNew;
    update();
    (creating ? name : select).focus();
    if (creating) name.select();
  }

  async function load() {
    loading = true;
    loadError = "";
    select.replaceChildren(new Option("Loading playlists...", ""));
    update();
    const results = await loadEntries().catch(() => null);
    if (!dialog.open) return;
    if (!isCurrent()) return dialog.close();
    loading = false;
    if (!results) {
      loadError = "Could not load playlists.";
      select.replaceChildren(new Option("Playlists unavailable", ""));
      update();
      return;
    }
    entries = results;
    select.replaceChildren(new Option(entries.length ? "Choose playlist" : "No saved playlists", ""));
    for (const entry of entries) {
      const count = entry.clipCount == null ? "" : `${entry.clipCount} ${entry.clipCount === 1 ? "clip" : "clips"}`;
      const detail = entry.kind === "timeline" ? entry.matchTitle : "Presentation";
      const option = new Option([entry.title, detail, entry.unavailable || count].filter(Boolean).join(" \u00b7 "), entry.key);
      option.disabled = Boolean(entry.unavailable);
      select.add(option);
    }
    switchMode(!entries.some(entry => !entry.unavailable));
  }

  retry.addEventListener("click", load);
  existing.addEventListener("click", () => switchMode(false));
  create.addEventListener("click", () => switchMode(true));
  form.addEventListener("input", () => update());
  cancel.addEventListener("click", () => dialog.close());
  const dismiss = () => dialog.close();
  owner?.addEventListener("close", dismiss);
  dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    owner?.removeEventListener("close", dismiss);
    dialog.remove();
    onClose();
  }, { once: true });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!isCurrent()) return dialog.close();
    const entry = creating ? null : entries.find(value => value.key === select.value);
    if (!creating && (!entry || entry.unavailable)) return;
    saving = true;
    update();
    try {
      await onSave({ entry, title: creating ? name.value.trim() : "" });
      dialog.close();
    } catch (err) {
      saving = false;
      update(err.message || "Could not save the clip.");
    }
  });
  doc.body.append(dialog);
  dialog.showModal();
  load();
  return true;
}
