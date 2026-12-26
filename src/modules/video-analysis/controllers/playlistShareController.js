import { renderPlaylistOrder, renderPlaylistShare } from "../components/PlaylistShare.js";
import { renderClipConfirmation, renderClipRecipients } from "../components/PlayerClipRecipients.js";
import { playlistLibraryEntries, playlistUrl } from "../services/playlistLibraryService.js";
import { bindPlaylistStaff } from "./playlistStaffController.js";
import { readSavedPlaylist } from "../services/savedPlaylistSource.js";
import { buildLocalVideoHandleIdentity } from "../services/localVideoSessionService.js";
import { playlistDeliveryBatch, playlistDeliverySources, preparePlaylistDelivery } from "../services/playlistDeliveryService.js";
import { canRenderPlayerClip, maximumUnitClipPlayers, playerUnitClipRecipients } from "../services/playerClipDeliveryService.js";
import { shouldLoadMetadata } from "../video-analysis.media-access.js";
import { createClipShareSource } from "./clipLibraryPlayerShare.js";

function notice(node, text) {
  node.textContent = text;
  node.hidden = !text;
}

function bindStaffLink(section, win, title, url) {
  const status = section.querySelector('[role="status"]');
  const input = section.querySelector("input[readonly]");
  input.onclick = () => input.select();
  section.querySelector("[data-copy]").onclick = async () => {
    try {
      await win.navigator.clipboard.writeText(url);
      notice(status, "Link copied.");
    } catch {
      input.hidden = false;
      input.select();
      notice(status, "Copy the selected link manually.");
    }
  };
  const share = section.querySelector("[data-native]");
  if (share) share.onclick = async () => {
    try { await win.navigator.share({ title, url }); }
    catch (error) { if (error.name !== "AbortError") notice(status, "Could not share. Copy the link instead."); }
  };
}

export function openPlaylistShare(run, trigger, canEdit) {
  const getState = () => run.store.getState();
  const entry = playlistLibraryEntries(getState()).find(item => item.key === trigger.dataset.playlistShare);
  if (!entry || entry.draft || entry.kind === "review" || !canEdit() || !shouldLoadMetadata(run.context, getState())) return;
  const doc = trigger.ownerDocument;
  const win = doc.defaultView;
  const url = playlistUrl(entry, win.location);
  const dialog = doc.createElement("dialog");
  dialog.className = "video-analysis-clip-editor video-analysis-player-clip-share fs-playlist-share";
  dialog.setAttribute("aria-labelledby", "fs-share-title");
  dialog.innerHTML = renderPlaylistShare(entry, url, Boolean(win.navigator.share));
  const find = key => dialog.querySelector(`[data-${key}]`);
  const next = find("next");
  const back = find("back");
  const status = find("players").querySelector('[role="status"]');
  const modes = dialog.querySelectorAll("[data-mode]");
  const file = dialog.querySelector('[type="file"]');
  const teamScope = () => {
    const { userId, organizationId, teamId } = buildLocalVideoHandleIdentity({}, run.context);
    return JSON.stringify([userId, organizationId, teamId]);
  };
  const openingScope = teamScope();
  const current = () => dialog.open && canEdit() && openingScope === teamScope();
  const sessions = new Map();
  const sources = new Map();
  let playlist, roster, batch, pendingFile;
  let loading = false, sending = false, reviewing = false;
  const selection = () => {
    const ids = new Set([...dialog.querySelectorAll('[name="unitPlayer"]:checked')].map(input => input.value));
    return roster.filter(player => ids.has(player.id));
  };
  bindStaffLink(find("staff"), win, entry.title, url);
  dialog.querySelector("form").onsubmit = event => event.preventDefault();
  find("dismiss").onclick = () => dialog.close();
  dialog.oncancel = event => { if (sending) event.preventDefault(); };
  dialog.onclose = () => {
    for (const { session } of sessions.values()) session.dispose();
    dialog.remove();
    const button = [...doc.querySelectorAll("[data-playlist-share]")].find(item => item.dataset.playlistShare === entry.key);
    button?.focus({ preventScroll: true });
  };

  function updateSelection() {
    const players = selection();
    find("player-clip-recipient-count").textContent = `${players.length} selected`;
    find("player-clip-selected-names").textContent = players.map(player => player.name).join(", ");
    next.disabled = loading || !players.length || players.length > maximumUnitClipPlayers || sources.size !== sessions.size;
  }

  async function checkSources() {
    sources.clear();
    find("sources").replaceChildren();
    for (const [key, item] of sessions) {
      const source = await item.session.read();
      if (!current()) return;
      if (canRenderPlayerClip(source.videoRef) && source.sourceId) {
        sources.set(key, source);
      } else {
        const title = item.clip.videoTitle || item.clip.matchTitle || "original video";
        if (!item.session.canReconnect() || canRenderPlayerClip(source.videoRef)) {
          throw new Error(`Open ${title} in FS Player to verify the original video.`);
        }
        const button = doc.createElement("button");
        button.type = "button";
        button.textContent = `Reconnect: ${title}`;
        button.onclick = () => {
          pendingFile = item.session;
          reconnect(() => item.session.pick(file, current));
        };
        find("sources").append(button);
      }
    }
    notice(status, sources.size === sessions.size ? "" : "Reconnect the original video before sharing.");
  }

  async function reconnect(connect) {
    if (loading || !current()) return;
    loading = true;
    next.disabled = true;
    try {
      await connect();
      await checkSources();
    } catch (error) { notice(status, error.message); }
    finally { loading = false; updateSelection(); }
  }
  file.onchange = () => {
    const selected = file.files?.[0];
    if (selected && pendingFile) reconnect(() => pendingFile.connect(selected, current));
  };

  async function loadPlayers() {
    if (loading || roster) return;
    loading = true;
    find("options").hidden = true;
    notice(status, "Checking saved clips…");
    try {
      playlist = await readSavedPlaylist(run, entry);
      if (!current()) return;
      const { title, items } = playlist;
      find("list-title").textContent = title;
      find("list-count").textContent = `${items.length} ${items.length === 1 ? "clip" : "clips"}`;
      const players = playerUnitClipRecipients(items[0].clip, getState().players);
      if (!players.length) throw new Error("No eligible squad players for this playlist.");
      const videos = playlistDeliverySources(items, players);
      for (const [key, clip] of videos) {
        const { sourceSession: session } = createClipShareSource({
          clip, trigger, repository: run.mediaProduction, getState, getContext: () => run.context,
        });
        sessions.set(key, { session, clip });
        await session.restore(current);
        if (!current()) return;
      }
      await checkSources();
      roster = players;
      find("recipients").innerHTML = renderClipRecipients(players, [], [], true);
      find("recipients").onchange = updateSelection;
      find("recipients").onclick = event => {
        const action = event.target.closest("[data-select-players]")?.dataset.selectPlayers;
        if (!action) return;
        dialog.querySelectorAll('[name="unitPlayer"]').forEach(input => { input.checked = action === "all"; });
        updateSelection();
      };
      find("options").hidden = false;
    } catch (error) {
      for (const { session } of sessions.values()) session.dispose();
      sessions.clear();
      notice(status, error.message || "Could not load this playlist.");
    } finally { loading = false; if (roster) updateSelection(); }
  }

  modes.forEach(button => {
    button.onclick = () => {
      const players = button.dataset.mode === "players";
      modes.forEach(item => item.setAttribute("aria-pressed", String(item === button)));
      find("staff").hidden = players;
      find("players").hidden = !players;
      if (players) loadPlayers();
    };
  });

  function review(active) {
    reviewing = active;
    find("clip-confirmation").hidden = !active;
    find("options").hidden = active;
    dialog.querySelector(".fs-share-mode").hidden = active;
    next.textContent = active ? "Send clips" : "Review";
    back.textContent = active ? "Back" : "Cancel";
    notice(status, "");
    back.focus();
  }

  back.onclick = () => {
    if (sending) {
      batch.pause();
      back.disabled = true;
      back.textContent = "Pausing…";
    } else if (reviewing && !batch) review(false);
    else dialog.close();
  };

  let plan;
  next.onclick = async () => {
    if (sending) return;
    if (!current()) {
      notice(status, "Team access changed. Reopen sharing.");
      next.disabled = true;
      return;
    }
    if (!reviewing) {
      const players = selection();
      const message = dialog.querySelector("textarea").value.trim();
      try {
        plan = preparePlaylistDelivery(playlist, sources, players, message);
        const time = `${plan.length} ${plan.length === 1 ? "clip" : "clips"} per player`;
        find("clip-confirmation").innerHTML = renderClipConfirmation({ selection: players, title: "Player App", message, time })
          + renderPlaylistOrder(plan);
        review(true);
      } catch (error) { notice(status, error.message); }
      return;
    }
    sending = true;
    next.disabled = find("dismiss").disabled = true;
    back.textContent = "Pause after clip";
    batch ||= playlistDeliveryBatch(plan, {
      win, repository: run.mediaProduction,
      canSend: ids => current() && ids.every(id => getState().players.some(player => player.id === id && player.eligibleForUnit === true)),
      onProgress: (index, total, stage) => {
        if (index === total) back.disabled = true;
        notice(status, `${index}/${total} · ${stage}`);
      },
    });
    try {
      await batch.send();
      const done = batch.confirmed === plan.length;
      notice(status, `${done ? "Shared" : "Paused after"} ${batch.confirmed} of ${plan.length} clips.`);
      next.hidden = done;
      next.disabled = done;
      next.textContent = "Resume";
      back.textContent = done ? "Done" : "Close";
    } catch (error) {
      notice(status, `${batch.confirmed} of ${plan.length} confirmed. ${error.message || "Could not share the next clip."}`);
      back.textContent = "Close";
      next.textContent = "Retry";
      next.disabled = false;
    } finally {
      sending = false;
      back.disabled = find("dismiss").disabled = false;
      back.focus();
    }
  };
  doc.body.append(dialog);
  dialog.showModal();
  bindPlaylistStaff({ dialog, entry, repository: run.presentations, current });
}
