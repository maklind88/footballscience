import { sessionDialog } from "./TrainingPlan.js";
import { escapeHtml as html } from "./renderHelpers.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { tagOwner } from "../timeline/timeline.staff.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";

export function historyButton(state) {
  if (!state.video?.id || !state.canEdit || !state.staff?.viewerId) return "";
  const count = state.pendingTagVideo === state.video.id ? state.pendingTagCount : 0;
  return `<button type="button" class="video-analysis-player-header-button" title="Save history" aria-label="Save history"
    data-save-history>${icon("clock")}${count ? `<b>${count}</b>` : ""}</button>`;
}

function row(clip, pending) {
  const name = clip.players?.map(p => p.playerName || p.player_name || p.name).filter(Boolean).join(", ") || clip.subPhase || clip.phase || "Tag";
  return `<div class="fs-history-row"><span>${icon(pending ? "clock" : "check")} ${html(name)}</span>
    <time>${formatVideoTime(clip.startMs ?? clip.start_ms)}</time></div>`;
}

export function showHistory(doc, run, reload, undo) {
  const state = run.store.getState();
  const pending = run.recovery.list(state);
  const saved = (state.clips || []).filter(clip => tagOwner(clip) === state.staff.viewerId)
    .sort((a,b) => String(b.createdAt || b.created_at || "").localeCompare(String(a.createdAt || a.created_at || ""))).slice(0,15);
  const last = state.timeline?.history?.at(-1);
  const dialog = sessionDialog(doc, "Save history", `<strong>${pending.length ? pending.length + " pending in this tab" : "No pending tags"}</strong>
    ${pending.map(item => row(item.clip,true)).join("")}
    ${last ? `<button type="button" data-undo>${icon("undo2")} Undo last tag change</button>` : ""}
    ${saved.length ? "<strong>My recent tags</strong>" + saved.map(clip => row(clip,false)).join("") : ""}`,
    pending.length ? "Sync pending tags" : "Done", async () => {
      if (pending.length) {
        if (run.store.getState().video?.id !== state.video.id || run.store.getState().staff?.viewerId !== state.staff.viewerId) throw new Error("Session changed.");
        await run.recovery.sync(run.clips, reload);
      }
    });
  const btn = dialog.querySelector("[data-undo]");
  if (btn) btn.onclick = () => {
    dialog.close();
    const current = run.store.getState();
    if (current.video?.id === state.video.id && current.timeline?.history?.at(-1) === last) void undo();
  };
}
