import { agilityKind, canRotateEquipment } from "./session-planner-tactical-agility.mjs";

export function createSessionPlannerVisualHandles({
  clamp, clearSessionPlannerTacticalNumberPickerElementId, escapeHtml,
  getSessionPlannerTacticalElementAccessibleLabel, getSessionPlannerTacticalEndpointCoordinates,
  getSessionPlannerTacticalNumberPickerElementId, getState, isSessionPlannerTacticalGoalType,
  isSessionPlannerTacticalPlayerType, normalizeSessionPlannerTacticalPlayerBadge, normalizeTacticalRotation,
}) {
  function renderSessionPlannerTacticalSelectionHandles(element) {
    const coordinates = getSessionPlannerTacticalEndpointCoordinates(element);
    if (!coordinates) {
      return "";
    }
    const elementId = escapeHtml(element.id);
    const elementLabel = getSessionPlannerTacticalElementAccessibleLabel(element);
    const renderHandle = (handle, x, y) => `
    <button
      type="button"
      class="session-tactical-edit-handle session-tactical-edit-handle-${escapeHtml(handle)}"
      data-session-tactical-element-id="${elementId}"
      data-session-tactical-handle="${escapeHtml(handle)}"
      style="left: ${x}%; top: ${y}%;"
      aria-label="Move ${escapeHtml(elementLabel)} ${escapeHtml(handle)} point"
    ></button>
  `;
    return `
    ${renderHandle("start", coordinates.x, coordinates.y)}
    ${
        element.type === "curve"
          ? renderHandle("control", coordinates.controlX, coordinates.controlY)
          : ""
      }
    ${renderHandle("end", coordinates.x2, coordinates.y2)}
  `;
  }
  function renderSessionPlannerTacticalRotationHandle(element) {
    if (!canRotateEquipment(element, isSessionPlannerTacticalGoalType)) {
      return "";
    }
    const x = Number.isFinite(Number(element.x)) ? clamp(Number(element.x), 0, 100) : 50;
    const y = Number.isFinite(Number(element.y)) ? clamp(Number(element.y), 0, 100) : 50;
    const rotation = normalizeTacticalRotation(element.rotation);
    const offset = element.type === "big-goal" ? "var(--session-big-goal-grip, -3.05rem)"
      : agilityKind(element) === "ladder" ? "var(--session-ladder-grip)" : "-2.5rem";
    return `
    <button
      type="button"
      class="session-tactical-rotate-handle"
      data-session-tactical-element-id="${escapeHtml(element.id)}"
      data-session-tactical-rotate-handle
      style="left: ${x}%; top: ${y}%; --session-tactical-rotation: ${rotation}deg; --session-tactical-rotate-offset: ${offset};"
      aria-label="Rotate ${escapeHtml(getSessionPlannerTacticalElementAccessibleLabel(element))}"
    >
      <span></span>
    </button>
  `;
  }
  function renderSessionPlannerTacticalPendingMarkers() {
    if (!getState().pendingPoint) {
      return "";
    }
    const pendingPoint = getState().pendingPoint;
    const startPoint = pendingPoint.startPoint || pendingPoint;
    const controlPoint = pendingPoint.type === "curve" ? pendingPoint.controlPoint : null;
    const renderPendingPoint = (point, className = "") => {
      if (!point || !Number.isFinite(Number(point.x)) || !Number.isFinite(Number(point.y))) {
        return "";
      }
      return `
      <span
        class="session-tactical-marker session-tactical-pending${className ? ` ${className}` : ""}"
        style="left: ${clamp(Number(point.x), 0, 100)}%; top: ${clamp(Number(point.y), 0, 100)}%; --session-tactical-color: ${escapeHtml(getState().color)};"
        aria-hidden="true"
      ></span>
    `;
    };
    return `
    ${renderPendingPoint(startPoint)}
    ${renderPendingPoint(controlPoint, "session-tactical-pending-control")}
  `;
  }
  function renderSessionPlannerTacticalNumberPicker(elements = []) {
    const numberPickerElementId = getSessionPlannerTacticalNumberPickerElementId();
    if (!numberPickerElementId) {
      return "";
    }
    const element = elements.find((candidate) => candidate.id === numberPickerElementId);
    if (!isSessionPlannerTacticalPlayerType(element?.type)) {
      clearSessionPlannerTacticalNumberPickerElementId();
      return "";
    }
    const x = Number.isFinite(Number(element.x)) ? clamp(Number(element.x), 8, 92) : 50;
    const y = Number.isFinite(Number(element.y)) ? clamp(Number(element.y) - 6, 8, 92) : 50;
    return `
    <div class="session-tactical-number-picker" style="left: ${x}%; top: ${y}%;">
      <span>Player number</span>
      <div>
        ${Array.from({ length: 11 }, (_, index) => index + 1)
            .map((number) => `
<button
type="button"
class="${normalizeSessionPlannerTacticalPlayerBadge(element.playerNumber) === String(number) ? "is-active" : ""}"
data-session-tactical-number="${number}"
data-session-tactical-number-element="${escapeHtml(element.id)}"
>${number}</button>
`)
            .join("")}
      </div>
    </div>
  `;
  }

  return {
    renderSessionPlannerTacticalNumberPicker, renderSessionPlannerTacticalPendingMarkers,
    renderSessionPlannerTacticalRotationHandle, renderSessionPlannerTacticalSelectionHandles,
  };
}
