import { visibleClipTags } from "../services/squadVisibility.mjs";
import { sessionDialog } from "./TrainingPlan.js";
import { escapeHtml as html } from "./renderHelpers.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { tagOwner } from "../timeline/timeline.staff.js";
import { isSameVideoSession } from "../services/localVideoSessionService.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";

export function historyButton(state) {
  if (!state.video?.id || !state.canEdit || !state.staff?.viewerId) return "";
  const count = state.pendingTagVideo === state.video.id ? state.pendingTagCount : 0;
  return `<button type="button" class="video-analysis-player-header-button" title="Save history" aria-label="Save history"
    data-save-history>${icon("clock")}${count ? `<b>${count}</b>` : ""}</button>`;
}

function row(clip, pending) {
  const players = clip.players?.map(p => p.player_label || p.playerLabel || p.playerName || p.player_name || p.name).filter(Boolean).join(", ");
  const label = clip.subPhase || clip.sub_phase || clip.phase;
  const name = [label === "Player" && players ? "" : label, players].filter(Boolean).join(" · ") || "Tag";
  const time = formatVideoTime(clip.startMs ?? clip.start_ms);
  if (pending) return `<div class="fs-history-row"><span>${icon("clock")} ${html(name)}</span><time>${time}</time></div>`;
  return `<button type="button" class="fs-history-row" data-fs-history-open="${html(clip.id)}"
    title="Open ${html(name)} at ${time}">${icon("check")}<span>${html(name)}</span>
    <small>${html(clip.outcome || "Neutral")}</small><time>${time}</time>${icon("chevronRight")}</button>`;
}

function ownTag(state, clip) {
  return clip.id && clip.videoId === state.video?.id && clip.matchId === state.match?.id
    && tagOwner(clip) === state.staff.viewerId && !state.timeline?.pendingArchiveClipIds?.includes(clip.id);
}

export function showHistory(doc, run, reload, undo, preview) {
  const state = run.store.getState();
  const pending = run.recovery.list(state);
  const shown = clip => run.isArchived ? visibleClipTags(clip, run.isArchived) : clip;
  const saved = (state.clips || []).filter(clip => ownTag(state, clip))
    .sort((a,b) => String(b.createdAt || b.created_at || "").localeCompare(String(a.createdAt || a.created_at || ""))).slice(0,15);
  const last = state.timeline?.history?.at(-1);
  const dialog = sessionDialog(doc, "Save history", `<strong>${pending.length ? pending.length + " pending in this tab" : "No pending tags"}</strong>
    ${pending.map(item => row(shown(item.clip),true)).join("")}
    ${last ? `<button type="button" data-undo>${icon("undo2")} Undo last tag change</button>` : ""}
    ${saved.length ? "<strong>My recent tags</strong>" + saved.map(clip => row(shown(clip),false)).join("") : ""}`,
    pending.length ? "Sync pending tags" : "Done", async () => {
      if (pending.length) {
        if (run.store.getState().video?.id !== state.video.id || run.store.getState().staff?.viewerId !== state.staff.viewerId) throw new Error("Session changed.");
        await run.recovery.sync(run.clips, reload);
      }
    });
  dialog.addEventListener("click", event => {
    const button = event.target.closest("[data-fs-history-open]");
    if (!button || dialog.querySelector("[type=submit]").disabled) return;
    const current = run.store.getState();
    const clip = current.clips.find(item => item.id === button.dataset.fsHistoryOpen);
    if (!isSameVideoSession(state, current) || state.staff.viewerId !== current.staff.viewerId || !clip || !ownTag(current, clip)) {
      dialog.querySelector("[role=alert]").textContent = "Tag unavailable. Reopen Save history.";
      return;
    }
    dialog.close();
    preview(clip, button);
  });
  const btn = dialog.querySelector("[data-undo]");
  if (btn) btn.onclick = () => {
    dialog.close();
    const current = run.store.getState();
    if (current.video?.id === state.video.id && current.timeline?.history?.at(-1) === last) void undo();
  };
}
