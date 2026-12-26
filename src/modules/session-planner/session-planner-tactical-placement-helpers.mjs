export const SESSION_PLANNER_TACTICAL_LINE_TOOLS = new Set([
  "arrow",
  "dribble",
  "shot",
  "measure",
  "pass",
  "lofted",
  "cross",
  "run",
  "line",
  "dashed-line",
  "curve",
  "zone",
  "dashed-zone",
  "ellipse",
]);

export const SESSION_PLANNER_TACTICAL_TOOLS = new Set([
  "blue-player",
  "red-player",
  "neutral-player",
  "coach",
  "ball",
  "ball-pile",
  "cone",
  "mini-goal",
  "big-goal",
  "mannequin",
  "pole",
  "gate",
  "hurdle",
  "ladder",
  ...SESSION_PLANNER_TACTICAL_LINE_TOOLS,
  "freehand",
  "text",
  "remove",
]);

export function isSessionPlannerTacticalLineTool(tool = "") {
  return SESSION_PLANNER_TACTICAL_LINE_TOOLS.has(tool);
}

// Keep six ordinary, independently playable balls in the saved frame. Work in
// screen units first so the pile stays triangular on wide and narrow fields.
export function createBallPile({ x, y, color }, canvas) {
  if (!canvas) return [];
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return [];
  const drillWidth = canvas.closest(".session-training-view")?.getBoundingClientRect().width || 0;
  const step = Math.max(13, Math.min(width, height) * .018, drillWidth * .034);
  const dx = Math.min(25, 100 * step / width);
  const dy = Math.min(25, 100 * step * Math.sqrt(3) / 2 / height);
  const cx = Math.max(1.5 * dx, Math.min(x, 100 - 1.5 * dx));
  const cy = Math.max(1.6 * dy, Math.min(y, 100 - 1.6 * dy));
  return [[0, -1], [-.5, 0], [.5, 0], [-1, 1], [0, 1], [1, 1]].map(([column, row]) => ({
    type: "ball", color, x: cx + column * dx, y: cy + row * dy,
  }));
}

export function isSessionPlannerTacticalPlacementTool(tool = "") {
  return Boolean(tool)
    && tool !== "remove"
    && tool !== "freehand"
    && !isSessionPlannerTacticalLineTool(tool);
}

export function isSessionPlannerTacticalCoarsePointer(event = {}) {
  return event.pointerType === "touch" || event.pointerType === "pen";
}

export function shouldPlaceSessionPlannerTacticalDoubleClick({
  point,
  previousClick,
  tool,
  now = Date.now(),
} = {}) {
  const nextClick = point
    ? { tool, x: point.x, y: point.y, time: now }
    : null;
  if (!point || !isSessionPlannerTacticalPlacementTool(tool)) {
    return { shouldPlace: false, nextClick: null };
  }
  if (!previousClick || previousClick.tool !== tool) {
    return { shouldPlace: false, nextClick };
  }
  const distance = Math.hypot(point.x - previousClick.x, point.y - previousClick.y);
  return {
    shouldPlace: now - previousClick.time <= 520 && distance <= 4.5,
    nextClick,
  };
}

export function shouldSkipRepeatedSessionPlannerTacticalPlacement({
  point,
  previousPlacement,
  tool,
  now = Date.now(),
} = {}) {
  const nextPlacement = point
    ? { tool, x: point.x, y: point.y, time: now }
    : null;
  if (!previousPlacement || previousPlacement.tool !== tool || !point) {
    return { shouldSkip: false, nextPlacement };
  }
  const distance = Math.hypot(point.x - previousPlacement.x, point.y - previousPlacement.y);
  return {
    shouldSkip: now - previousPlacement.time < 350 && distance < 0.8,
    nextPlacement,
  };
}

export function getSessionPlannerTacticalKeyboardStep(event = {}) {
  return event.shiftKey ? 2 : 0.5;
}
