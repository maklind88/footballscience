import { agilityKind, canRotateEquipment, renderAgilityEquipment } from "./session-planner-tactical-agility.mjs";
import { renderTacticalStroke, tacticalStrokeKind } from "./session-planner-tactical-strokes.mjs";
import { getTacticalPlayerDisplay } from "./session-planner-tactical-player-identity.mjs";
import { renderTacticalBoardSvgElement } from "../tactical-board/index.mjs";
import { renderTacticalFootball, renderTacticalGoalPhoto, renderTacticalMiniGoal } from "./session-planner-tactical-symbols.mjs";

export function createSessionPlannerVisualElements({
  clamp, escapeHtml, getDefaultTacticalColor, getDefaultTacticalLineStyle,
  getSessionPlannerTacticalCurveControlPoint, getSessionPlannerTacticalDefaultCurveControlPoint,
  getSessionPlannerTacticalRenderStrokeWidth, getTacticalStrokeDasharray,
  isSessionPlannerTacticalElementSelected, isSessionPlannerTacticalGoalType,
  normalizeSessionPlannerTacticalPlayerBadge, normalizeTacticalColor, normalizeTacticalRotation, options,
}) {
  function getSessionPlannerVisualElementId(block) {
    return `session-arrow-${String(block?.id || "block").replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  }
  function getSessionPlannerTacticalElementAccessibleLabel(element = {}) {
    const labels = {
      "blue-player": "Blue player",
      "red-player": "Red player",
      "neutral-player": "Neutral player",
      coach: "Coach",
      ball: "Ball",
      cone: "Cone",
      "mini-goal": "Goal",
      "big-goal": "11v11 goal",
      mannequin: "Dummy",
      pole: "Pole",
      gate: "Gate",
      "dashed-line": "Dashed line",
      zone: "Zone",
      "dashed-zone": "Dashed box",
      ellipse: "Circle",
      arrow: "Arrow",
      pass: "Pass",
      run: "Run",
      line: "Line",
      curve: "Curve",
      freehand: "Freehand line",
      text: "Text",
    };
    const preset = tacticalStrokeKind(element);
    if (preset === "lofted" || agilityKind(element)) return element.label;
    if (preset) return preset[0].toUpperCase() + preset.slice(1);
    const baseLabel = labels[element.type] || "Tactical object";
    const identityName = getTacticalPlayerDisplay(element).name;
    if (identityName) return `${baseLabel}: ${identityName}`;
    if (element.type === "text" && element.label) {
      return `${baseLabel}: ${element.label}`;
    }
    const playerBadge = normalizeSessionPlannerTacticalPlayerBadge(element.playerNumber);
    return playerBadge ? `${baseLabel} ${playerBadge}` : baseLabel;
  }
  function getSessionPlannerTacticalElementAccessibilityAttributes(element = {}) {
    if (element.preview) {
      return 'tabindex="-1" aria-hidden="true"';
    }
    return [
      'tabindex="0"',
      'role="button"',
  `aria-label="${escapeHtml(getSessionPlannerTacticalElementAccessibleLabel(element))}"`,
  `aria-pressed="${isSessionPlannerTacticalElementSelected(element.id) ? "true" : "false"}"`,
    ].join(" ");
  }
  function renderSessionPlannerTacticalSvgElement(element, arrowId, dimensions = { x: 65, y: 105 }) {
    const preset = tacticalStrokeKind(element);
    if (preset) {
      return renderTacticalStroke(preset, element, {
        dimensions, escapeHtml,
        color: normalizeTacticalColor(element.color, getDefaultTacticalColor(preset)),
        width: getSessionPlannerTacticalRenderStrokeWidth(element.lineWidth),
        dash: getTacticalStrokeDasharray(element.lineStyle),
        attributes: getSessionPlannerTacticalElementAccessibilityAttributes(element),
        selected: isSessionPlannerTacticalElementSelected(element.id),
      });
    }
    return renderTacticalBoardSvgElement(element, arrowId, {
      escapeHtml,
      clamp,
      isSelected: isSessionPlannerTacticalElementSelected,
      normalizeColor: normalizeTacticalColor,
      getDefaultColor: getDefaultTacticalColor,
      getRenderStrokeWidth: getSessionPlannerTacticalRenderStrokeWidth,
      getStrokeDasharray: getTacticalStrokeDasharray,
      getDefaultLineStyle: getDefaultTacticalLineStyle,
      getDefaultCurveControlPoint: getSessionPlannerTacticalDefaultCurveControlPoint,
      getCurveControlPoint: getSessionPlannerTacticalCurveControlPoint,
      dataAttributeName: "data-session-tactical-element-id",
      classPrefix: "session-tactical",
      hitTargetClassName: "session-tactical-hit-target",
      shapeHitTargetClassName: "session-tactical-shape-hit-target",
      getAttributes: (candidate, slot) => slot === "hit-target"
        ? 'tabindex="-1" aria-hidden="true"'
        : getSessionPlannerTacticalElementAccessibilityAttributes(candidate) +
          (candidate.type === "curve" && candidate.label === "Directional curve"
            ? ` style="marker-end:url(#${escapeHtml(arrowId)})"` : ""),
    });
  }
  function renderSessionPlannerTacticalHtmlElement(element, { editor = false, trainingArea } = {}) {
    const x = Number.isFinite(Number(element.x)) ? Number(element.x) : 50;
    const y = Number.isFinite(Number(element.y)) ? Number(element.y) : 50;
    const color = normalizeTacticalColor(element.color, getDefaultTacticalColor(element.type));
    const rotation = canRotateEquipment(element, isSessionPlannerTacticalGoalType) ? normalizeTacticalRotation(element.rotation) : 0;
    const style = `left: ${x}%; top: ${y}%; --session-tactical-color: ${escapeHtml(color)}; --session-tactical-rotation: ${rotation}deg;`;
    const dataAttribute = `data-session-tactical-element-id="${escapeHtml(element.id)}"`;
    const accessibilityAttributes = getSessionPlannerTacticalElementAccessibilityAttributes(element);
    const selectedClass = isSessionPlannerTacticalElementSelected(element.id) ? " is-selected" : "";
    const kind = agilityKind(element);
    if (kind) {
      return `<span class="session-tactical-marker session-tactical-agility session-tactical-${kind}${selectedClass}"
        ${dataAttribute} ${accessibilityAttributes} style="${style}">${renderAgilityEquipment(kind)}</span>`;
    }
    if (trainingArea && (element.type === "big-goal" || element.type === "mini-goal")) {
      return `<span class="session-tactical-marker session-tactical-${element.type} session-training-goal${selectedClass}"
        ${dataAttribute} ${accessibilityAttributes} style="${style}"></span>`;
    }
    const equipmentIcon = editor ? options.renderEditorEquipmentIcon?.(element.type) : "";
    if (equipmentIcon) {
      return `
      <span
        class="session-tactical-marker session-tactical-${escapeHtml(element.type)} idp-board-equipment-marker${selectedClass}"
        data-idp-equipment-type="${escapeHtml(element.type)}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      >${equipmentIcon}</span>
    `;
    }
    if (element.type === "text") {
      return `
      <span
        class="session-tactical-marker session-tactical-text${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      >${escapeHtml(element.label || "Text")}</span>
    `;
    }
    if (element.type === "mini-goal") {
      const net = options.plannerToolbox;
      return `
      <span
        class="session-tactical-marker session-tactical-mini-goal${net ? " has-goal-net" : ""}${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      >${net ? renderTacticalMiniGoal() : ""}</span>
    `;
    }
    if (element.type === "big-goal") {
      const photo = options.plannerToolbox;
      return `
      <span
        class="session-tactical-marker session-tactical-big-goal${photo ? " session-tactical-goal-photo" : ""}${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      >${photo ? renderTacticalGoalPhoto(options.plannerToolbox) : ""}</span>
    `;
    }
    if (element.type === "coach") {
      return `
      <span
        class="session-tactical-marker session-tactical-coach${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      >C</span>
    `;
    }
    if (element.type === "mannequin") {
      return `
      <span
        class="session-tactical-marker session-tactical-mannequin${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      ></span>
    `;
    }
    if (element.type === "pole") {
      return `
      <span
        class="session-tactical-marker session-tactical-pole${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      ></span>
    `;
    }
    if (element.type === "gate") {
      return `
      <span
        class="session-tactical-marker session-tactical-gate${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      ></span>
    `;
    }
    if (element.type === "cone") {
      return `
      <span
        class="session-tactical-marker session-tactical-cone${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      ></span>
    `;
    }
    if (element.type === "ball") {
      return `
      <span
        class="session-tactical-marker session-tactical-ball${selectedClass}"
        ${dataAttribute}
        ${accessibilityAttributes}
        style="${style}"
      >${renderTacticalFootball()}</span>
    `;
    }
    if (element.type === "blue-player" || element.type === "red-player" || element.type === "neutral-player") {
      const display = getTacticalPlayerDisplay(element);
      const playerBadge = display.label;
      const badgeClass = playerBadge ? " has-badge" : "";
      const badgeSizeClass = playerBadge.length > 3 ? " is-long" : playerBadge.length > 1 ? " is-wide" : "";
      return `
      <span
        class="session-tactical-marker session-tactical-player session-tactical-${escapeHtml(element.type)}${badgeClass}${selectedClass}${display.linked ? " is-roster-player" : ""}"
        ${dataAttribute}
        ${accessibilityAttributes}
        ${display.name ? `title="${escapeHtml(display.name)}"` : ""}
        style="${style} --session-player-label-length: ${Math.max(2, Array.from(playerBadge).length)};"
      >${playerBadge ? `<span class="session-tactical-player-badge${badgeSizeClass}">${escapeHtml(playerBadge)}</span>` : ""}${display.photoUrl ? `<img class="session-tactical-player-photo" src="${escapeHtml(display.photoUrl)}" alt="" draggable="false" referrerpolicy="no-referrer" decoding="async" onerror="this.hidden=true">` : ""}</span>
    `;
    }
    return "";
  }

  return {
    getSessionPlannerTacticalElementAccessibleLabel, getSessionPlannerVisualElementId,
    renderSessionPlannerTacticalHtmlElement, renderSessionPlannerTacticalSvgElement,
  };
}
