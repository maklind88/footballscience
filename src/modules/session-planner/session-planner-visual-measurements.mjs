import { tacticalStrokeKind } from "./session-planner-tactical-strokes.mjs";
import { getTacticalBoardElementEndpointCoordinates } from "../tactical-board/index.mjs";

function formatSessionPlannerTacticalMeters(value) {
  const safeValue = Math.max(Number(value) || 0, 0);
  if (safeValue < 10) {
    return `${safeValue.toFixed(1)} m`;
  }
  return `${Math.round(safeValue)} m`;
}

export function formatTacticalArea(coordinates, dimensions) {
  const width = Math.abs(coordinates.x2 - coordinates.x) * dimensions.x / 100;
  const length = Math.abs(coordinates.y2 - coordinates.y) * dimensions.y / 100;
  // Keep the exact depth of a half pitch when a zone spans the whole half.
  const depth = length === dimensions.y ? `${length} m` : formatSessionPlannerTacticalMeters(length);
  return `${formatSessionPlannerTacticalMeters(width)} x ${depth}`;
}

export function createSessionPlannerVisualMeasurements({
  clamp, escapeHtml, getSessionPlannerTacticalCurveControlPoint,
  getSessionPlannerTacticalDefaultCurveControlPoint, getSessionPlannerTacticalPitchDimensionsForBlock,
  isSessionPlannerTacticalEndpointElement,
}) {
  function getSessionPlannerTacticalEndpointCoordinates(element) {
    return getTacticalBoardElementEndpointCoordinates(element, {
      clamp,
      isEndpointElement: isSessionPlannerTacticalEndpointElement,
      getCurveControlPoint: getSessionPlannerTacticalCurveControlPoint,
    });
  }
  function getSessionPlannerTacticalPointDistanceMeters(from = {}, to = {}, dimensions = getSessionPlannerTacticalPitchDimensionsForBlock()) {
    const deltaX = ((Number(to.x) || 0) - (Number(from.x) || 0)) * dimensions.x / 100;
    const deltaY = ((Number(to.y) || 0) - (Number(from.y) || 0)) * dimensions.y / 100;
    return Math.hypot(deltaX, deltaY);
  }
  function getSessionPlannerTacticalCurveLengthMeters(element, coordinates, dimensions) {
    const controlPoint = element.type === "curve"
      ? getSessionPlannerTacticalCurveControlPoint(element, coordinates)
      : getSessionPlannerTacticalDefaultCurveControlPoint(
        { x: coordinates.x, y: coordinates.y },
        { x: coordinates.x2, y: coordinates.y2 }
      );
    let previousPoint = { x: coordinates.x, y: coordinates.y };
    let length = 0;
    for (let index = 1; index <= 18; index += 1) {
      const t = index / 18;
      const inverseT = 1 - t;
      const point = {
        x:
  inverseT * inverseT * coordinates.x +
  2 * inverseT * t * controlPoint.x +
  t * t * coordinates.x2,
        y:
  inverseT * inverseT * coordinates.y +
  2 * inverseT * t * controlPoint.y +
  t * t * coordinates.y2,
      };
      length += getSessionPlannerTacticalPointDistanceMeters(previousPoint, point, dimensions);
      previousPoint = point;
    }
    return length;
  }
  function getSessionPlannerTacticalFreehandLengthMeters(element, dimensions) {
    if (!Array.isArray(element?.points) || element.points.length < 2) {
      return 0;
    }
    return element.points.reduce((total, point, index, points) => {
      if (index === 0) {
        return total;
      }
      return total + getSessionPlannerTacticalPointDistanceMeters(points[index - 1], point, dimensions);
    }, 0);
  }
  function getSessionPlannerTacticalElementMeasurement(element, dimensions = getSessionPlannerTacticalPitchDimensionsForBlock()) {
    if (!element) {
      return null;
    }
    if (element.type === "freehand") {
      const length = getSessionPlannerTacticalFreehandLengthMeters(element, dimensions);
      if (!length) {
        return null;
      }
      return {
        label: formatSessionPlannerTacticalMeters(length),
        x: clamp(Number(element.x) || 50, 5, 95),
        y: clamp(Number(element.y) || 50, 5, 95),
      };
    }
    const coordinates = getSessionPlannerTacticalEndpointCoordinates(element);
    if (!coordinates) {
      return null;
    }
    if (element.type === "zone" || element.type === "dashed-zone" || element.type === "ellipse") {
      return {
        label: formatTacticalArea(coordinates, dimensions),
        x: clamp((coordinates.x + coordinates.x2) / 2, 8, 92),
        y: clamp((coordinates.y + coordinates.y2) / 2, 8, 92),
      };
    }
    const length = element.type === "curve" || element.type === "run"
      ? getSessionPlannerTacticalCurveLengthMeters(element, coordinates, dimensions)
      : getSessionPlannerTacticalPointDistanceMeters(
        { x: coordinates.x, y: coordinates.y },
        { x: coordinates.x2, y: coordinates.y2 }, dimensions
      );
    if (!length) {
      return null;
    }
    return {
      label: tacticalStrokeKind(element) === "measure" ? `${Number(length.toFixed(1))} m` : formatSessionPlannerTacticalMeters(length),
      x: clamp((coordinates.x + coordinates.x2) / 2, 6, 94),
      y: clamp((coordinates.y + coordinates.y2) / 2, 6, 94),
    };
  }
  function renderSessionPlannerTacticalMeasurementLabel(element, dimensions) {
    const measurement = getSessionPlannerTacticalElementMeasurement(element, dimensions);
    if (!measurement) {
      return "";
    }
    return `
    <span
      class="session-tactical-measurement${element.preview ? " is-preview" : ""}${tacticalStrokeKind(element) === "measure" ? " is-distance" : ""}"
      style="left: ${measurement.x}%; top: ${measurement.y}%;"
      aria-hidden="true"
    >${escapeHtml(measurement.label)}</span>
  `;
  }
  function renderSessionPlannerTacticalMeasurementLabels(elements = [], dimensions) {
    return elements
      .filter(Boolean)
      .map(element => renderSessionPlannerTacticalMeasurementLabel(element, dimensions))
      .join("");
  }

  return {
    formatSessionPlannerTacticalMeters, getSessionPlannerTacticalCurveLengthMeters,
    getSessionPlannerTacticalElementMeasurement, getSessionPlannerTacticalEndpointCoordinates,
    getSessionPlannerTacticalFreehandLengthMeters, getSessionPlannerTacticalPointDistanceMeters,
    renderSessionPlannerTacticalMeasurementLabel, renderSessionPlannerTacticalMeasurementLabels,
  };
}
