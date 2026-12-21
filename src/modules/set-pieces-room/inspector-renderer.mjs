import { escapeSetPieceHtml } from "./board-renderer.mjs";
import { getSetPieceAssignment, getSetPieceRoleCode, getSetPieceAssignedSlot } from "./assignments.mjs";
import { createSetPiecePlayerLabelMap } from "./player-labels.mjs";
import {
  setPieceSubPhaseOptions, setPieceOpponentColors, DEFAULT_SET_PIECE_OPPONENT_COLOR,
  setPieceOpponentColorOptions, setPieceZoneColors, DEFAULT_SET_PIECE_ZONE_COLOR,
  DEFAULT_SET_PIECE_TEXT_FONT_SIZE, DEFAULT_SET_PIECE_TEXT_COLOR, DEFAULT_SET_PIECE_TEXT_BACKGROUND,
  MIN_SET_PIECE_TEXT_FONT_SIZE, MAX_SET_PIECE_TEXT_FONT_SIZE, setPieceTextColorOptions,
  setPieceTextBackgroundOptions, setPieceZoneColorOptions, setPieceRestartOptions,
  setPieceMomentOptions, setPieceContextOptions, setPieceLayerOptions,
} from "./constants.mjs";
import { renderSetPieceToolIcon } from "./tool-icons.mjs";
import { formatSetPieceSeconds } from "./playback-renderer.mjs";
import { getSetPieceDrawingActors, getSetPieceDrawingActorLabel } from "./drawing-actors.mjs";

export function renderSetPieceOptions(options = [], value = "") {
  return options.map((option) => `<option value="${escapeSetPieceHtml(option.value)}" ${option.value === value ? "selected" : ""}>${escapeSetPieceHtml(option.label)}</option>`).join("");
}

function renderTextStyleOptions({ field, legend, options, value, drawingId, kind, canEdit }) {
  return `<fieldset class="spr-text-style-field is-${kind}"><legend>${escapeSetPieceHtml(legend)}</legend><div class="spr-text-style-options" role="radiogroup" aria-label="${escapeSetPieceHtml(legend)}">
    ${options.map((option) => `<label class="is-${escapeSetPieceHtml(option.value)}" title="${escapeSetPieceHtml(option.label)}"><input type="radio" name="set-piece-${escapeSetPieceHtml(field)}-${escapeSetPieceHtml(drawingId)}" value="${escapeSetPieceHtml(option.value)}" data-set-piece-drawing-field="${escapeSetPieceHtml(field)}" aria-label="${escapeSetPieceHtml(option.label)}" ${option.value === value ? "checked" : ""} ${canEdit ? "" : "disabled"}><span aria-hidden="true">A</span></label>`).join("")}
  </div></fieldset>`;
}

function getTextSizeLabel(fontSize) {
  if (fontSize <= 1.45) return "Small";
  if (fontSize <= 1.95) return "Compact";
  if (fontSize <= 2.45) return "Medium";
  return "Large";
}

function renderAssignmentScope(ui = {}) {
  return `<div class="spr-assignment-scope" role="group" aria-label="Player change scope">
    <button type="button" data-set-piece-assignment-scope="play" class="${ui.assignmentScope !== "variant" ? "is-active" : ""}" aria-pressed="${ui.assignmentScope !== "variant"}">All variants</button>
    <button type="button" data-set-piece-assignment-scope="variant" class="${ui.assignmentScope === "variant" ? "is-active" : ""}" aria-pressed="${ui.assignmentScope === "variant"}">This variant</button>
  </div>`;
}

function renderInspectorCloseButton() {
  return '<button type="button" class="spr-icon-button spr-inspector-close" data-set-piece-action="close-inspector" aria-label="Close details" title="Close details">×</button>';
}

function renderAssignmentPicker(slotId, play, variant, roster, ui, canEdit) {
  const assignment = getSetPieceAssignment(play, variant, slotId);
  const labels = createSetPiecePlayerLabelMap(roster.map((entry) => entry.player));
  const currentPlayer = roster.find((entry) => entry.id === assignment.profileId);
  const currentMark = currentPlayer ? labels.get(currentPlayer.id) : getSetPieceRoleCode(assignment.role);
  return `<div class="spr-assignment-control">
    <div class="spr-assignment-control-heading"><span>Assigned player</span>${assignment.isVariantOverride ? "<small>Variant override</small>" : "<small>Routine default</small>"}</div>
    ${renderAssignmentScope(ui)}
    <details class="spr-assignment-picker" ${ui.assignmentPickerSlotId === slotId ? "open" : ""}>
      <summary aria-label="Change assigned player">
        <span class="spr-player-option-mark">${escapeSetPieceHtml(currentMark || "R")}</span>
        <span class="spr-player-option-copy"><strong>${escapeSetPieceHtml(currentPlayer?.name || "Unassigned")}</strong><small>${escapeSetPieceHtml(assignment.role)}</small></span>
        <span class="spr-assignment-chevron" aria-hidden="true">⌄</span>
      </summary>
      <div class="spr-assignment-menu" role="menu" aria-label="Choose player for role">
        <button type="button" class="spr-player-option ${!assignment.profileId ? "is-placed" : ""}" data-set-piece-assign-player="" data-set-piece-slot-id="${escapeSetPieceHtml(slotId)}" role="menuitem" ${canEdit ? "" : "disabled"}>
          <span class="spr-player-option-mark is-unassigned">—</span>
          <span class="spr-player-option-copy"><strong>Unassigned</strong><small>Keep the tactical role open</small></span>
          <span class="spr-player-option-state" aria-hidden="true">${!assignment.profileId ? "✓" : ""}</span>
        </button>
        ${roster.map((entry) => {
          const selected = entry.id === assignment.profileId;
          const occupied = getSetPieceAssignedSlot(play, variant, entry.id, slotId);
          return `<button type="button" class="spr-player-option ${selected ? "is-placed" : ""}" data-set-piece-assign-player="${escapeSetPieceHtml(entry.id)}" data-set-piece-slot-id="${escapeSetPieceHtml(slotId)}" role="menuitem" aria-label="Assign ${escapeSetPieceHtml(entry.name)} to ${escapeSetPieceHtml(assignment.role)}" ${canEdit ? "" : "disabled"}>
            <span class="spr-player-option-mark">${escapeSetPieceHtml(labels.get(entry.id) || "P")}</span>
            <span class="spr-player-option-copy"><strong>${escapeSetPieceHtml(entry.name)}</strong><small>${escapeSetPieceHtml(occupied ? `Swap with ${occupied.role}` : entry.position || "Squad player")}</small></span>
            <span class="spr-player-option-state" aria-hidden="true">${selected ? "✓" : occupied ? "⇄" : "＋"}</span>
          </button>`;
        }).join("")}
      </div>
    </details>
  </div>`;
}

function renderAssignmentsOverview(play, variant, roster) {
  const labels = createSetPiecePlayerLabelMap(roster.map((entry) => entry.player));
  return `<div class="spr-inspector-section spr-assignments-overview">
    <div class="spr-inspector-title"><div><p>Routine</p><strong>Assignments</strong></div><div class="spr-inline-actions"><button type="button" class="spr-icon-button" data-set-piece-action="show-plan" aria-label="Back to plan" title="Back to plan">←</button>${renderInspectorCloseButton()}</div></div>
    <p class="spr-assignment-intro">Roles stay fixed. Players can change without changing positions, runs or timing.</p>
    <div class="spr-assignment-list">
      ${(play.assignments || []).map((slot) => {
        const assignment = getSetPieceAssignment(play, variant, slot.slotId);
        const player = roster.find((entry) => entry.id === assignment.profileId);
        return `<button type="button" class="spr-assignment-row" data-set-piece-select-slot="${escapeSetPieceHtml(slot.slotId)}">
          <span class="spr-player-option-mark">${escapeSetPieceHtml(player ? labels.get(player.id) : getSetPieceRoleCode(slot.role))}</span>
          <span class="spr-player-option-copy"><strong>${escapeSetPieceHtml(slot.role)}</strong><small>${escapeSetPieceHtml(player?.name || "Unassigned")}${assignment.isVariantOverride ? " · This variant" : ""}</small></span>
          <span aria-hidden="true">›</span>
        </button>`;
      }).join("") || '<div class="spr-player-menu-empty">Add own players to create tactical roles.</div>'}
    </div>
  </div>`;
}

function renderField(label, field, value, options = {}) {
  const disabled = options.disabled ? "disabled" : "";
  if (options.type === "textarea") {
    return `<label class="spr-field"><span>${label}</span><textarea data-${options.scope || "set-piece-play"}-field="${field}" ${disabled}>${escapeSetPieceHtml(value)}</textarea></label>`;
  }
  if (options.type === "select") {
    return `<label class="spr-field"><span>${label}</span><select data-${options.scope || "set-piece-play"}-field="${field}" ${disabled}>${renderSetPieceOptions(options.options, value)}</select></label>`;
  }
  return `<label class="spr-field"><span>${label}</span><input type="${options.type || "text"}" value="${escapeSetPieceHtml(value)}" data-${options.scope || "set-piece-play"}-field="${field}" ${options.placeholder ? `placeholder="${escapeSetPieceHtml(options.placeholder)}"` : ""} ${options.maxLength !== undefined ? `maxlength="${options.maxLength}"` : ""} ${options.min !== undefined ? `min="${options.min}"` : ""} ${options.max !== undefined ? `max="${options.max}"` : ""} ${options.step !== undefined ? `step="${options.step}"` : ""} ${disabled}></label>`;
}

function renderSubPhaseField(play = {}, canEdit = false) {
  const selected = new Set(play.subPhases || []);
  const onlySelectedValue = selected.size === 1 ? [...selected][0] : "";
  return `<fieldset class="spr-sub-phase-field">
    <legend>Sub-phases</legend>
    <div class="spr-sub-phase-options">
      ${setPieceSubPhaseOptions.map((option) => `<label class="${selected.has(option.value) ? "is-selected" : ""}">
        <input type="checkbox" data-set-piece-sub-phase="${escapeSetPieceHtml(option.value)}" ${selected.has(option.value) ? "checked" : ""} ${canEdit && option.value !== onlySelectedValue ? "" : "disabled"}>
        <span>${escapeSetPieceHtml(option.label)}</span>
      </label>`).join("")}
    </div>
  </fieldset>`;
}

function renderElementInspector(element, play, variant, roster, ui, canEdit, canDelete) {
  const isHome = element.kind === "home-player";
  const isOpponent = element.kind === "opponent";
  const opponentColor = setPieceOpponentColors.has(element.opponentColor)
    ? element.opponentColor
    : DEFAULT_SET_PIECE_OPPONENT_COLOR;
  const assignment = isHome ? getSetPieceAssignment(play, variant, element.id) : null;
  return `<div class="spr-inspector-section">
    <div class="spr-inspector-title"><div><p>${isHome ? "Selected role" : "Selected object"}</p><strong>${escapeSetPieceHtml(isHome ? assignment.role : element.kind === "opponent" ? `Opponent ${element.label}` : "Ball")}</strong></div><div class="spr-inline-actions"><button type="button" class="spr-icon-button is-danger" data-set-piece-action="delete-selection" title="Delete selected (Delete)" aria-label="Delete selected" aria-keyshortcuts="Delete Backspace" ${canDelete ? "" : "disabled"}><span class="spr-tool-icon">${renderSetPieceToolIcon("trash")}</span></button>${renderInspectorCloseButton()}</div></div>
    ${isHome ? renderAssignmentPicker(element.id, play, variant, roster, ui, canEdit) : ""}
    ${isHome ? renderField("Tactical role", "role", assignment.role, { scope: "set-piece-element", disabled: !canEdit }) : ""}
    ${isOpponent ? renderField("Number", "label", element.label || "1", { type: "number", min: 1, max: 99, scope: "set-piece-element", disabled: !canEdit }) : ""}
    ${isOpponent ? `<fieldset class="spr-opponent-color-field"><legend>Marker color</legend><div class="spr-opponent-color-options" role="radiogroup" aria-label="Opponent color">
      ${setPieceOpponentColorOptions.map((option) => `<label class="is-${option.value}" title="${escapeSetPieceHtml(option.label)}"><input type="radio" name="set-piece-opponent-color-${escapeSetPieceHtml(element.id)}" value="${option.value}" data-set-piece-element-field="opponentColor" aria-label="${escapeSetPieceHtml(`${option.label} opponent marker`)}" ${option.value === opponentColor ? "checked" : ""} ${canEdit ? "" : "disabled"}><span aria-hidden="true">1</span></label>`).join("")}
    </div></fieldset>` : ""}
    ${isOpponent ? `<label class="spr-toggle-field"><span><strong>Show number</strong><small>Turn off for color only</small></span><input type="checkbox" data-set-piece-element-field="showNumber" aria-label="Show number on board" ${element.showNumber !== false ? "checked" : ""} ${canEdit ? "" : "disabled"}></label>` : ""}
    ${renderField("Instruction", "instruction", element.instruction, { type: "textarea", scope: "set-piece-element", disabled: !canEdit })}
    <div class="spr-timing-summary" aria-label="Action timing"><span><small>Starts</small><strong>${formatSetPieceSeconds(element.delayMs)}</strong></span><span><small>Moves</small><strong>${formatSetPieceSeconds(element.durationMs)}</strong></span></div>
    <div class="spr-field-grid">
      ${renderField("Delay (ms)", "delayMs", element.delayMs, { type: "number", min: 0, max: 10000, step: 100, scope: "set-piece-element", disabled: !canEdit })}
      ${renderField("Movement (ms)", "durationMs", element.durationMs, { type: "number", min: 100, max: 10000, step: 100, scope: "set-piece-element", disabled: !canEdit })}
    </div>
  </div>`;
}

function renderDrawingInspector(drawing, phase, canEdit, canDelete) {
  const actors = getSetPieceDrawingActors(phase, drawing.type);
  const zoneColor = setPieceZoneColors.has(drawing.zoneColor) ? drawing.zoneColor : DEFAULT_SET_PIECE_ZONE_COLOR;
  const isText = drawing.type === "text";
  const fontSize = Number(drawing.fontSize || DEFAULT_SET_PIECE_TEXT_FONT_SIZE);
  const textColor = drawing.textColor || DEFAULT_SET_PIECE_TEXT_COLOR;
  const textBackground = drawing.textBackground || DEFAULT_SET_PIECE_TEXT_BACKGROUND;
  const actorField = actors.length ? `<label class="spr-field"><span>Linked actor</span><select data-set-piece-drawing-field="actorId" ${canEdit ? "" : "disabled"}>
    <option value="">Unlinked</option>
    ${actors.map((actor) => `<option value="${escapeSetPieceHtml(actor.id)}" ${actor.id === drawing.actorId ? "selected" : ""}>${escapeSetPieceHtml(getSetPieceDrawingActorLabel(actor))}</option>`).join("")}
  </select><small>The route follows this player or the ball during playback.</small></label>` : "";
  return `<div class="spr-inspector-section">
    <div class="spr-inspector-title"><div><p>${isText ? "Annotation" : "Movement"}</p><strong>${isText ? "Text" : escapeSetPieceHtml(drawing.type)}</strong></div><div class="spr-inline-actions"><button type="button" class="spr-icon-button is-danger" data-set-piece-action="delete-selection" title="Delete selected (Delete)" aria-label="Delete selected" aria-keyshortcuts="Delete Backspace" ${canDelete ? "" : "disabled"}><span class="spr-tool-icon">${renderSetPieceToolIcon("trash")}</span></button>${renderInspectorCloseButton()}</div></div>
    ${actorField}
    ${renderField(isText ? "Text" : "Label", "label", drawing.label, { scope: "set-piece-drawing", placeholder: isText ? "Type a tactical note" : "", maxLength: 80, disabled: !canEdit })}
    ${isText ? `<label class="spr-field spr-text-size-field"><span>Text size <output>${escapeSetPieceHtml(getTextSizeLabel(fontSize))}</output></span><input type="range" min="${MIN_SET_PIECE_TEXT_FONT_SIZE}" max="${MAX_SET_PIECE_TEXT_FONT_SIZE}" step="0.05" value="${fontSize}" data-set-piece-drawing-field="fontSize" aria-label="Text size" ${canEdit ? "" : "disabled"}><small>Keep notes compact on the pitch; increase only for presentation emphasis.</small></label>
    ${renderTextStyleOptions({ field: "textColor", legend: "Text color", options: setPieceTextColorOptions, value: textColor, drawingId: drawing.id, kind: "text", canEdit })}
    ${renderTextStyleOptions({ field: "textBackground", legend: "Background", options: setPieceTextBackgroundOptions, value: textBackground, drawingId: drawing.id, kind: "background", canEdit })}` : ""}
    ${drawing.type === "zone" ? `<fieldset class="spr-zone-color-field"><legend>Zone color</legend><div class="spr-zone-color-options" role="radiogroup" aria-label="Zone color">
      ${setPieceZoneColorOptions.map((option) => `<label class="is-${option.value}" title="${escapeSetPieceHtml(option.label)}"><input type="radio" name="set-piece-zone-color" value="${option.value}" data-set-piece-drawing-field="zoneColor" aria-label="${escapeSetPieceHtml(`${option.label} zone`)}" ${option.value === zoneColor ? "checked" : ""} ${canEdit ? "" : "disabled"}><span aria-hidden="true"></span></label>`).join("")}
    </div></fieldset>` : ""}
    ${!["zone", "text"].includes(drawing.type) ? renderField("Curve", "curve", drawing.curve, { type: "range", min: -36, max: 36, scope: "set-piece-drawing", disabled: !canEdit }) : ""}
  </div>`;
}

function renderGroupInspector(selectionCount, canDelete) {
  return `<div class="spr-inspector-section spr-group-inspector">
    <div class="spr-inspector-title"><div><p>Selection</p><strong>${selectionCount} objects</strong></div><div class="spr-inline-actions"><button type="button" class="spr-icon-button is-danger" data-set-piece-action="delete-selection" title="Delete selected (Delete)" aria-label="Delete selected" aria-keyshortcuts="Delete Backspace" ${canDelete ? "" : "disabled"}><span class="spr-tool-icon">${renderSetPieceToolIcon("trash")}</span></button>${renderInspectorCloseButton()}</div></div>
    <p class="spr-inspector-guidance">Drag any selected object to move the complete group. Hold Shift to add or remove objects.</p>
  </div>`;
}

function renderPlanInspector(play, variant, phase, ui, canEdit, canDelete) {
  return `<div class="spr-inspector-section">
    <div class="spr-inspector-title"><div><p>Plan</p><strong data-set-piece-live-text="play-title">${escapeSetPieceHtml(play.title)}</strong></div><div class="spr-inline-actions"><button type="button" class="spr-icon-button" data-set-piece-action="duplicate-play" title="Duplicate plan" aria-label="Duplicate plan" ${canEdit ? "" : "disabled"}>⧉</button>${renderInspectorCloseButton()}</div></div>
    ${renderField("Title", "title", play.title, { disabled: !canEdit })}
    <div class="spr-field-grid">
      ${renderField("Restart", "restart", play.restart, { type: "select", options: setPieceRestartOptions, disabled: !canEdit })}
      ${renderField("Moment", "moment", play.moment, { type: "select", options: setPieceMomentOptions, disabled: !canEdit })}
    </div>
    ${renderSubPhaseField(play, canEdit)}
    ${renderField("Context", "context", play.context, { type: "select", options: setPieceContextOptions, disabled: !canEdit })}
    <div class="spr-field-grid">
      ${renderField("Date", "scheduledFor", play.scheduledFor, { type: "date", disabled: !canEdit })}
      ${renderField("Opponent", "opponent", play.opponent, { disabled: !canEdit })}
    </div>
    ${renderField("Objective", "objective", play.objective, { type: "textarea", disabled: !canEdit })}
  </div>
  <div class="spr-inspector-section">
    <div class="spr-inspector-title"><div><p>Variant</p><strong data-set-piece-live-text="variant-title">${escapeSetPieceHtml(variant.title)}</strong></div>${play.variants.length > 1 ? `<button type="button" class="spr-icon-button is-danger" data-set-piece-action="delete-variant" title="Delete variant" aria-label="Delete variant" ${canDelete ? "" : "disabled"}>⌫</button>` : ""}</div>
    ${renderField("Variant name", "title", variant.title, { scope: "set-piece-variant", disabled: !canEdit })}
    ${renderField("Opponent trigger", "trigger", variant.trigger, { type: "textarea", scope: "set-piece-variant", disabled: !canEdit })}
  </div>
  <div class="spr-inspector-section">
    <div class="spr-inspector-title"><div><p>Phase</p><strong data-set-piece-live-text="phase-title">${escapeSetPieceHtml(phase.title)}</strong></div><div class="spr-inline-actions"><button type="button" class="spr-icon-button" data-set-piece-action="move-phase-left" title="Move phase left" aria-label="Move phase left" ${canEdit ? "" : "disabled"}>←</button><button type="button" class="spr-icon-button" data-set-piece-action="move-phase-right" title="Move phase right" aria-label="Move phase right" ${canEdit ? "" : "disabled"}>→</button>${variant.phases.length > 1 ? `<button type="button" class="spr-icon-button is-danger" data-set-piece-action="delete-phase" title="Delete phase" aria-label="Delete phase" ${canDelete ? "" : "disabled"}>⌫</button>` : ""}</div></div>
    ${renderField("Phase name", "title", phase.title, { scope: "set-piece-phase", disabled: !canEdit })}
    ${renderField("Cue", "cue", phase.cue, { type: "textarea", scope: "set-piece-phase", disabled: !canEdit })}
    <div class="spr-field-grid">
      ${renderField("Transition ms", "durationMs", phase.durationMs, { type: "number", min: 250, max: 10000, scope: "set-piece-phase", disabled: !canEdit })}
      ${renderField("Hold ms", "holdMs", phase.holdMs, { type: "number", min: 0, max: 5000, scope: "set-piece-phase", disabled: !canEdit })}
    </div>
  </div>
  <div class="spr-inspector-section">
    <div class="spr-inspector-title"><div><p>View</p><strong>Layers</strong></div><label class="spr-ghost-toggle"><input type="checkbox" data-set-piece-ghost ${ui.showGhost ? "checked" : ""}> Ghost</label></div>
    <div class="spr-layer-list">${setPieceLayerOptions.map((layer) => `<label><input type="checkbox" data-set-piece-layer="${layer.value}" ${ui.layers.has(layer.value) ? "checked" : ""}><span>${layer.label}</span></label>`).join("")}</div>
    <label class="spr-pitch-guide-toggle"><input type="checkbox" data-set-piece-pitch-guides ${ui.showPitchGuides ? "checked" : ""}><span><strong>Analysis guides</strong><small>Show corridor and channel reference lines</small></span></label>
  </div>
  <button type="button" class="spr-delete-plan" data-set-piece-action="delete-play" ${canDelete ? "" : "disabled"}>Delete set piece</button>`;
}

export function renderInspector(play, variant, phase, roster, ui, canEdit, canDelete) {
  if (!play || !variant || !phase) return '<aside class="spr-inspector"></aside>';
  const drawingSelectionCount = ui.selectedDrawingIds?.size || (ui.selectedDrawingId ? 1 : 0);
  const selectionCount = (ui.selectedElementIds?.size || 0) + drawingSelectionCount;
  const selectedElement = phase.elements.find((element) => ui.selectedElementIds.has(element.id));
  const selectedDrawing = phase.drawings.find((drawing) => drawing.id === ui.selectedDrawingId);
  const content = ui.showAssignments
    ? renderAssignmentsOverview(play, variant, roster)
    : selectionCount > 1
      ? renderGroupInspector(selectionCount, canDelete)
    : selectedElement
    ? renderElementInspector(selectedElement, play, variant, roster, ui, canEdit, canDelete)
    : selectedDrawing
      ? renderDrawingInspector(selectedDrawing, phase, canEdit, canDelete)
      : renderPlanInspector(play, variant, phase, ui, canEdit, canDelete);
  return `<aside class="spr-inspector" aria-label="Set piece inspector">${content}</aside>`;
}
