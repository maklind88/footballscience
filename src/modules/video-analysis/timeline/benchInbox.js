import { playerHeaderIcon as icon } from "../components/playerHeaderIcons.js";
import { escapeHtml } from "../components/renderHelpers.js";
import { reviewClipLabel, formatClipSourceRange } from "./timeline.clip-review.js";
import { ownerLabel } from "./timeline.staff.js";

export function openBenchInbox(doc, run, active, openClip) {
  const state = () => run.store.getState();
  const viewer = state().staff?.viewerId;
  const source = { matchId:state().match?.id, videoId:state().video?.id };
  const current = () => active() && viewer === state().staff?.viewerId &&
    source.matchId === state().match?.id && source.videoId === state().video?.id;
  if (!viewer || !source.matchId || !source.videoId || !current()) return;
  const panel = doc.createElement("dialog");
  panel.className = "fs-bench fs-inbox";
  panel.setAttribute("aria-label", "Bench inbox");
  panel.innerHTML = `<header><strong>Bench inbox</strong>
    <button type="button" aria-label="Refresh inbox" title="Refresh inbox" data-refresh>${icon("refreshCw")}</button>
    <button type="button" aria-label="Close inbox" title="Close inbox" data-close>${icon("x")}</button></header>
    <div><small>All staff · This video · Last 12 hours</small><span role="status"></span><ol></ol></div>`;
  const list = panel.querySelector("ol");
  const status = panel.querySelector("[role=status]");
  const refresh = panel.querySelector("[data-refresh]");
  let timer, request, lastRows = "", lastClips;
  let messages = [];
  const lookup = row => state().clips.find(clip => clip.id === row.clipId && clip.visibility === "team"
    && clip.revision === row.revision && clip.videoId === source.videoId && clip.matchId === source.matchId);

  function render() {
    lastClips = state().clips;
    const html = messages.map(row => {
      const clip = lookup(row);
      if (!clip) return "";
      const title = escapeHtml(reviewClipLabel(clip));
      const time = new Date(row.createdAt).toLocaleTimeString("en-GB", { hour:"2-digit", minute:"2-digit" });
      return `<li><button type="button" data-bench-open="${title}" data-message="${escapeHtml(row.id)}">
        <span>${time} · ${escapeHtml(ownerLabel(state(), clip))}</span>
        <strong>${title} · ${formatClipSourceRange(clip.startMs, clip.endMs)}</strong>
        ${row.message ? `<span>${escapeHtml(row.message)}</span>` : ""}
      </button></li>`;
    }).join("");
    if (html !== lastRows) {
      const focused = doc.activeElement?.dataset.message;
      list.innerHTML = lastRows = html;
      if (focused) [...list.querySelectorAll("button")].find(btn => btn.dataset.message === focused)?.focus({ preventScroll:true });
    }
    status.textContent = messages.length > list.childElementCount ? "Waiting for current team tags…" :
      messages.length ? "Updated " + new Date().toLocaleTimeString("en-GB") : "No messages for this video.";
  }

  function close() {
    if (panel.open) panel.close();
    clearTimeout(timer);
    request?.abort();
    unsubscribe();
    doc.removeEventListener("visibilitychange", check);
    panel.remove();
  }
  async function check() {
    if (!current()) return close();
    if (request || doc.hidden) return;
    clearTimeout(timer);
    let retry = true;
    refresh.disabled = true;
    request = new AbortController();
    run.staffSync.checkNow();
    try {
      const response = await run.timelines.benchInbox(source, AbortSignal.any([request.signal, AbortSignal.timeout(15000)]));
      if (!panel.open) return;
      if (!current()) return close();
      if (response.viewerId !== viewer) return close();
      if (!Array.isArray(response.messages)) throw new Error("Invalid inbox.");
      messages = response.messages;
      render();
    } catch (error) {
      if (!panel.open) return;
      retry = ![401,403].includes(error.status);
      messages = [];
      render();
      status.textContent = error.status === 403 ? "Active team staff access is required." : "Inbox unavailable. Refresh to retry.";
    } finally {
      request = null;
      refresh.disabled = false;
      if (panel.open && retry) timer = setTimeout(check, 10000);
    }
  }
  const unsubscribe = run.store.subscribe(() => {
    if (!current()) close();
    else if (messages.length && lastClips !== state().clips) render();
  });
  list.onclick = event => {
    const button = event.target.closest("[data-bench-open]");
    if (!button || !current()) return;
    const row = messages.find(item => item.id === button.dataset.message);
    const clip = row && lookup(row);
    if (!clip) return;
    close();
    openClip(clip, button);
  };
  panel.onkeydown = event => event.stopPropagation();
  panel.oncancel = event => { event.preventDefault(); close(); };
  panel.querySelector("[data-close]").onclick = close;
  refresh.onclick = check;
  doc.addEventListener("visibilitychange", check);
  doc.body.append(panel);
  panel.showModal();
  status.textContent = "Checking inbox…";
  void check();
}
