import { escapeSetPieceHtml, renderSetPieceBoard, renderSetPiecePhaseThumbnail } from "./board-renderer.mjs";
import { renderSetPieceToolIcon } from "./tool-icons.mjs";
import { setPieceToolOptions, setPiecePitchViewOptions } from "./constants.mjs";
import { createSetPiecePlayerLabelMap } from "./player-labels.mjs";
import { getSetPieceAssignment, resolveSetPiecePhaseAssignments } from "./assignments.mjs";
import { renderSetPieceOptions, renderInspector } from "./inspector-renderer.mjs";
import { renderSetPiecePlayerMarkerMenu } from "./player-marker-menu.mjs";
import { renderSetPiecePlayback } from "./playback-renderer.mjs";
import { getActiveSetPiece, getActiveSetPieceVariant, getActiveSetPiecePhase } from "./state.mjs";
import { renderSetPiecesPresentationWorkspace } from "./presentation-workspace-renderer.mjs";
import { renderSetPieceLibraryLayer } from "./library-renderer.mjs";

function teamInitials(teamName = "Team") {
  return String(teamName || "Team")
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 3)
    .toUpperCase() || "TM";
}

function renderTeamIdentity(team = {}, sharedTopCard = false) {
  const teamName = String(team.name || "Team").trim() || "Team";
  const mark = team.logoMarkup || `<span class="spr-team-mark-fallback" aria-label="${escapeSetPieceHtml(`${teamName} logo`)}">${escapeSetPieceHtml(teamInitials(teamName))}</span>`;
  if (sharedTopCard) {
    return `<div class="spr-header-identity workspace-top-card__identity">
      <span class="spr-header-team-mark workspace-top-card__mark${/<img\b/i.test(mark) ? " has-logo" : ""}">${mark}</span>
      <div class="spr-header-titles workspace-top-card__copy">
        <h1 class="workspace-top-card__title">Set Pieces Room</h1>
        <p class="spr-header-team-name workspace-top-card__club">${escapeSetPieceHtml(teamName)}</p>
      </div>
    </div>`;
  }
  return `<div class="spr-header-identity">
    <span class="spr-header-team-mark">${mark}</span>
    <div class="spr-header-titles"><p class="spr-header-team-name">${escapeSetPieceHtml(teamName)}</p><h1>Set Pieces Room</h1></div>
  </div>`;
}

function renderWorkspaceModeSwitch(ui = {}, hasPlay = false) {
  return `<div class="spr-mode-switch" role="group" aria-label="Set Pieces mode">
    <button type="button" data-set-piece-action="edit-mode" class="${ui.presentationMode ? "" : "is-active"}" aria-pressed="${!ui.presentationMode}">Edit</button>
    <button type="button" data-set-piece-action="present-mode" class="${ui.presentationMode ? "is-active" : ""}" aria-pressed="${Boolean(ui.presentationMode)}" ${hasPlay ? "" : "disabled"}>Present</button>
  </div>`;
}

function renderOnboarding(ui = {}) {
  if (!ui.onboardingOpen) return "";
  return `<div class="spr-onboarding-layer" data-set-piece-onboarding>
    <section class="spr-onboarding-dialog" role="dialog" aria-modal="true" aria-labelledby="setPieceOnboardingTitle" aria-describedby="setPieceOnboardingDescription">
      <button type="button" class="spr-onboarding-close" data-set-piece-action="dismiss-onboarding" aria-label="Close introduction" title="Close introduction">×</button>
      <div class="spr-onboarding-heading">
        <span class="spr-onboarding-symbol">${renderSetPieceToolIcon("select")}</span>
        <div><p>Quick start</p><h2 id="setPieceOnboardingTitle">Build directly on the pitch</h2></div>
      </div>
      <p class="spr-onboarding-intro" id="setPieceOnboardingDescription">Create each phase visually, then play the full routine back for the team.</p>
      <ol class="spr-onboarding-steps">
        <li><span>${renderSetPieceToolIcon("home-player")}</span><div><strong>Place the actors</strong><small>Add squad players, opponents and the ball from the tools.</small></div></li>
        <li><span>${renderSetPieceToolIcon("run")}</span><div><strong>Shape the movement</strong><small>Select or drag to arrange. Double-click a player or object to edit its role or details.</small></div></li>
        <li><span>${renderSetPieceToolIcon("step-back")}</span><div><strong>Compare the phases</strong><small>Turn on Previous when you need the last positions as a reference.</small></div></li>
      </ol>
      <button type="button" class="spr-onboarding-primary" data-set-piece-action="dismiss-onboarding">Start creating</button>
    </section>
  </div>`;
}

function renderToolRail(ui = {}, roster = []) {
  const groups = [
    { label: "Edit", tools: ["select"] },
    { label: "Players", tools: ["home-player", "opponent", "ball"] },
    { label: "Ball & movement", tools: ["run", "pass", "dribble"] },
    { label: "Opponent & response", tools: ["block", "press", "mark", "zone"] },
    { label: "Annotation", tools: ["text"] },
  ];
  return `<div class="spr-tool-rail" role="toolbar" aria-label="Tactical tools">
    ${groups.map((group) => `<div class="spr-tool-group">
      <span class="spr-tool-group-label">${escapeSetPieceHtml(group.label)}</span>
      <div class="spr-tool-group-buttons">
        ${group.tools.map((toolValue) => {
          const tool = setPieceToolOptions.find((option) => option.value === toolValue);
          const tooltip = `${tool.label}: ${tool.hint} (${tool.shortcut})`;
          const tooltipId = `spr-tool-tip-${tool.value}`;
          const isMode = tool.value !== "home-player";
          return `<button type="button" class="spr-tool-button ${isMode && ui.activeTool === tool.value ? "is-active" : ""}" data-set-piece-tool="${tool.value}" data-set-piece-tool-tip="${escapeSetPieceHtml(tooltip)}" aria-label="${escapeSetPieceHtml(tool.label)}" ${isMode ? `aria-pressed="${ui.activeTool === tool.value}"` : ""} aria-describedby="${tooltipId}" aria-keyshortcuts="${tool.shortcut}" ${tool.value === "home-player" && !roster.length ? "disabled" : ""}><span class="spr-tool-icon">${renderSetPieceToolIcon(tool.value)}</span><span class="spr-tool-name">${escapeSetPieceHtml(tool.label)}</span><span class="spr-tool-tip" id="${tooltipId}" role="tooltip"><span><strong>${escapeSetPieceHtml(tool.label)}</strong><kbd>${escapeSetPieceHtml(tool.shortcut)}</kbd></span><small>${escapeSetPieceHtml(tool.hint)}</small></span></button>`;
        }).join("")}
      </div>
    </div>`).join("")}
  </div>`;
}

function renderPlayerPicker(roster = [], play = {}, variant = {}, canEdit = false, canDelete = false) {
  const labels = createSetPiecePlayerLabelMap(roster.map((entry) => entry.player));
  const placedIds = new Set((variant.phases || []).flatMap((phase) => (phase.elements || [])
    .filter((element) => element.kind === "home-player")
    .map((element) => getSetPieceAssignment(play, variant, element.id).profileId)
    .filter(Boolean)));
  const placedCount = roster.filter((entry) => placedIds.has(entry.id)).length;
  return `<details class="spr-player-picker" data-set-piece-player-picker>
    <summary class="spr-player-picker-trigger" aria-label="Manage own players on board">
      <span class="spr-player-picker-plus" aria-hidden="true">＋</span>
      <span>Add players</span>
      <small>${placedCount}/${roster.length}</small>
    </summary>
    <div class="spr-player-menu" role="menu" aria-label="Own players">
      <div class="spr-player-menu-heading"><strong>Your squad</strong><span>${placedCount} placed</span></div>
      <label class="spr-player-menu-search"><span class="sr-only">Search squad</span><input type="search" placeholder="Search squad" data-set-piece-player-search></label>
      <div class="spr-player-menu-list">
        ${roster.map((entry) => {
          const placed = placedIds.has(entry.id);
          const action = placed ? "Remove" : "Add";
          const disabled = placed ? !canDelete : !canEdit;
          return `<button type="button" class="spr-player-option ${placed ? "is-placed" : ""}" data-set-piece-roster-toggle="${escapeSetPieceHtml(entry.id)}" role="menuitemcheckbox" aria-checked="${placed}" aria-label="${action} ${escapeSetPieceHtml(entry.name)}" ${disabled ? "disabled" : ""}>
            <span class="spr-player-option-mark">${escapeSetPieceHtml(labels.get(entry.id) || "P")}</span>
            <span class="spr-player-option-copy"><strong>${escapeSetPieceHtml(entry.name)}</strong><small>${escapeSetPieceHtml(placed ? "On board" : entry.position || "Squad player")}</small></span>
            <span class="spr-player-option-state" aria-hidden="true">${placed ? "✓" : "＋"}</span>
          </button>`;
        }).join("") || '<div class="spr-player-menu-empty">No squad profiles</div>'}
      </div>
    </div>
  </details>`;
}

function renderHeaderActions(state = {}, ui = {}, saveStateClass = "spr-save-state is-saved sr-only", saveMessage = "Saved") {
  const planCount = state.plays?.length || 0;
  return `<div class="spr-header-actions">
    <div class="${saveStateClass}" role="status" aria-live="polite">${escapeSetPieceHtml(saveMessage)}</div>
    <button type="button" class="spr-library-trigger ${ui.libraryOpen ? "is-active" : ""}" data-set-piece-action="toggle-library" aria-controls="setPieceLibraryPanel" aria-expanded="${Boolean(ui.libraryOpen)}">
      <span class="spr-library-trigger-icon">${renderSetPieceToolIcon("library")}</span>
      <span>Library</span>
      <small>${planCount}</small>
    </button>
  </div>`;
}

function renderVariantBar(play = null, variant = null, ui = {}, canEdit = false) {
  if (!play) return "";
  const variants = play.variants || [];
  const activeIndex = Math.max(0, variants.findIndex((item) => item.id === variant?.id));
  return `<div class="spr-variant-bar" aria-label="Variants">
    ${ui.presentationMode
      ? `<div class="spr-present-title"><span>${escapeSetPieceHtml(play.restart.replaceAll("-", " "))}</span><strong>${escapeSetPieceHtml(play.title)}</strong></div>`
      : `<label class="spr-plan-title"><span>Set piece</span><input type="text" value="${escapeSetPieceHtml(play.title)}" placeholder="Name this set piece" data-set-piece-play-field="title" ${canEdit ? "" : "disabled"}></label>`}
    <div class="spr-variant-navigation" role="group" aria-label="Variant navigation">
      <button type="button" class="spr-icon-button" data-set-piece-action="previous-variant" title="Previous variant" aria-label="Previous variant" ${activeIndex <= 0 ? "disabled" : ""}><span class="spr-tool-icon">${renderSetPieceToolIcon("chevron-left")}</span></button>
      <label class="spr-variant-select">
        <span class="sr-only">Variant</span>
        <select data-set-piece-variant-select aria-label="Variant">
          ${variants.map((item) => `<option value="${escapeSetPieceHtml(item.id)}" ${item.id === variant?.id ? "selected" : ""}>${escapeSetPieceHtml(item.title)}</option>`).join("")}
        </select>
      </label>
      <button type="button" class="spr-icon-button" data-set-piece-action="next-variant" title="Next variant" aria-label="Next variant" ${activeIndex >= variants.length - 1 ? "disabled" : ""}><span class="spr-tool-icon">${renderSetPieceToolIcon("chevron-right")}</span></button>
    </div>
    ${ui.presentationMode && ui.canAddToTeamMeeting
      ? '<button type="button" class="spr-team-meeting-action" data-set-piece-action="add-to-team-meeting"><span aria-hidden="true">＋</span> Team Meeting</button>'
      : `<button type="button" class="spr-icon-button" data-set-piece-action="add-variant" title="Create variant" aria-label="Create variant" ${canEdit ? "" : "disabled"}>＋</button>`}
  </div>`;
}

function renderBoardWorkspace(play, variant, phase, roster, ui, canEdit, canDelete) {
  if (!play || !variant || !phase) {
    return `<main class="spr-canvas-empty"><button type="button" class="spr-primary-empty-action" data-set-piece-action="new-play">Create set piece</button></main>`;
  }
  const phaseIndex = variant.phases.findIndex((item) => item.id === phase.id);
  const previousPhase = phaseIndex > 0 ? variant.phases[phaseIndex - 1] : null;
  const resolvedPhase = resolveSetPiecePhaseAssignments(phase, play, variant, roster);
  const resolvedPreviousPhase = previousPhase ? resolveSetPiecePhaseAssignments(previousPhase, play, variant, roster) : null;
  const hasSelection = Boolean(ui.selectedElementIds?.size || ui.selectedDrawingIds?.size || ui.selectedDrawingId);
  return `<main class="spr-editor">
    <div class="spr-editor-command-bar">
      ${renderVariantBar(play, variant, ui, canEdit)}
      ${ui.presentationMode ? "" : `<div class="spr-editor-toolbar">
        ${renderPlayerPicker(roster, play, variant, canEdit, canDelete)}
        <button type="button" class="spr-assignment-command ${ui.showAssignments ? "is-active" : ""}" data-set-piece-action="show-assignments"><span aria-hidden="true">⇄</span><span>Assignments</span></button>
        <label><span>Pitch</span><select data-set-piece-play-field="pitchView" ${canEdit ? "" : "disabled"}>${renderSetPieceOptions(setPiecePitchViewOptions, play.pitchView)}</select></label>
        <label class="spr-board-toggle" title="Show previous phase positions"><input type="checkbox" data-set-piece-ghost ${ui.showGhost ? "checked" : ""}><span>Previous phase</span></label>
        <div class="spr-history-actions" role="group" aria-label="Edit history and details">
          <button type="button" class="spr-icon-button spr-command-icon-button" data-set-piece-action="undo" title="Undo last change (Command Z)" aria-label="Undo" aria-keyshortcuts="Meta+Z Control+Z" ${ui.canUndo ? "" : "disabled"}><span class="spr-tool-icon">${renderSetPieceToolIcon("undo")}</span></button>
          <button type="button" class="spr-icon-button spr-command-icon-button" data-set-piece-action="redo" title="Redo last change (Shift Command Z)" aria-label="Redo" aria-keyshortcuts="Meta+Shift+Z Control+Y" ${ui.canRedo ? "" : "disabled"}><span class="spr-tool-icon">${renderSetPieceToolIcon("redo")}</span></button>
          ${hasSelection && ui.inspectorCollapsed ? `<button type="button" class="spr-icon-button spr-command-icon-button is-danger spr-delete-selection-command" data-set-piece-action="delete-selection" title="Delete selected (Delete)" aria-label="Delete selected" aria-keyshortcuts="Delete Backspace" ${canDelete ? "" : "disabled"}><span class="spr-tool-icon">${renderSetPieceToolIcon("trash")}</span></button>` : ""}
          <span class="spr-command-control-divider" aria-hidden="true"></span>
          <button type="button" class="spr-icon-button spr-command-icon-button ${!ui.inspectorCollapsed ? "is-active" : ""}" data-set-piece-action="toggle-inspector" title="${ui.inspectorCollapsed ? "Show" : "Hide"} details panel" aria-label="Toggle details" aria-pressed="${Boolean(!ui.inspectorCollapsed)}"><span class="spr-tool-icon">${renderSetPieceToolIcon("details")}</span></button>
        </div>
      </div>`}
    </div>
    ${renderSetPiecePlayerMarkerMenu(play, resolvedPhase, ui, canEdit)}
    <div class="spr-board-row ${play.pitchView === "full" ? "is-full-pitch" : "is-half-pitch"}">
      ${ui.presentationMode ? "" : renderToolRail(ui, roster)}
      <div class="spr-board-stage-slot">
        <div class="spr-board-stage" data-set-piece-board-stage>
          ${renderSetPieceBoard({
            phase: resolvedPhase,
            previousPhase: ui.showGhost ? resolvedPreviousPhase : null,
            pitchView: play.pitchView,
            playerMarkerMode: play.playerMarkerMode,
            layers: ui.layers,
            showPitchGuides: ui.showPitchGuides,
            selectedElementIds: ui.selectedElementIds,
            selectedDrawingIds: ui.selectedDrawingIds,
            selectedDrawingId: ui.selectedDrawingId,
            previewDrawing: ui.previewDrawing,
            selectionRect: ui.selectionRect,
            interactive: canEdit && !ui.presentationMode,
            wideEditor: !ui.presentationMode,
          })}
        </div>
      </div>
    </div>
    <div class="spr-timeline" aria-label="Phase timeline">
      <div class="spr-phase-strip">
        ${variant.phases.map((item, index) => `<button type="button" class="spr-phase-card ${item.id === phase.id ? "is-active" : ""}" data-set-piece-phase-id="${escapeSetPieceHtml(item.id)}" aria-label="Phase ${index + 1}, ${escapeSetPieceHtml(item.title)}${item.cue ? `, ${escapeSetPieceHtml(item.cue)}` : ""}">
          ${renderSetPiecePhaseThumbnail(resolveSetPiecePhaseAssignments(item, play, variant, roster), play.pitchView)}
          <span><b>${String(index + 1).padStart(2, "0")}</b><i data-set-piece-phase-title="${escapeSetPieceHtml(item.id)}">${escapeSetPieceHtml(item.title)}</i></span>
          ${item.cue ? `<em>${escapeSetPieceHtml(item.cue)}</em>` : ""}
        </button>`).join("")}
        ${ui.presentationMode ? "" : `<button type="button" class="spr-add-phase" data-set-piece-action="add-phase" title="Duplicate current phase" aria-label="Duplicate current phase" ${canEdit ? "" : "disabled"}><span class="spr-tool-icon" aria-hidden="true">${renderSetPieceToolIcon("plus")}</span></button>`}
      </div>
    </div>
    ${renderSetPiecePlayback(variant, phase, ui)}
  </main>`;
}

export function renderSetPiecesWorkspace(options = {}) {
  const state = options.state || { plays: [] };
  const ui = options.ui || {};
  const roster = options.roster || [];
  const team = options.team || {};
  const play = getActiveSetPiece(state);
  const variant = getActiveSetPieceVariant(play || {});
  const phase = getActiveSetPiecePhase(variant || {});
  const canEdit = options.canEdit !== false;
  const canDelete = options.canDelete !== false;
  const saveState = ui.saveState || "saved";
  const saveStateClass = `spr-save-state is-${escapeSetPieceHtml(saveState)}${saveState !== "error" ? " sr-only" : ""}`;
  const saveMessage = ui.saveMessage || (canEdit ? "Saved to team" : "View only");
  if (ui.presentationMode && play && variant && phase) {
    return `<section class="spr-shell is-presenting ${ui.nativeFullscreen ? "is-native-fullscreen" : ""}" data-set-pieces-room>
      ${renderSetPiecesPresentationWorkspace({
        play,
        variant,
        phase,
        roster,
        ui,
        teamIdentityMarkup: renderTeamIdentity(team),
      })}
    </section>`;
  }
  return `<section class="spr-shell ${ui.presentationMode ? "is-presenting" : "is-editing"} ${ui.inspectorCollapsed ? "is-inspector-collapsed" : ""}" data-set-pieces-room>
    <header class="spr-header workspace-top-card">
      ${renderTeamIdentity(team, true)}
      <div class="spr-header-controls workspace-top-card__actions">
        <div class="spr-header-mode">${renderWorkspaceModeSwitch(ui, Boolean(play))}</div>
        ${renderHeaderActions(state, ui, saveStateClass, saveMessage)}
      </div>
    </header>
    ${renderSetPieceLibraryLayer(state, ui)}
    ${ui.notice ? `<div class="spr-notice is-${escapeSetPieceHtml(ui.notice.tone || "warning")}" role="status"><span>${escapeSetPieceHtml(ui.notice.message)}</span><button type="button" data-set-piece-action="dismiss-notice" aria-label="Dismiss message" title="Dismiss">×</button></div>` : ""}
    ${renderOnboarding(ui)}
    <div class="spr-layout">
      ${renderBoardWorkspace(play, variant, phase, roster, ui, canEdit, canDelete)}
      ${renderInspector(play, variant, phase, roster, ui, canEdit, canDelete)}
    </div>
  </section>`;
}
