import { formatTacticalArea } from "./session-planner-visual-measurements.mjs";
import { trainingViewStyle } from "./tactical-training-view.mjs";
import { visibleTacticalMarkers } from "./session-planner-tactical-player-identity.mjs";
import { renderReadonlyTacticalPlayback } from "./session-planner-readonly-playback-renderer.mjs";

export function createSessionPlannerVisualPreview({
  clamp, cloneSessionPlannerTacticalElement, createSessionPlannerLineElement, escapeHtml,
  getSessionPlannerTacticalPitchModeOption, getSessionPlannerTacticalRenderStrokeWidth,
  getSessionPlannerTacticalSelectedElementIds, getSessionPlannerVisualElementId, getState,
  normalizeSessionPlannerTacticalPitchMode, renderSelectionBox, renderSessionPlannerTacticalHtmlElement,
  renderSessionPlannerTacticalMeasurementLabels, renderSessionPlannerTacticalNumberPicker,
  renderSessionPlannerTacticalPendingMarkers, renderSessionPlannerTacticalRotationHandle,
  renderSessionPlannerTacticalSelectionHandles, renderSessionPlannerTacticalSvgElement,
  showEditorStatusBesideGoal, tacticalToolLabels, getPlayerProfilesState,
}) {
  function renderTacticalboardStatus({ pitchLabel = "", placement = "" } = {}) {
    const activeToolLabel = tacticalToolLabels.get(getState().tool) || "Tool";
    const selectedLabel = `${getSessionPlannerTacticalSelectedElementIds().length} selected`;
    return `
    <div class="session-tacticalboard-status-strip${placement ? ` ${placement}` : ""}" role="group" aria-label="Board state">
      <span data-session-tactical-active-tool-label>${escapeHtml(activeToolLabel)}</span>
      <span data-session-tactical-selected-label aria-live="polite">${escapeHtml(selectedLabel)}</span>
      ${pitchLabel ? `<span data-session-tactical-pitch-label>${escapeHtml(pitchLabel)}</span>` : ""}
    </div>
  `;
  }

  function renderFixedPitchGoal(end) {
    return `<div class="session-pitch-goal session-pitch-goal-${end} session-pitch-goal-photo" aria-hidden="true">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
      <image href="assets/set-pieces/pitch-goal-reference.png" width="100" height="100" preserveAspectRatio="none"></image>
    </svg>
  </div>`;
  }

  function renderSessionPlannerPitchDiagram(diagram = "empty", options = {}) {
    const markersByDiagram = {
      empty: [],
      "possession-lanes": [
        [13, 46, "blue"], [22, 40, "blue"], [33, 50, "blue"], [43, 44, "blue"], [54, 52, "blue"], [68, 58, "blue"],
        [18, 60, "red"], [31, 67, "red"], [42, 62, "red"], [56, 69, "red"], [75, 64, "red"], [46, 38, "red"],
        [26, 30, "ball"],
      ],
      "build-up": [
        [16, 76, "blue"], [28, 64, "blue"], [42, 72, "blue"], [55, 58, "blue"], [68, 68, "blue"],
        [34, 48, "red"], [50, 44, "red"], [66, 48, "red"], [44, 62, "ball"],
      ],
      "final-third": [
        [18, 44, "blue"], [31, 38, "blue"], [45, 45, "blue"], [58, 34, "blue"], [72, 50, "blue"],
        [35, 55, "red"], [50, 58, "red"], [66, 56, "red"], [22, 44, "ball"],
      ],
    };
    const resolvedDiagram = markersByDiagram[diagram] ? diagram : "empty";
    const markers = markersByDiagram[resolvedDiagram];
    const isEmptyDiagram = resolvedDiagram === "empty";
    const pitchMode = normalizeSessionPlannerTacticalPitchMode(options.pitchMode);
    const pitchModeOption = getSessionPlannerTacticalPitchModeOption(pitchMode);
    const isLandscape = Boolean(options.landscape || pitchModeOption.landscape);
    return `
    <div class="session-pitch-diagram session-pitch-diagram-${escapeHtml(resolvedDiagram)} session-pitch-diagram-mode-${escapeHtml(pitchMode)}${isLandscape ? " session-pitch-diagram-landscape" : ""}" aria-label="Exercise pitch diagram">
      ${options.hasTopGoal ? "" : renderFixedPitchGoal("top")}
      ${options.showStatusBesideGoal ? renderTacticalboardStatus({ placement: "is-beside-goal" }) : ""}
      ${renderFixedPitchGoal("bottom")}
      <div class="session-pitch-box session-pitch-box-top"></div>
      <div class="session-pitch-box session-pitch-box-bottom"></div>
      <div class="session-pitch-goal-area session-pitch-goal-area-top"></div>
      <div class="session-pitch-goal-area session-pitch-goal-area-bottom"></div>
      <span class="session-pitch-penalty-spot session-pitch-penalty-spot-top"></span>
      <span class="session-pitch-penalty-spot session-pitch-penalty-spot-bottom"></span>
      <div class="session-pitch-halfway-edge session-pitch-halfway-edge-top"></div>
      <div class="session-pitch-halfway-edge session-pitch-halfway-edge-bottom"></div>
      <div class="session-pitch-circle"></div>
      ${
          isEmptyDiagram
            ? ""
            : `
<div class="session-pitch-zone"></div>
<div class="session-pitch-dashed session-pitch-dashed-top"></div>
<div class="session-pitch-dashed session-pitch-dashed-bottom"></div>
<div class="session-mini-goal" style="left: 24%; top: 30%;"></div>
<div class="session-mini-goal" style="left: 48%; top: 30%;"></div>
<div class="session-mini-goal" style="left: 72%; top: 30%;"></div>
<div class="session-mini-goal" style="left: 24%; top: 78%;"></div>
<div class="session-mini-goal" style="left: 48%; top: 78%;"></div>
<div class="session-mini-goal" style="left: 72%; top: 78%;"></div>
`
        }
      ${markers
          .map(([left, top, team]) => `
<span
class="session-player-marker session-player-marker-${escapeHtml(team)}"
style="left: ${left}%; top: ${top}%;"
></span>
`)
          .join("")}
    </div>
  `;
  }

  function renderSessionPlannerExerciseVisual(block, options = {}) {
    if (!block) {
      return "";
    }
    const elementsSource = Array.isArray(block.tacticalElements)
      ? block.tacticalElements.map(cloneSessionPlannerTacticalElement)
      : [];
    const elements = visibleTacticalMarkers(elementsSource, getPlayerProfilesState);
    const pitchMode = normalizeSessionPlannerTacticalPitchMode(block.tacticalPitchMode);
    const pitchModeOption = getSessionPlannerTacticalPitchModeOption(pitchMode);
    const trainingView = block.visualImage ? "" : trainingViewStyle(elements, block.tacticalFrames);
    const trainingArea = trainingView && elements.find((item) => item.type === "dashed-zone" && item.label === "Training area");
    const showStatusOnPitch = options.editor && showEditorStatusBesideGoal;
    const showStatusBesideGoal = showStatusOnPitch && !trainingView && !block.visualImage && !pitchModeOption.landscape && pitchMode !== "defending-half";
    const selectedElement =
  options.editor && getState().selectedElementId
    ? elements.find((element) => element.id === getState().selectedElementId)
    : null;
    const arrowId = getSessionPlannerVisualElementId(block);
    const freehandPreview =
  options.editor && getState().freehandState?.points?.length > 1
    ? getState().freehandState.points
      .map((point, index) => `${index === 0 ? "M" : "L"} ${clamp(point.x, 0, 100)} ${clamp(point.y, 0, 100)}`)
      .join(" ")
    : "";
    const draftLineElement =
  options.editor &&
  getState().draftLineState?.startPoint &&
  getState().draftLineState?.currentPoint
    ? {
        ...createSessionPlannerLineElement(
          getState().draftLineState.type,
          getState().draftLineState.startPoint,
          getState().draftLineState.currentPoint
        ),
        id: "session-tactical-draft-line",
        preview: true,
      }
    : null;
    const classNames = [
      "session-visual-board",
      trainingView ? "session-training-view" : "",
      block.visualImage ? "has-uploaded-image" : "",
      options.large ? "session-visual-board-large" : "",
      options.editor ? "session-visual-board-editor" : "",
      options.printRotated ? "session-visual-board-print-rotated" : "",
      options.landscape ? "session-visual-board-print-landscape" : "",
      pitchModeOption.landscape ? "session-visual-board-landscape" : "",
  `session-visual-board-mode-${pitchMode}`,
    ].filter(Boolean).join(" ");
    return `
    <div
      class="${classNames}"${trainingView ? ` style="${trainingView};--training-ratio:${pitchModeOption.dimensions.x / pitchModeOption.dimensions.y}"` : ""}
      aria-label="Exercise tactical visual"
    >
      ${trainingArea ? `<span class="session-training-measure">${formatTacticalArea(trainingArea, pitchModeOption.dimensions)}</span>` : ""}
      ${showStatusOnPitch && !showStatusBesideGoal ? renderTacticalboardStatus({ placement: "is-pitch-corner" }) : ""}
      <div class="session-visual-board-surface" ${options.editor ? 'data-session-tactical-canvas tabindex="0" role="group" aria-label="Tactical board canvas"' : ""}>
        ${
            block.visualImage
              ? `<img class="session-visual-image" src="${escapeHtml(block.visualImage)}" alt="Exercise visual" />`
              : renderSessionPlannerPitchDiagram(block.diagram, {
                landscape: options.landscape,
                pitchMode,
                // An editable goal at the top line already represents this goal.
                hasTopGoal: trainingView && elements.some(item => item.type === "big-goal"
                  && Math.abs(item.x - 50) < 1 && item.y < 3 && !item.rotation),
                showStatusBesideGoal,
              })
          }
        <svg class="session-tactical-svg-layer" viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="Drawn tactical elements">
          <defs>
            <marker id="${escapeHtml(arrowId)}" markerWidth="6" markerHeight="6" refX="5.45" refY="3" orient="auto" markerUnits="strokeWidth" viewBox="0 0 6 6">
              <path d="M0.75,0.6 L5.45,3 L0.75,5.4 Z" fill="context-stroke" stroke="context-stroke" stroke-width="0.22" stroke-linejoin="round"></path>
            </marker>
          </defs>
          ${elements.map((element) => renderSessionPlannerTacticalSvgElement(element, arrowId)).join("")}
          ${draftLineElement ? renderSessionPlannerTacticalSvgElement(draftLineElement, arrowId) : ""}
          ${
              freehandPreview
                ? `<path class="session-tactical-freehand session-tactical-freehand-preview" d="${escapeHtml(freehandPreview)}" stroke="${escapeHtml(getState().color)}" stroke-width="${getSessionPlannerTacticalRenderStrokeWidth(getState().lineWidth)}"></path>`
                : ""
            }
          ${options.editor ? renderSelectionBox() : ""}
        </svg>
        <div class="session-tactical-html-layer">
          ${elements.map((element) => renderSessionPlannerTacticalHtmlElement(element, options)).join("")}
          ${options.editor ? renderSessionPlannerTacticalMeasurementLabels([selectedElement, draftLineElement]) : ""}
          ${selectedElement ? renderSessionPlannerTacticalSelectionHandles(selectedElement) : ""}
          ${selectedElement ? renderSessionPlannerTacticalRotationHandle(selectedElement) : ""}
          ${options.editor ? renderSessionPlannerTacticalPendingMarkers() : ""}
          ${options.editor ? renderSessionPlannerTacticalNumberPicker(elements) : ""}
        </div>
      </div>
    </div>
  `;
  }
  function renderSessionPlannerActionIcon(name) {
    const icons = {
      clock: `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9"></circle>
        <path d="M12 7v5l3 2"></path>
      </svg>
    `,
      print: `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M6 8V3h12v5m0 9h2a1 1 0 0 0 1-1v-6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a1 1 0 0 0 1 1h2m0-3h12v7H6Z"></path>
        <path d="M17 11h1"></path>
      </svg>
    `,
      eye: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12Z"></path>
        <circle cx="12" cy="12" r="3.1"></circle>
      </svg>
    `,
      pencil: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4.5 19.5l4.1-.9 10-10a2.2 2.2 0 0 0-3.1-3.1l-10 10-.9 4Z"></path>
        <path d="M13.8 7.2l3 3"></path>
      </svg>
    `,
      upload: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 15V4"></path>
        <path d="M7.5 8.5 12 4l4.5 4.5"></path>
        <path d="M5 15v4.5h14V15"></path>
      </svg>
    `,
      copy: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="8" y="8" width="12" height="12" rx="2"></rect>
        <path d="M16 4H6a2 2 0 0 0-2 2v10"></path>
      </svg>
    `,
      paste: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 5H6a2 2 0 0 0-2 2v13h16V7a2 2 0 0 0-2-2h-2"></path>
        <rect x="8" y="3" width="8" height="5" rx="1.5"></rect>
        <path d="M8 12h8m-8 4h6"></path>
      </svg>
    `,
      clearBoard: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2"></rect>
        <path d="m9 9 6 6m0-6-6 6"></path>
      </svg>
    `,
    };
    return icons[name] ?? "";
  }
  function renderSessionPlannerVisualPreviewOverlay(block, { readOnlyPlayback = false } = {}) {
    if (!getState().visualPreviewOpen || !block) {
      return "";
    }
    return `
    <div class="session-library-overlay session-visual-preview-overlay" data-session-visual-preview-overlay>
      <section class="session-library-modal session-visual-modal${readOnlyPlayback ? " has-readonly-playback" : ""}" role="dialog" aria-modal="true" aria-label="Exercise visual preview">
        <header class="session-library-modal-head">
          <div>
            ${readOnlyPlayback ? "" : "<span>Preview</span>"}
            <h2>${escapeHtml(block.title || "Exercise Visual")}</h2>
          </div>
          <button type="button" class="session-library-close-button" data-session-close-visual-preview aria-label="Close preview">Close</button>
        </header>
        ${readOnlyPlayback ? renderReadonlyTacticalPlayback(block, renderSessionPlannerExerciseVisual) : renderSessionPlannerExerciseVisual(block, { large: true })}
      </section>
    </div>
  `;
  }

  return {
    renderSessionPlannerActionIcon, renderSessionPlannerExerciseVisual, renderSessionPlannerPitchDiagram,
    renderSessionPlannerVisualPreviewOverlay, renderTacticalboardStatus,
  };
}
