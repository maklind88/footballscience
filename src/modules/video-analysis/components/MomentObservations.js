import { escapeHtml as html } from "./renderHelpers.js";
import { sessionDialog } from "./TrainingPlan.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { bindStaffMoment } from "./StaffMoment.js";
import { getClipPrimaryLabel } from "../timeline/timeline.selectors.js";
import { ownerLabel, staffTimelineClips } from "../timeline/timeline.staff.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { videoAnalysisOutcomes } from "../constants/outcomes.js";

function selected(state) {
  if (!state.selectedClipId || state.timeline?.selectedClipIds?.length > 1) return null;
  return staffTimelineClips(state).find(c => c.id === state.selectedClipId && c.videoId === state.video?.id);
}

function thread(state, id) {
  return state.clips.filter(c => c.videoId === state.video?.id && c.matchId === state.match?.id
    && c.metadata?.clipKind === "observation" && c.metadata.observationOf === id);
}

export function observationButton(state, inline = false) {
  const clip = selected(state);
  if (!state.canEdit || state.mediaProduction?.portable?.playback?.active) return "";
  const count = clip ? thread(state, clip.metadata?.observationOf || clip.id).length : 0;
  if (inline) return clip ? `<button type="button" data-timeline-observe
    title="Observations for selected clip" aria-label="Clip observations (${count})">
    ${playerHeaderIcon("messageSquare")}${count || ""}</button>` : "";
  // Keep the toolbar's height stable between the two clicks on a timeline row.
  return `<button type="button" class="video-analysis-player-header-button" data-fs-session="observations"
    title="Observations for selected clip" aria-label="Observations${count ? " (" + count + ")" : ""}" ${clip ? "" : "disabled"}>
    ${playerHeaderIcon("messageSquare")}${count ? `<b>${count}</b>` : ""}</button>`;
}

function entries(state, id) {
  const source = state.clips.find(c => c.id === id);
  return [source, ...thread(state, id)].filter(Boolean).map(clip => `<article>
    <strong>${html(ownerLabel(state, clip))}</strong> · ${html(clip.outcome)}
    ${clip.id === id ? " · Original" : ""}
    ${clip.notes.map(n => `<p>${html(n.note || "")}</p>`).join("")}
  </article>`).join("");
}

export function handleObservations(target, run, reload) {
  if (!target.closest('[data-fs-session="observations"],[data-timeline-observe]')) return false;
  const state = run.store.getState();
  const clip = selected(state);
  if (!clip || !state.canEdit) return true;
  const id = clip.metadata?.observationOf || clip.id;
  const original = state.clips.find(c => c.id === id) || clip;
  const { matchId, videoId, startMs, endMs, period } = original;
  const visibility = original.visibility === "private" ? "private" : "team";
  const dialog = sessionDialog(target.ownerDocument, "Observations",
    `<strong>${html(getClipPrimaryLabel(original, "all"))} · ${formatVideoTime(startMs)} - ${formatVideoTime(endMs)}</strong>
     <div class="fs-observations" aria-live="polite">${entries(state, id)}</div>
     <div class="fs-staff-moment"></div>
     <label>Outcome<select name="outcome">${videoAnalysisOutcomes.map(o =>
       `<option ${o === "Neutral" ? "selected" : ""}>${o}</option>`).join("")}</select></label>
     <label>${visibility === "private" ? "Private note" : "Note for staff"}<textarea name="note" required maxlength="4000" rows="3"></textarea></label>`,
    "Add observation", async form => {
      const current = run.store.getState();
      const note = form.querySelector("textarea").value.trim();
      if (!note) throw new Error("Enter an observation.");
      if (!current.canEdit || current.video?.id !== videoId || current.staff?.viewerId !== state.staff?.viewerId
          || !current.clips.some(c => c.id === original.id && c.revision === original.revision)) {
        throw new Error("Clip changed. Reopen observations.");
      }
      // Independent, author-owned tag. Never resubmit the original or copy its player links.
      await run.clips.save({
        matchId, videoId, startMs, endMs, period, visibility, note,
        phase: "Observation", subPhase: "Observation", outcome: form.querySelector("select").value,
        metadata: { clipKind: "observation", observationOf: id, trainingExercise: original.metadata?.trainingExercise },
      });
      if (run.store.getState().video?.id === videoId) await reload();
    });
  const updateMoment = bindStaffMoment(dialog.querySelector(".fs-staff-moment"), state, id);
  let previous = state.clips;
  const unsubscribe = run.store.subscribe(next => {
    if (next.video?.id !== videoId || next.staff?.viewerId !== state.staff?.viewerId) dialog.close();
    else if (previous !== next.clips) {
      previous = next.clips;
      dialog.querySelector(".fs-observations").innerHTML = entries(next, id);
      updateMoment(next);
    }
  });
  dialog.addEventListener("close", unsubscribe, { once: true });
  return true;
}
