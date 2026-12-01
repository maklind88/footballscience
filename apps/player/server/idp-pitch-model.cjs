const pitchModes = new Set(["full", "full-wide", "attacking-half", "defending-half", "goalkeeper"]);
const legacyModes = new Map([["half", "attacking-half"], ["final-third", "attacking-half"], ["box", "goalkeeper"]]);
const elementTypes = new Set([
  "blue-player", "red-player", "neutral-player", "coach", "ball", "cone", "mini-goal", "big-goal", "mannequin", "pole", "gate",
  "dashed-line", "zone", "dashed-zone", "ellipse", "arrow", "pass", "run", "line", "curve", "freehand", "text",
]);
const lineStyles = new Set(["solid", "dashed", "dotted"]);

function asText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function boundedNumber(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function point(value) {
  const x = boundedNumber(value?.x, 0, 100, null);
  const y = boundedNumber(value?.y, 0, 100, null);
  return x !== null && y !== null ? { x, y } : null;
}

function list(value, max) {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

function boardElement(value, index) {
  if (!elementTypes.has(value?.type)) return null;
  const position = point(value);
  if (!position) return null;
  return {
    id: asText(value.id, 120) || `element-${index + 1}`,
    type: value.type,
    ...position,
    x2: boundedNumber(value.x2, 0, 100, null),
    y2: boundedNumber(value.y2, 0, 100, null),
    controlX: boundedNumber(value.controlX, 0, 100, null),
    controlY: boundedNumber(value.controlY, 0, 100, null),
    label: asText(value.label, 180),
    playerNumber: asText(value.playerNumber, 8).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2) || null,
    color: typeof value.color === "string" && /^#[a-f\d]{6}$/i.test(value.color) ? value.color : "#111827",
    lineWidth: boundedNumber(value.lineWidth, .25, 6, 1.1),
    lineStyle: lineStyles.has(value.lineStyle) ? value.lineStyle : "solid",
    size: boundedNumber(value.size, .75, 1.65, 1),
    rotation: boundedNumber(value.rotation, 0, 360, 0),
    points: list(value.points, 200).map(point).filter(Boolean),
  };
}

function legacyElements(board) {
  const result = [];
  const player = point(board.player);
  if (player) result.push({ ...player, type: "blue-player", color: "#1d8bff" });
  result.push(...list(board.referencePlayers, 6).filter(point).map((value) => ({
    ...point(value), type: "neutral-player", playerNumber: value.label, color: "#fbbf24",
  })));
  result.push(...list(board.cones, 12).filter(point).map((value) => ({
    ...point(value), type: "cone", color: "#f97316",
  })));
  result.push(...list(board.zones, 6).filter(point).map((value) => ({
    ...point(value), type: "dashed-zone", label: value.label, lineStyle: "dashed",
    x2: value.x + boundedNumber(value.width, 0, 100, 18),
    y2: value.y + boundedNumber(value.height, 0, 100, 12),
  })));
  for (const value of list(board.arrows, 8)) {
    const from = point(value?.from);
    const to = point(value?.to);
    if (from && to) result.push({
      ...from, x2: to.x, y2: to.y, type: value.type || "run", label: value.label,
      color: value.color, lineStyle: value.lineStyle, lineWidth: value.lineWidth,
    });
  }
  result.push(...list(board.notes, 6).filter(point).map((value) => ({ ...point(value), type: "text", label: value.text })));
  return result;
}

function boardFrame(value, index) {
  return {
    id: asText(value?.id, 120) || `frame-${index + 1}`,
    label: asText(value?.label, 80) || `Frame ${index + 1}`,
    elements: list(value?.elements, 250).map(boardElement).filter(Boolean),
  };
}

function sourceFrames(board) {
  const tactical = list(board.tacticalFrames || board.tactical_frames, 8);
  if (tactical.length) return tactical;
  const legacy = list(board.frames, 8).filter((frame) => Array.isArray(frame?.elements) && frame.elements.length);
  if (legacy.length) return legacy;
  const elements = list(board.tacticalElements || board.tactical_elements, 250);
  return [{ id: "frame-1", elements: elements.length ? elements : legacyElements(board) }];
}

function projectPitchBoard(value, mode) {
  const board = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const storedMode = asText(board.tacticalPitchMode || board.tactical_pitch_mode, 40) || mode;
  const pitchMode = pitchModes.has(storedMode) ? storedMode : legacyModes.get(storedMode) || "full";
  const frames = sourceFrames(board).map(boardFrame);
  const activeId = asText(board.tacticalActiveFrameId || board.tactical_active_frame_id, 120);
  const active = frames.find((frame) => frame.id === activeId);
  return { pitchMode, frames, activeFrameId: active?.id || frames[0].id };
}

module.exports = { projectPitchBoard };
