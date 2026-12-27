import { renderCameraLayouts, renderMediaProductionToggle } from "./MediaProductionPanel.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { playerHeaderTool } from "./PlayerHeaderTool.js";
import { observationButton } from "./MomentObservations.js";
import { historyButton } from "./SaveHistory.js";
import { isMatch, isTraining } from "../services/trainingSession.js";
import { clipsForTimelineSelection } from "../services/clipEditingService.js";

export function renderPlayerHeaderActions(state, options = {}) {
  const { hasVideo, showPermissionReconnect, needsReconnect, loadLabel, needsPrepare, showPrepared, canDisconnect } = options;
  const canUndo = state.canEdit && Array.isArray(state.timeline?.history) && state.timeline.history.length > 0;
  const selectionCount = clipsForTimelineSelection(state).length;
  const codeMode = state.fsPlayer?.mode === "code";
  const tools = `
    ${observationButton(state)}
    ${historyButton(state)}
    ${codeMode && state.canEdit && (isMatch(state) || isTraining(state)) ? playerHeaderTool(state, {
      icon: "calendarDays", label: isMatch(state) ? "Match halves" : "Exercises",
      attributes: 'data-fs-session="exercises" aria-haspopup="dialog"',
    }) : ""}
    ${hasVideo ? playerHeaderTool(state, {
      icon: "personStanding", label: "Body Motion & 3D", attributes: 'data-fs-motion aria-haspopup="dialog"',
    }) : ""}
    ${hasVideo && !codeMode ? renderCameraLayouts(state) : ""}
    ${renderMediaProductionToggle(state)}`;
  return `
    <div class="video-analysis-player__actions">
      <input class="video-analysis-file-input" type="file" accept="video/*" data-video-analysis-file hidden>
      ${codeMode ? "" : tools}
      <button type="button" id="video-analysis-player-settings-trigger" class="video-analysis-player-header-button" data-video-analysis-player-settings popovertarget="video-analysis-player-settings-menu" aria-label="Settings" title="Settings" aria-haspopup="menu" aria-expanded="false" aria-controls="video-analysis-player-settings-menu">
        ${playerHeaderIcon("settings")}
      </button>
      <div id="video-analysis-player-settings-menu" class="video-analysis-player-settings-menu" popover="auto" role="menu" aria-label="Player settings">
        ${codeMode ? `${tools}<div role="separator"></div>` : ""}
        ${showPermissionReconnect ? `<button type="button" role="menuitem" class="video-analysis-icon-button" data-video-analysis-restore-local-file>Reconnect local file</button>` : ""}
        ${showPermissionReconnect && !hasVideo ? "" : `<button type="button" role="menuitem" class="video-analysis-icon-button" data-video-analysis-load="${needsReconnect ? "reconnect" : ""}" title="${needsReconnect ? "Reconnect local video" : "Link local video"}">${loadLabel}</button>`}
        ${canDisconnect ? `<button type="button" role="menuitem" class="video-analysis-icon-button" data-video-analysis-disconnect-video ${state.status === "disconnecting-video" || state.status === "saving-source" ? "disabled" : ""}>Disconnect video</button>` : ""}
        ${needsPrepare || showPrepared ? `<button type="button" role="menuitem" class="video-analysis-icon-button" data-video-analysis-prepare-playback ${needsPrepare ? "" : "disabled"} title="Prepare browser-safe playback copy">${showPrepared ? "Prepared" : "Prepare"}</button>` : ""}
        ${hasVideo && state.canEdit ? `<button type="button" role="menuitem" class="video-analysis-icon-button" data-fs-match-analysis aria-haspopup="dialog">Match analysis</button>` : ""}
        ${state.canEdit && state.video?.id ? `<button type="button" role="menuitem" class="video-analysis-icon-button" data-fs-event-import aria-haspopup="dialog">Import events</button>` : ""}
        ${canUndo ? `<button type="button" role="menuitem" class="video-analysis-icon-button" data-video-analysis-timeline-undo>Undo last tag change</button>` : ""}
        ${state.canEdit && selectionCount > 1 ? `
          <button type="button" role="menuitem" class="video-analysis-icon-button" data-video-analysis-timeline-merge>Merge ${selectionCount} selected clips</button>
          <button type="button" role="menuitem" class="video-analysis-icon-button" data-video-analysis-timeline-delete-selection>Delete ${selectionCount} selected clips</button>
          <button type="button" role="menuitem" class="video-analysis-icon-button" data-video-analysis-timeline-clear-selection>Clear selection</button>
        ` : ""}
        ${codeMode ? `<div role="separator"></div>${playerHeaderTool(state, {
          icon: "minimize", label: "Standard view", attributes: "data-video-analysis-code-mode",
        })}` : ""}
      </div>
    </div>
  `;
}
