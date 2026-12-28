import { defaultClamp } from "./session-planner-defaults.mjs";
import { areaLabel, trainingArea } from "../tactical-board/training-area.mjs";
import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { normalizeTacticalPlayerLabel } from "./session-planner-tactical-player-identity.mjs";
import { renderTacticalFootball } from "./session-planner-tactical-symbols.mjs";
import {
  renderTacticalPlaybackControls,
  renderTacticalPlaybackIcon,
} from "./session-planner-tactical-playback-renderer.mjs";
import { createSessionPlannerVisualElements } from "./session-planner-visual-elements.mjs";
import { createSessionPlannerVisualMeasurements } from "./session-planner-visual-measurements.mjs";
import { createSessionPlannerVisualHandles } from "./session-planner-visual-handles.mjs";
import { createSessionPlannerVisualPreview } from "./session-planner-visual-preview.mjs";
import { isSessionPlannerTacticalLineTool } from "./session-planner-tactical-placement-helpers.mjs";
import { createPlannerToolGroups, renderPlannerToolIcon, renderTacticalTools } from "./session-planner-tactical-toolbox.mjs";

const tacticalToolGroups = [
  {
    id: "players",
    label: "Players",
    tools: [
      ["blue-player", "Blue"],
      ["red-player", "Red"],
      ["neutral-player", "Neutral"],
      ["ball", "Ball"],
      ["coach", "Coach"],
    ],
  },
  {
    id: "equipment",
    label: "Equipment",
    tools: [
      ["cone", "Cone"],
      ["mini-goal", "Goal"],
      ["big-goal", "11v11 Goal"],
      ["mannequin", "Dummy"],
      ["pole", "Pole"],
      ["gate", "Gate"],
    ],
  },
  {
    id: "draw",
    label: "Draw",
    tools: [
      ["arrow", "Arrow"],
      ["pass", "Pass"],
      ["run", "Run"],
      ["line", "Line"],
      ["curve", "Curve"],
      ["freehand", "Free"],
      ["text", "Text"],
      ["remove", "Erase"],
    ],
  },
  {
    id: "shapes",
    label: "Shapes",
    tools: [
      ["dashed-line", "Dashed Line"],
      ["zone", "Zone"],
      ["dashed-zone", "Dashed Box"],
      ["ellipse", "Circle"],
    ],
  },
];
const defaultToolLabels = new Map(tacticalToolGroups.flatMap(({ tools }) => tools));
const trainingToolGroups = tacticalToolGroups.map(group => group.id === "draw"
  ? { ...group, tools: [...group.tools, ["measure", "Measure"]] } : group);
const plannerToolLabels = new Map([
  ...defaultToolLabels, ["freehand", "Freehand"], ["dashed-line", "Dashed line"],
  ["dashed-zone", "Dashed box"], ["ball-pile", "Ball pile"],
  ["dribble", "Dribble"], ["shot", "Shot"], ["measure", "Measure"],
  ["lofted", "Lofted pass"], ["cross", "Cross"], ["hurdle", "Hurdle"], ["ladder", "Agility ladder"],
]);
const plannerGroups = createPlannerToolGroups(tacticalToolGroups, plannerToolLabels);

function defaultNoop() {
  return "";
}

function defaultState() {
  return {
    visualPreviewOpen: false,
    tacticalboardOpen: false,
    tool: "blue-player",
    color: "#0d4f86",
    lineWidth: 0.25,
    lineStyle: "solid",
    pendingPoint: null,
    selectedElementId: "",
    draftLineState: null,
    freehandState: null,
  };
}

export function createSessionPlannerVisualRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const clamp = typeof options.clamp === "function" ? options.clamp : defaultClamp;
  const getState = typeof options.getState === "function" ? options.getState : defaultState;
  const getPitchModeOptions =
    typeof options.getPitchModeOptions === "function"
      ? options.getPitchModeOptions
      : () => [{ key: "full", label: "Full pitch", dimensions: { x: 65, y: 105 }, landscape: false }];
  const normalizeSessionPlannerTacticalPitchMode =
    typeof options.normalizeTacticalPitchMode === "function"
      ? options.normalizeTacticalPitchMode
      : (value) => String(value || "full").trim() || "full";
  const getSessionPlannerTacticalPitchModeOption =
    typeof options.getTacticalPitchModeOption === "function"
      ? options.getTacticalPitchModeOption
      : (mode) => getPitchModeOptions().find((option) => option.key === normalizeSessionPlannerTacticalPitchMode(mode)) ?? getPitchModeOptions()[0];
  const isSessionPlannerTacticalElementSelected =
    typeof options.isTacticalElementSelected === "function" ? options.isTacticalElementSelected : () => false;
  const isSessionPlannerTacticalPlayerType =
    typeof options.isTacticalPlayerType === "function"
      ? options.isTacticalPlayerType
      : (type = "") => type === "blue-player" || type === "red-player" || type === "neutral-player";
  const normalizeTacticalColor =
    typeof options.normalizeTacticalColor === "function"
      ? options.normalizeTacticalColor
      : (value, fallback = "#111827") => (/^#[0-9a-f]{3,8}$/i.test(String(value || "").trim()) ? String(value).trim() : fallback);
  const getDefaultTacticalColor =
    typeof options.getDefaultTacticalColor === "function" ? options.getDefaultTacticalColor : () => "#111827";
  const getSessionPlannerTacticalRenderStrokeWidth =
    typeof options.getTacticalRenderStrokeWidth === "function" ? options.getTacticalRenderStrokeWidth : (value) => clamp(Number(value) || 1.1, 0.16, 3.15);
  const getTacticalStrokeDasharray =
    typeof options.getTacticalStrokeDasharray === "function" ? options.getTacticalStrokeDasharray : () => "";
  const getDefaultTacticalLineStyle =
    typeof options.getDefaultTacticalLineStyle === "function" ? options.getDefaultTacticalLineStyle : () => "solid";
  const getSessionPlannerTacticalDefaultCurveControlPoint =
    typeof options.getTacticalDefaultCurveControlPoint === "function"
      ? options.getTacticalDefaultCurveControlPoint
      : (from = {}, to = {}) => ({ x: (Number(from.x) + Number(to.x || from.x || 0)) / 2, y: (Number(from.y) + Number(to.y || from.y || 0)) / 2 });
  const getSessionPlannerTacticalCurveControlPoint =
    typeof options.getTacticalCurveControlPoint === "function"
      ? options.getTacticalCurveControlPoint
      : (element = {}, coordinates = null) => getSessionPlannerTacticalDefaultCurveControlPoint(element, coordinates || element);
  const isSessionPlannerTacticalGoalType =
    typeof options.isTacticalGoalType === "function" ? options.isTacticalGoalType : (type = "") => type === "mini-goal" || type === "big-goal";
  const normalizeTacticalRotation =
    typeof options.normalizeTacticalRotation === "function" ? options.normalizeTacticalRotation : (value) => Number(value) || 0;
  const normalizeSessionPlannerTacticalPlayerBadge =
    typeof options.normalizeTacticalPlayerBadge === "function" ? options.normalizeTacticalPlayerBadge : normalizeTacticalPlayerLabel;
  const isSessionPlannerTacticalEndpointElement =
    typeof options.isTacticalEndpointElement === "function"
      ? options.isTacticalEndpointElement
      : (element = {}) => Boolean(element && ["arrow", "pass", "run", "line", "dashed-line", "curve", "zone", "dashed-zone", "ellipse"].includes(element.type));
  const getSessionPlannerTacticalPitchDimensionsForBlock =
    typeof options.getTacticalPitchDimensionsForBlock === "function"
      ? options.getTacticalPitchDimensionsForBlock
      : (block = {}) => getSessionPlannerTacticalPitchModeOption(block.tacticalPitchMode).dimensions;
  const cloneSessionPlannerTacticalElement =
    typeof options.cloneTacticalElement === "function" ? options.cloneTacticalElement : (element = {}) => ({ ...element });
  const createSessionPlannerLineElement =
    typeof options.createLineElement === "function"
      ? options.createLineElement
      : (type, from, to) => ({ type, x: from.x, y: from.y, x2: to.x, y2: to.y });
  const renderSelectionBox = typeof options.renderSelectionBox === "function" ? options.renderSelectionBox : defaultNoop;
  const ensureSessionPlannerTacticalFrames =
    typeof options.ensureTacticalFrames === "function" ? options.ensureTacticalFrames : () => [];
  const getSessionPlannerTacticalActiveFrameId =
    typeof options.getTacticalActiveFrameId === "function" ? options.getTacticalActiveFrameId : () => "";
  const getSessionPlannerTacticalSelectedElementIds =
    typeof options.getTacticalSelectedElementIds === "function" ? options.getTacticalSelectedElementIds : () => [];
  const compactHeader = options.compactHeader === true;
  const getSessionPlannerTacticalNumberPickerElementId =
    typeof options.getTacticalNumberPickerElementId === "function" ? options.getTacticalNumberPickerElementId : () => "";
  const clearSessionPlannerTacticalNumberPickerElementId =
    typeof options.clearTacticalNumberPickerElementId === "function" ? options.clearTacticalNumberPickerElementId : () => {};

  const tacticalToolLabels = options.plannerToolbox ? plannerToolLabels : defaultToolLabels;
  function renderSessionPlannerTacticalToolIcon(tool) {
    if (options.plannerToolbox || tool === "measure") return renderPlannerToolIcon(tool);
    const icons = {
      "blue-player": '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"></circle><circle cx="12" cy="12" r="2.4"></circle></svg>',
      "red-player": '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"></circle><path d="M8 12h8"></path><path d="M12 8v8"></path></svg>',
      "neutral-player": '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"></circle><path d="M8.5 15.5 15.5 8.5"></path></svg>',
      coach: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"></circle><path d="M15.5 8.8a4.8 4.8 0 1 0 0 6.4"></path></svg>',
      ball: renderTacticalFootball(),
      cone: '<svg viewBox="0 0 24 24"><path d="M10 5h4l2 12H8l2-12Z"></path><path d="M6 19h12"></path><path d="M9 13h6"></path></svg>',
      "mini-goal": '<svg viewBox="0 0 24 24"><path d="M5 18V9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9"></path><path d="M5 18h14"></path><path d="M8 18V9"></path><path d="M16 18V9"></path></svg>',
      "big-goal": '<svg viewBox="0 0 24 24"><path d="M3.5 18V8.5A2.5 2.5 0 0 1 6 6h12a2.5 2.5 0 0 1 2.5 2.5V18"></path><path d="M3.5 18h17"></path><path d="M7 18V6"></path><path d="M12 18V6"></path><path d="M17 18V6"></path></svg>',
      mannequin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="2"></circle><path d="M8.5 10.5h7L17 19H7l1.5-8.5Z"></path></svg>',
      pole: '<svg viewBox="0 0 24 24"><path d="M12 4v16"></path><path d="M8 20h8"></path><path d="M10 7h4"></path></svg>',
      gate: '<svg viewBox="0 0 24 24"><path d="M6 17V8"></path><path d="M18 17V8"></path><path d="M6 17h12"></path><path d="M8.5 12h7"></path></svg>',
      zone: '<svg viewBox="0 0 24 24"><rect x="5" y="7" width="14" height="10" rx="2"></rect><path d="M8 10h8"></path></svg>',
      "dashed-zone": '<svg viewBox="0 0 24 24"><rect x="5" y="7" width="14" height="10" rx="2" stroke-dasharray="2 2"></rect></svg>',
      ellipse: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="8" ry="5"></ellipse></svg>',
      arrow: '<svg viewBox="0 0 24 24"><path d="M5 18 18 5"></path><path d="M12 5h6v6"></path></svg>',
      pass: '<svg viewBox="0 0 24 24"><path d="M5 12h13"></path><path d="m14 8 4 4-4 4"></path><circle cx="5" cy="12" r="1.5"></circle></svg>',
      run: '<svg viewBox="0 0 24 24"><path d="M5 18c3-8 8-11 14-12"></path><path d="M14 5h5v5"></path><path d="M8 15l2 2"></path></svg>',
      line: '<svg viewBox="0 0 24 24"><path d="M5 19 19 5"></path></svg>',
      "dashed-line": '<svg viewBox="0 0 24 24"><path d="M5 19 19 5" stroke-dasharray="2 2"></path></svg>',
      curve: '<svg viewBox="0 0 24 24"><path d="M5 17c5-12 10 2 14-10"></path></svg>',
      freehand: '<svg viewBox="0 0 24 24"><path d="M4 15c3-6 5 5 8-1s4-8 8-3"></path></svg>',
      text: '<svg viewBox="0 0 24 24"><path d="M5 7h14"></path><path d="M12 7v11"></path><path d="M8 18h8"></path></svg>',
      remove: '<svg viewBox="0 0 24 24"><path d="M7 7h10"></path><path d="M9 7l1 12h4l1-12"></path><path d="M10 5h4"></path></svg>',
    };
    return icons[tool] || '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"></circle></svg>';
  }
  function renderSessionPlannerTacticalboardOverlay(block) {
    if (!getState().tacticalboardOpen || !block) {
      return "";
    }
    const boardTitle = escapeHtml(block.title || "Exercise Board");
    const lineStyleOptions = ["solid", "dashed", "dotted"]
      .map((lineStyle) => `
      <option value="${lineStyle}"${getState().lineStyle === lineStyle ? " selected" : ""}>
        ${lineStyle.charAt(0).toUpperCase() + lineStyle.slice(1)}
      </option>
    `)
      .join("");
    const tacticalPitchMode = normalizeSessionPlannerTacticalPitchMode(block.tacticalPitchMode);
    const pitchModeOptions = getPitchModeOptions()
      .map(({ key, label, dimensions }) => {
        const text = options.showPitchDimensionsInSelect ? `${label} · ${dimensions.x} × ${dimensions.y} m` : label;
        return `<option value="${escapeHtml(key)}"${tacticalPitchMode === key ? " selected" : ""}>${escapeHtml(text)}</option>`;
      })
      .join("");
    const area = trainingArea(block.trainingArea);
    const pitchDimensions = area || getSessionPlannerTacticalPitchDimensionsForBlock(block);
    const pitchMeasurementLabel = `${pitchDimensions.x} x ${pitchDimensions.y} m`;
    const tacticalFrames = ensureSessionPlannerTacticalFrames(block);
    const activeFrameId = getSessionPlannerTacticalActiveFrameId(block);
    const editorFrame = tacticalFrames.find((frame) => frame.id === activeFrameId);
    const editorBlock = editorFrame ? { ...block, tacticalElements: editorFrame.elements } : block;
    const frameStatusLabel = `${Math.max(1, tacticalFrames.findIndex((frame) => frame.id === activeFrameId) + 1)} / ${tacticalFrames.length || 1}`;
    const selectedTacticalCount = getSessionPlannerTacticalSelectedElementIds().length;
    const arrangeDisabled = selectedTacticalCount < 2 ? "disabled" : "";
    const drawing = options.plannerToolbox && (isSessionPlannerTacticalLineTool(getState().tool) || getState().tool === "freehand");
    const activeToolLabel = (area ? plannerToolLabels : tacticalToolLabels).get(getState().tool) || "Tool";
    const selectedLabel = `${selectedTacticalCount} selected`;
    const normalizedCurrentColor = normalizeTacticalColor(getState().color, "#111827").toLowerCase();
    const colorChoices = [
      ["#1d8bff", "Blue"],
      ["#ff4f4f", "Red"],
      ["#fbbf24", "Yellow"],
      ["#10b981", "Green"],
      ["#f97316", "Orange"],
      ["#111827", "Black"],
      ["#ffffff", "White"],
    ];
    const colorChoiceButtons = colorChoices
      .map(([color, label]) => `
                <button
                  type="button"
                  class="session-tactical-colour-swatch${normalizedCurrentColor === color ? " is-active" : ""}"
                  data-session-tactical-color-choice="${escapeHtml(color)}"
                  style="--session-tactical-swatch: ${escapeHtml(color)};"
                  title="${escapeHtml(label)}"
                  aria-label="${escapeHtml(label)}"
                  aria-pressed="${normalizedCurrentColor === color ? "true" : "false"}"
                ></button>
              `)
      .join("");
    return `
    <div class="session-library-overlay session-tacticalboard-overlay" data-session-tacticalboard-overlay>
      <section class="session-library-modal session-tacticalboard-modal session-tacticalboard-modal-tool-${escapeHtml(getState().tool)}${selectedTacticalCount ? " has-selection" : " has-no-selection"}" role="dialog" aria-modal="true" aria-label="Tacticalboard">
        <header class="session-library-modal-head">
          <div${compactHeader ? ' class="session-tacticalboard-compact-title"' : ""}>
            <span>Tacticalboard</span>
            <h2${compactHeader ? ` title="${boardTitle}"` : ""}>${boardTitle}</h2>
            ${compactHeader ? "" : `
              <div class="session-tacticalboard-status-strip" role="group" aria-label="Board state">
                <span data-session-tactical-active-tool-label>${escapeHtml(activeToolLabel)}</span>
                <span data-session-tactical-selected-label aria-live="polite">${escapeHtml(selectedLabel)}</span>
                ${options.showPitchDimensionsInSelect || area ? "" : `<span data-session-tactical-pitch-label>${escapeHtml(pitchMeasurementLabel)}</span>`}
              </div>`}
          </div>
          ${options.allowChatShare ? `
            <div class="session-board-chat-share">
              <button type="button" data-session-open-board-chat title="Open Chat beside the board">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 5h8m-8 4h5"/>
                </svg>
                Chat
              </button>
              <button type="button" data-session-share-in-chat title="Preview the current frame in Chat">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M8 9H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-2M12 14V3m-4 4 4-4 4 4"/>
                </svg>
                Share in Chat
              </button>
              <span role="status"></span>
            </div>` : ""}
          ${options.libraryDrawing ? `
            <div class="session-library-drawing-actions">
              <span role="status" data-drawing-status></span>
              <button type="button" class="session-library-close-button" data-library-cancel-drawing>Cancel</button>
              <button type="button" class="session-library-close-button" data-session-close-tacticalboard title="Use drawing in the library draft">Done</button>
            </div>` : `
            <button type="button" class="session-library-close-button" data-session-close-tacticalboard aria-label="Close tacticalboard">Close</button>`}
        </header>
        ${renderTacticalPlaybackControls(tacticalFrames, activeFrameId, escapeHtml)}
        <div class="session-tacticalboard-layout">
          <aside class="session-tacticalboard-side session-tacticalboard-toolbox" aria-label="Tacticalboard tools">
            <div class="session-tacticalboard-tools">
              ${renderTacticalTools({
                groups: options.plannerToolbox ? plannerGroups : area ? trainingToolGroups : tacticalToolGroups,
                activeTool: getState().tool,
                showHints: options.plannerToolbox,
                renderIcon: renderSessionPlannerTacticalToolIcon,
                escapeHtml,
              })}
            </div>
          </aside>
          <div class="session-tacticalboard-canvas-wrap" data-session-tactical-canvas-wrap ${drawing ? 'data-draw-on-pitch' : ""} data-session-pitch-block="${escapeHtml(block.id)}">
            ${renderSessionPlannerExerciseVisual(editorBlock, { large: true, editor: true })}
          </div>
          <aside class="session-tacticalboard-side session-tacticalboard-inspector">
            <div data-session-tactical-roster-panel hidden></div>
            ${area ? `<div class="session-tacticalboard-inspector-field session-tacticalboard-pitch-setting" data-training-area-label>
              <span>Training area</span><strong>${areaLabel(area)}</strong>
            </div>` : `<label class="session-tacticalboard-inspector-field session-tacticalboard-pitch-setting">
              <span>Pitch view</span>
              <select data-session-tactical-pitch-mode>${pitchModeOptions}</select>
            </label>`}
            <section class="session-tacticalboard-settings" aria-label="Drawing settings">
              <div class="session-tacticalboard-panel-head">
                <span>Drawing</span>
                <small data-session-tactical-hint-tool>${escapeHtml(activeToolLabel)}</small>
              </div>
              <span hidden data-session-tactical-hint-state data-session-tactical-frame-status="${escapeHtml(frameStatusLabel)}">${escapeHtml(selectedLabel)} / Frame ${escapeHtml(frameStatusLabel)}</span>
              <div class="session-tacticalboard-colour-row">
                <span>Colour</span>
                <div class="session-tacticalboard-colour-swatches" role="group" aria-label="Quick colours">
                  ${colorChoiceButtons}
                  <input type="color" value="${escapeHtml(getState().color)}" data-session-tactical-color aria-label="Colour" title="Custom colour" />
                </div>
              </div>
              <div class="session-tacticalboard-stroke-settings">
                <label class="session-tacticalboard-inspector-field">
                  <span>Width</span>
                  <input type="range" min="0.25" max="6" step="0.25" value="${getState().lineWidth}" data-session-tactical-width />
                </label>
                <label class="session-tacticalboard-inspector-field">
                  <span>Style</span>
                  <select data-session-tactical-style>${lineStyleOptions}</select>
                </label>
              </div>
            </section>
            <section class="session-tacticalboard-arrange" aria-label="Arrange selected items">
              <div class="session-tacticalboard-panel-head">
                <span>Arrange</span>
                <small data-session-tactical-arrange-count${compactHeader ? ' aria-live="polite"' : ""}>${escapeHtml(selectedLabel)}</small>
              </div>
              <div class="session-tacticalboard-arrange-grid">
                <button type="button" data-session-arrange-tactical="row" ${arrangeDisabled}>Row</button>
                <button type="button" data-session-arrange-tactical="column" ${arrangeDisabled}>Column</button>
                <button type="button" data-session-arrange-tactical="grid" ${arrangeDisabled}>Grid</button>
              </div>
            </section>
            <section class="session-tacticalboard-command-section" aria-label="Board actions">
              <div class="session-tacticalboard-panel-head">
                <span>Board actions</span>
              </div>
              <div class="session-tacticalboard-actions">
                <button type="button" class="session-tacticalboard-undo" data-session-undo-board="tactical" aria-label="Undo" title="Undo">
                  ${renderTacticalPlaybackIcon("undo")}
                </button>
                <button type="button" class="session-tacticalboard-redo" data-session-redo-board="tactical" aria-label="Redo" title="Redo">
                  ${renderTacticalPlaybackIcon("redo")}
                </button>
                <button type="button" class="session-tacticalboard-copy-selected" data-session-copy-tactical-selected aria-label="Copy selected" title="Copy selected">
                  ${renderSessionPlannerActionIcon("copy")}
                </button>
                <button type="button" class="session-tacticalboard-paste" data-session-paste-tactical-clipboard aria-label="Paste" title="Paste">
                  ${renderSessionPlannerActionIcon("paste")}
                </button>
                <button type="button" class="session-tacticalboard-delete-selected" data-session-delete-tactical-selected aria-label="Delete selected" title="Delete selected">
                  ${renderTacticalPlaybackIcon("trash")}
                </button>
                <label class="session-media-upload-button session-tacticalboard-upload" title="Upload image">
                  ${renderSessionPlannerActionIcon("upload")}
                  <input class="session-upload-input" type="file" accept="image/*" aria-label="Upload image" data-session-upload-visual />
                </label>
                <button type="button" class="session-tacticalboard-clear" data-session-clear-board aria-label="Delete all" title="Delete all drawings">
                  ${renderSessionPlannerActionIcon("clearBoard")}
                </button>
              </div>
            </section>
          </aside>
        </div>
      </section>
    </div>
  `;
  }

  const {
    getSessionPlannerTacticalElementAccessibleLabel, getSessionPlannerVisualElementId,
    renderSessionPlannerTacticalHtmlElement, renderSessionPlannerTacticalSvgElement,
  } = createSessionPlannerVisualElements({
    clamp, escapeHtml, getDefaultTacticalColor, getDefaultTacticalLineStyle,
    getSessionPlannerTacticalCurveControlPoint, getSessionPlannerTacticalDefaultCurveControlPoint,
    getSessionPlannerTacticalRenderStrokeWidth, getTacticalStrokeDasharray,
    isSessionPlannerTacticalElementSelected, isSessionPlannerTacticalGoalType,
    normalizeSessionPlannerTacticalPlayerBadge, normalizeTacticalColor, normalizeTacticalRotation, options,
  });
  const {
    formatSessionPlannerTacticalMeters, getSessionPlannerTacticalCurveLengthMeters,
    getSessionPlannerTacticalElementMeasurement, getSessionPlannerTacticalEndpointCoordinates,
    getSessionPlannerTacticalFreehandLengthMeters, getSessionPlannerTacticalPointDistanceMeters,
    renderSessionPlannerTacticalMeasurementLabel, renderSessionPlannerTacticalMeasurementLabels,
  } = createSessionPlannerVisualMeasurements({
    clamp, escapeHtml, getSessionPlannerTacticalCurveControlPoint,
    getSessionPlannerTacticalDefaultCurveControlPoint, getSessionPlannerTacticalPitchDimensionsForBlock,
    isSessionPlannerTacticalEndpointElement,
  });
  const {
    renderSessionPlannerTacticalNumberPicker, renderSessionPlannerTacticalPendingMarkers,
    renderSessionPlannerTacticalRotationHandle, renderSessionPlannerTacticalSelectionHandles,
  } = createSessionPlannerVisualHandles({
    clamp, clearSessionPlannerTacticalNumberPickerElementId, escapeHtml,
    getSessionPlannerTacticalElementAccessibleLabel, getSessionPlannerTacticalEndpointCoordinates,
    getSessionPlannerTacticalNumberPickerElementId, getState, isSessionPlannerTacticalGoalType,
    isSessionPlannerTacticalPlayerType, normalizeSessionPlannerTacticalPlayerBadge, normalizeTacticalRotation,
  });
  const {
    renderSessionPlannerActionIcon, renderSessionPlannerExerciseVisual, renderSessionPlannerPitchDiagram,
    renderSessionPlannerVisualPreviewOverlay,
  } = createSessionPlannerVisualPreview({
    clamp, cloneSessionPlannerTacticalElement, createSessionPlannerLineElement, escapeHtml,
    getSessionPlannerTacticalPitchModeOption, getSessionPlannerTacticalRenderStrokeWidth,
    getSessionPlannerVisualElementId, getState,
    normalizeSessionPlannerTacticalPitchMode, renderSelectionBox, renderSessionPlannerTacticalHtmlElement,
    renderSessionPlannerTacticalMeasurementLabels, renderSessionPlannerTacticalNumberPicker,
    renderSessionPlannerTacticalPendingMarkers, renderSessionPlannerTacticalRotationHandle,
    renderSessionPlannerTacticalSelectionHandles, renderSessionPlannerTacticalSvgElement,
    getPlayerProfilesState: options.getPlayerProfilesState,
    plannerToolbox: options.plannerToolbox,
  });

  return {
    renderPitchDiagram: renderSessionPlannerPitchDiagram,
    getVisualElementId: getSessionPlannerVisualElementId,
    renderTacticalSvgElement: renderSessionPlannerTacticalSvgElement,
    renderTacticalHtmlElement: renderSessionPlannerTacticalHtmlElement,
    getTacticalEndpointCoordinates: getSessionPlannerTacticalEndpointCoordinates,
    getTacticalPointDistanceMeters: getSessionPlannerTacticalPointDistanceMeters,
    formatTacticalMeters: formatSessionPlannerTacticalMeters,
    getTacticalCurveLengthMeters: getSessionPlannerTacticalCurveLengthMeters,
    getTacticalFreehandLengthMeters: getSessionPlannerTacticalFreehandLengthMeters,
    getTacticalElementMeasurement: getSessionPlannerTacticalElementMeasurement,
    renderTacticalMeasurementLabel: renderSessionPlannerTacticalMeasurementLabel,
    renderTacticalMeasurementLabels: renderSessionPlannerTacticalMeasurementLabels,
    renderTacticalSelectionHandles: renderSessionPlannerTacticalSelectionHandles,
    renderTacticalRotationHandle: renderSessionPlannerTacticalRotationHandle,
    renderTacticalPendingMarkers: renderSessionPlannerTacticalPendingMarkers,
    renderTacticalNumberPicker: renderSessionPlannerTacticalNumberPicker,
    renderExerciseVisual: renderSessionPlannerExerciseVisual,
    renderActionIcon: renderSessionPlannerActionIcon,
    renderVisualPreviewOverlay: renderSessionPlannerVisualPreviewOverlay,
    renderTacticalToolIcon: renderSessionPlannerTacticalToolIcon,
    renderTacticalboardOverlay: renderSessionPlannerTacticalboardOverlay,
  };
}
