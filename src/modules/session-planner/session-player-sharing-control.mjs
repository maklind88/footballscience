import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { hasShareableExercises } from "./session-player-sharing.mjs";

export function renderPlayerSharingControl(session, event) {
  const shared = session.shareWithPlayers === true;
  if (!shared && !session.blocks?.length) return "";
  const canShare = event && hasShareableExercises(session);
  const paused = shared && (!canShare || session.sharedActivityId !== event.id);
  const details = paused
    ? "Sharing paused. Turn off to unlink the previous training."
    : !event ? "Schedule one team training on this date to share the plan."
    : !canShare ? "Share a plan with up to 40 blocks and at least one named exercise."
    : `For ${defaultEscapeHtml([event.title, event.time].filter(Boolean).join(" · "))} only.
        Players see saved updates to blocks, minutes, intensity, pitch size, phases, team principles,
        diagrams, player numbers, match day and load. Staff notes stay private.`;
  return `<div class="session-player-sharing">
    <label>Share plan in FS Player
      <input type="checkbox" role="switch" data-session-player-sharing aria-describedby="session-player-sharing-details"
        ${shared ? "checked" : ""} ${!canShare && !shared ? "disabled" : ""}>
    </label>
    <p id="session-player-sharing-details">${details}</p>
  </div>`;
}

export function bindPlayerSharingControl({ deps, getSession, getMode, session, event, render }) {
  const workspace = deps.ui.sessionPlannerWorkspace;
  const input = workspace.querySelector("[data-session-player-sharing]");
  if (!input) return;
  const { date, id, sharedActivityId } = session;
  input.addEventListener("change", () => {
    if (!workspace.contains(input)) return;
    const current = getSession();
    const allowed = deps.canEditSessionPlanner() && getMode() === "team" && current.date === date
      && current.id === id && sharedActivityId === current.sharedActivityId;
    const eligible = !input.checked || (event && hasShareableExercises(current) && deps.getPlayerPlanEvent(date)?.id === event.id);
    if (!allowed || !eligible) {
      deps.showSessionPlannerToast("Training or access changed. Check the session and try again.", "warning");
    } else if (!deps.writeSessionPlannerState({ playerSharing: { date, activityId: input.checked ? event.id : null } })) {
      deps.showSessionPlannerToast("Could not save sharing. Check the session and try again.", "warning");
    }
    render({ preserveDateStripScroll: true });
  });
}
