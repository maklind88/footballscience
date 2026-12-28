import { pitchGoalId } from "./session-planner-tactical-pitch-goals.mjs";
import { areaLabel, trainingArea } from "../tactical-board/training-area.mjs";
import { tacticalStrokeKind } from "./session-planner-tactical-strokes.mjs";
import { renderTacticalGoalPhoto } from "./session-planner-tactical-symbols.mjs";
import { visibleTacticalMarkers } from "./session-planner-tactical-player-identity.mjs";
import { renderReadonlyTacticalPlayback } from "./session-planner-readonly-playback-renderer.mjs";

export function createSessionPlannerVisualPreview({
  clamp, cloneSessionPlannerTacticalElement, createSessionPlannerLineElement, escapeHtml,
  getSessionPlannerTacticalPitchModeOption, getSessionPlannerTacticalRenderStrokeWidth,
  getSessionPlannerVisualElementId, getState,
  normalizeSessionPlannerTacticalPitchMode, renderSelectionBox, renderSessionPlannerTacticalHtmlElement,
  renderSessionPlannerTacticalMeasurementLabels, renderSessionPlannerTacticalNumberPicker,
  renderSessionPlannerTacticalPendingMarkers, renderSessionPlannerTacticalRotationHandle,
  renderSessionPlannerTacticalSelectionHandles, renderSessionPlannerTacticalSvgElement,
  getPlayerProfilesState, plannerToolbox,
}) {
  function renderFixedPitchGoal(end, options, landscape) {
    const side = landscape ? (end === "top" ? "left" : "right") : end;
    const attributes = options.editor && plannerToolbox
      ? `data-session-pitch-goal="${end}" role="button" tabindex="0" aria-label="Move ${side} pitch goal" title="Drag onto the pitch or press Enter. Delete to reset."`
      : 'aria-hidden="true"';
    return `<div class="session-pitch-goal session-pitch-goal-${end} session-pitch-goal-photo" ${attributes}>
    ${renderTacticalGoalPhoto(plannerToolbox)}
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
      ${options.hasTopGoal ? "" : renderFixedPitchGoal("top", options, isLandscape)}
      ${options.hasBottomGoal ? "" : renderFixedPitchGoal("bottom", options, isLandscape)}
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
    const area = trainingArea(block.trainingArea);
    const pitchMode = normalizeSessionPlannerTacticalPitchMode(block.tacticalPitchMode);
    const pitchModeOption = getSessionPlannerTacticalPitchModeOption(pitchMode);
    const dimensions = area || pitchModeOption.dimensions;
    const markerOptions = area ? { ...options, trainingArea: area } : options;
    const selectedElement =
  options.editor && getState().selectedElementId
    ? elements.find((element) => element.id === getState().selectedElementId)
    : null;
    const arrowId = options.playbackMarkerId || getSessionPlannerVisualElementId(block);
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
    const measurements = elements.filter(element => tacticalStrokeKind(element) === "measure");
    if (options.editor) {
      if (selectedElement && !measurements.includes(selectedElement)) measurements.push(selectedElement);
      if (draftLineElement) measurements.push(draftLineElement);
    }
    const classNames = [
      "session-visual-board",
      block.visualImage ? "has-uploaded-image" : "",
      options.large ? "session-visual-board-large" : "",
      options.editor ? "session-visual-board-editor" : "",
      options.printRotated ? "session-visual-board-print-rotated" : "",
      options.landscape ? "session-visual-board-print-landscape" : "",
      !area && pitchModeOption.landscape ? "session-visual-board-landscape" : "",
      area ? "session-visual-board-training" : `session-visual-board-mode-${pitchMode}`,
    ].filter(Boolean).join(" ");
    return `
    <div
      class="${classNames}"
      ${area ? `data-training-width="${area.x}" data-training-height="${area.y}"
        style="--idp-pitch-ratio:${area.x} / ${area.y}; aspect-ratio:var(--idp-pitch-ratio); --training-metre:${100 / area.x}%"` : ""}
      aria-label="Exercise tactical visual"
    >
      ${area && !options.editor ? `<span class="session-training-area-label">${areaLabel(area)}</span>` : ""}
      <div class="session-visual-board-surface" ${options.editor ? 'data-session-tactical-canvas tabindex="0" role="group" aria-label="Tactical board canvas"' : ""}>
        ${
            block.visualImage
              ? `<img class="session-visual-image" src="${escapeHtml(block.visualImage)}" alt="Exercise visual" />`
              : area ? `<div class="session-training-pitch" aria-label="Training area ${areaLabel(area)}"></div>`
              : renderSessionPlannerPitchDiagram(block.diagram, {
                landscape: options.landscape,
                pitchMode,
                editor: options.editor,
                // Older imported drills may already have a net on the top line.
                hasTopGoal: elements.some(item => item.type === "big-goal" && (
                  item.id === pitchGoalId("top") ||
                  (item.id !== pitchGoalId("bottom") && Math.abs(item.x - 50) < 1 && item.y < 3 && !item.rotation)
                )),
                hasBottomGoal: elements.some(item => item.type === "big-goal" && item.id === pitchGoalId("bottom")),
              })
          }
        <svg class="session-tactical-svg-layer" viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="Drawn tactical elements">
          <defs>
            <marker id="${escapeHtml(arrowId)}" markerWidth="6" markerHeight="6" refX="5.45" refY="3" orient="auto" markerUnits="strokeWidth" viewBox="0 0 6 6">
              <path d="M0.75,0.6 L5.45,3 L0.75,5.4 Z" fill="context-stroke" stroke="context-stroke" stroke-width="0.22" stroke-linejoin="round"></path>
            </marker>
          </defs>
          ${elements.map((element) => renderSessionPlannerTacticalSvgElement(element, arrowId, dimensions)).join("")}
          ${draftLineElement ? renderSessionPlannerTacticalSvgElement(draftLineElement, arrowId, dimensions) : ""}
          ${
              freehandPreview
                ? `<path class="session-tactical-freehand session-tactical-freehand-preview" d="${escapeHtml(freehandPreview)}" stroke="${escapeHtml(getState().color)}" stroke-width="${getSessionPlannerTacticalRenderStrokeWidth(getState().lineWidth)}"></path>`
                : ""
            }
          ${options.editor ? renderSelectionBox() : ""}
        </svg>
        <div class="session-tactical-html-layer">
          ${elements.map((element) => renderSessionPlannerTacticalHtmlElement(element, markerOptions)).join("")}
          ${renderSessionPlannerTacticalMeasurementLabels(measurements, dimensions)}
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
    renderSessionPlannerVisualPreviewOverlay,
  };
}
