import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { canShareTeamText, goalkeeperExercises, hasShareableExercises, playerPlanFieldsVersion } from "./session-player-sharing.mjs";

export function renderPlayerSharingControl(session, event) {
  const shared = session.shareWithPlayers === true;
  if (!shared && !session.blocks?.length) return "";
  const canShare = event && hasShareableExercises(session);
  const paused = shared && (!canShare || session.sharedActivityId !== event.id);
  const hasKeepers = goalkeeperExercises(session).length > 0;
  const details = paused
    ? "Sharing paused. Turn off to unlink the previous training."
    : shared && !canShareTeamText(session)
    ? "Only Sub-Phase, Load and Pitch are shared. Turn sharing off and on to include exercise text."
    : shared && hasKeepers && session.playerPlanFieldsVersion !== playerPlanFieldsVersion
    ? "Team only. Turn sharing off and on to include goalkeeper training."
    : !event ? "Schedule one team training on this date to share the plan."
    : !canShare ? "Share a plan with up to 40 blocks and at least one named exercise."
    : "";
  const description = details
    ? 'aria-describedby="session-player-sharing-details"'
    : `aria-description="${defaultEscapeHtml([event.title, event.time, hasKeepers && "Goalkeeper training for goalkeepers only"].filter(Boolean).join(" · "))}"`;
  return `<div class="session-player-sharing">
    <label title="Sub-Phase, Load, Pitch, Objective, Why, Organization and Measure &amp; Material. Goalkeeper training is shared only with goalkeepers.">Share Session in Player App
      <input type="checkbox" role="switch" data-session-player-sharing ${description}
        ${shared ? "checked" : ""} ${!canShare && !shared ? "disabled" : ""}>
    </label>
    ${details ? `<p id="session-player-sharing-details">${details}</p>` : ""}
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
