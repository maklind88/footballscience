import { escapeHtml as html } from "./renderHelpers.js";
import { getClipPrimaryLabel } from "../timeline/timeline.selectors.js";
import { ownerLabel, tagOwner } from "../timeline/timeline.staff.js";
import { formatVideoTime as time } from "../services/videoPlaybackService.js";

export function overlappingStaffTags(state, source) {
  const viewer = state.staff?.viewerId;
  if (!viewer || !source || source.matchId !== state.match?.id || source.videoId !== state.video?.id) return [];
  const exercise = source.metadata?.trainingExercise?.id;
  // Context only. Never combine tags, infer a common author, or use a different pitch.
  return state.clips.filter(c => c.id !== source.id && c.matchId === source.matchId && c.videoId === source.videoId
    && c.startMs < source.endMs && c.endMs > source.startMs && c.endMs > c.startMs
    && c.metadata?.clipKind !== "observation" && c.metadata?.trainingExercise?.id === exercise
    && (c.visibility !== "private" || tagOwner(c) === viewer))
    .sort((a,b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

export function renderStaffMoment(state, source, all) {
  const related = overlappingStaffTags(state, source);
  if (!related.length) return "";
  const mine = related.filter(c => tagOwner(c) === state.staff.viewerId);
  const clips = all ? related : mine;
  const button = (scope, label, count, active) => `<button type="button" data-moment-scope="${scope}" aria-pressed="${active}">${label} (${count})</button>`;
  return `<div class="fs-moment-heading"><strong>Other tags at this time</strong>
    <div role="group" aria-label="Other tags at this time">${button("mine","Mine",mine.length,!all)}
      ${button("all","All staff",related.length,all)}</div></div>
    <div class="fs-moment-list">${clips.map(c => `<article>
      <div><strong>${html(ownerLabel(state, c))}</strong> · ${html(getClipPrimaryLabel(c, "all"))}</div>
      <span>${time(c.startMs)} - ${time(c.endMs)}</span>
      ${(c.notes || []).map(n => `<p>${html(n.note || "")}</p>`).join("")}
    </article>`).join("") || "<p>No other tags of yours here.</p>"}</div>`;
}

export function bindStaffMoment(root, state, id) {
  let all = state.timeline?.staffIds?.length === 0;
  let current = state;
  function render(next) {
    current = next;
    root.innerHTML = renderStaffMoment(next, next.clips.find(c => c.id === id), all);
    root.hidden = !root.innerHTML;
  }
  root.onclick = event => {
    const button = event.target.closest("[data-moment-scope]");
    if (!button) return;
    all = button.dataset.momentScope === "all";
    render(current);
    root.querySelector(`[data-moment-scope="${all ? 'all' : 'mine'}"]`)?.focus({ preventScroll: true });
  };
  render(state);
  return render;
}
