import { normalizeText, normalizeDecimal } from "./idp-model-values.mjs";
import { trainingArea } from "../../tactical-board/training-area.mjs";

function normalizeBoardColor(value, fallback = "#38bdf8") {
  const color = normalizeText(value, 20);
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function normalizeBoardLineStyle(value, fallback = "dashed") {
  const style = normalizeText(value, 20).toLowerCase();
  return ["solid", "dashed", "dotted"].includes(style) ? style : fallback;
}

function normalizeBoardLineWidth(value, fallback = 2.4) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(6, Math.max(.25, number)) : fallback;
}

function normalizeBoardArrowType(value, fallback = "run") {
  const type = normalizeText(value, 20).toLowerCase();
  return ["arrow", "pass", "run", "line", "curve"].includes(type) ? type : fallback;
}

function normalizeTacticalElementType(value, fallback = "blue-player") {
  const type = normalizeText(value, 40).toLowerCase();
  return [
    "blue-player",
    "red-player",
    "neutral-player",
    "coach",
    "ball",
    "cone",
    "mini-goal",
    "big-goal",
    "mannequin",
    "pole",
    "gate",
    "dashed-line",
    "zone",
    "dashed-zone",
    "ellipse",
    "arrow",
    "pass",
    "run",
    "line",
    "curve",
    "freehand",
    "text",
  ].includes(type) ? type : fallback;
}

function normalizeTacticalPlayerBadge(value = "") {
  return normalizeText(value, 8).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2);
}

// A metre on a 12 m board is 8.333… percent. Only round display labels.
function tacticalPercent(value, fallback = 50) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : fallback;
}

function normalizeTacticalElement(value = {}, index = 0) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const type = normalizeTacticalElementType(value.type);
  const points = Array.isArray(value.points)
    ? value.points.slice(0, 200).map((point = {}) => ({
      x: tacticalPercent(point.x, 50),
      y: tacticalPercent(point.y, 50),
    }))
    : [];
  return {
    id: normalizeText(value.id || `tactical-${index + 1}`, 120),
    type,
    x: tacticalPercent(value.x, 50),
    y: tacticalPercent(value.y, 50),
    x2: value.x2 === null || value.x2 === undefined ? null : tacticalPercent(value.x2, 50),
    y2: value.y2 === null || value.y2 === undefined ? null : tacticalPercent(value.y2, 50),
    controlX: value.controlX === null || value.controlX === undefined ? null : tacticalPercent(value.controlX, 50),
    controlY: value.controlY === null || value.controlY === undefined ? null : tacticalPercent(value.controlY, 50),
    label: normalizeText(value.label, 180),
    playerNumber: normalizeTacticalPlayerBadge(value.playerNumber || value.player_number) || null,
    color: normalizeBoardColor(value.color, "#111827"),
    lineWidth: normalizeBoardLineWidth(value.lineWidth || value.line_width, 1.1),
    lineStyle: normalizeBoardLineStyle(value.lineStyle || value.line_style, "solid"),
    size: Math.min(1.65, Math.max(0.75, Number(value.size) || 1)),
    rotation: Number.isFinite(Number(value.rotation)) ? Math.round(((Number(value.rotation) % 360) + 360) % 360) : 0,
    points,
  };
}

function normalizeTacticalElements(values = [], limit = 250) {
  return Array.isArray(values)
    ? values.slice(0, limit).map(normalizeTacticalElement).filter(Boolean)
    : [];
}

function normalizeTacticalFrame(value = {}, index = 0) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return {
    id: normalizeText(value.id || `tactical-frame-${index + 1}`, 120),
    label: normalizeText(value.label || `Frame ${index + 1}`, 80),
    elements: normalizeTacticalElements(value.elements),
  };
}

function normalizeTacticalFrames(values = []) {
  return Array.isArray(values)
    ? values.slice(0, 8).map(normalizeTacticalFrame).filter(Boolean)
    : [];
}

export function normalizeTacticalPitchMode(value = "full") {
  const normalized = normalizeText(value, 40);
  const aliases = { half: "attacking-half", "final-third": "attacking-half", box: "goalkeeper" };
  const resolved = aliases[normalized] || normalized;
  return ["full", "full-wide", "attacking-half", "defending-half", "goalkeeper"].includes(resolved) ? resolved : "full";
}

function normalizeTacticalActiveFrameId(value = "", frames = []) {
  const activeFrameId = normalizeText(value, 120);
  return frames.some((frame) => frame.id === activeFrameId) ? activeFrameId : frames[0]?.id || "";
}

function normalizeBoardPlayer(value = {}, fallback = {}) {
  return {
    x: normalizeDecimal(value?.x, normalizeDecimal(fallback?.x, 50)),
    y: normalizeDecimal(value?.y, normalizeDecimal(fallback?.y, 70)),
  };
}

function normalizeBoardReferencePlayers(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 6).map((item = {}, index) => ({
    id: normalizeText(item.id || `ref-${index + 1}`, 80),
    label: normalizeText(item.label || "REF", 24),
    x: normalizeDecimal(item.x, 50),
    y: normalizeDecimal(item.y, 45),
  })) : [];
}

function normalizeBoardCones(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 12).map((item = {}, index) => ({
    id: normalizeText(item.id || `cone-${index + 1}`, 80),
    x: normalizeDecimal(item.x, 50),
    y: normalizeDecimal(item.y, 50),
  })) : [];
}

function normalizeBoardZones(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 6).map((item = {}, index) => ({
    id: normalizeText(item.id || `zone-${index + 1}`, 80),
    label: normalizeText(item.label || "Development zone", 80),
    x: normalizeDecimal(item.x, 36),
    y: normalizeDecimal(item.y, 34),
    width: normalizeDecimal(item.width, 28),
    height: normalizeDecimal(item.height, 22),
  })) : [];
}

function normalizeBoardArrows(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 8).map((item = {}, index) => {
    const type = normalizeBoardArrowType(item.type, "run");
    return {
      id: normalizeText(item.id || `arrow-${index + 1}`, 80),
      type,
      label: normalizeText(item.label || "Movement", 80),
      color: normalizeBoardColor(item.color, type === "pass" ? "#fbbf24" : "#38bdf8"),
      lineStyle: normalizeBoardLineStyle(item.lineStyle || item.line_style, type === "pass" ? "dotted" : type === "run" ? "dashed" : "solid"),
      lineWidth: normalizeBoardLineWidth(item.lineWidth || item.line_width, 2.5),
      from: { x: normalizeDecimal(item.from?.x, 45), y: normalizeDecimal(item.from?.y, 70) },
      to: { x: normalizeDecimal(item.to?.x, 60), y: normalizeDecimal(item.to?.y, 44) },
    };
  }) : [];
}

function normalizeBoardNotes(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 6).map((item = {}, index) => ({
    id: normalizeText(item.id || `note-${index + 1}`, 80),
    text: normalizeText(item.text, 220),
    x: normalizeDecimal(item.x, 12),
    y: normalizeDecimal(item.y, 14),
  })).filter((item) => item.text) : [];
}

function normalizeBoardFrame(value = {}, index = 0, fallbackState = {}) {
  const hasOwn = (key) => Object.prototype.hasOwnProperty.call(value, key);
  return {
    id: normalizeText(value.id || `frame-${index + 1}`, 80),
    label: normalizeText(value.label || `Frame ${index + 1}`, 80),
    coachCue: normalizeText(value.coachCue || value.coach_cue, 220),
    playerCue: normalizeText(value.playerCue || value.player_cue, 220),
    clipAnchor: normalizeText(value.clipAnchor || value.clip_anchor, 160),
    player: normalizeBoardPlayer(value.player, fallbackState.player),
    referencePlayers: normalizeBoardReferencePlayers(value.referencePlayers, hasOwn("referencePlayers") ? [] : fallbackState.referencePlayers),
    cones: normalizeBoardCones(value.cones, hasOwn("cones") ? [] : fallbackState.cones),
    zones: normalizeBoardZones(value.zones, hasOwn("zones") ? [] : fallbackState.zones),
    arrows: normalizeBoardArrows(value.arrows, hasOwn("arrows") ? [] : fallbackState.arrows),
    notes: normalizeBoardNotes(value.notes, hasOwn("notes") ? [] : fallbackState.notes),
  };
}

function normalizeBoardFrameIndex(value, total = 1) {
  const count = Math.max(1, Number(total) || 1);
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 && index < count ? index : 0;
}

export function normalizeBoardState(value = {}) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const area = trainingArea(source.trainingArea);
  const fallbackState = {
    player: normalizeBoardPlayer(source.player),
    referencePlayers: normalizeBoardReferencePlayers(source.referencePlayers),
    cones: normalizeBoardCones(source.cones),
    zones: normalizeBoardZones(source.zones),
    arrows: normalizeBoardArrows(source.arrows),
    notes: normalizeBoardNotes(source.notes),
  };
  const frames = Array.isArray(source.frames)
    ? source.frames.slice(0, 8).map((item = {}, index) => normalizeBoardFrame(item, index, fallbackState))
    : [];
  const activeFrameIndex = normalizeBoardFrameIndex(source.activeFrameIndex ?? source.active_frame_index, frames.length || 1);
  const primaryFrame = frames[activeFrameIndex] || frames[0] || {};
  const tacticalFrames = normalizeTacticalFrames(source.tacticalFrames || source.tactical_frames);
  const tacticalActiveFrameId = normalizeTacticalActiveFrameId(source.tacticalActiveFrameId || source.tactical_active_frame_id, tacticalFrames);
  const activeTacticalFrame = tacticalFrames.find((frame) => frame.id === tacticalActiveFrameId) || tacticalFrames[0] || null;
  const tacticalElements = normalizeTacticalElements(source.tacticalElements || source.tactical_elements || activeTacticalFrame?.elements || []);
  return {
    schema: normalizeText(source.schema || "idp-player-board-v1", 80),
    activeFrameIndex,
    ...(area && { trainingArea: area }),
    tacticalPitchMode: normalizeTacticalPitchMode(source.tacticalPitchMode || source.tactical_pitch_mode || source.pitchMode || source.pitch_mode),
    tacticalActiveFrameId,
    tacticalFrames: tacticalFrames.map((frame) => ({
      ...frame,
      elements: frame.id === tacticalActiveFrameId ? tacticalElements : frame.elements,
    })),
    tacticalElements,
    visualImage: normalizeText(source.visualImage || source.visual_image, 4000),
    player: primaryFrame.player || fallbackState.player,
    referencePlayers: primaryFrame.referencePlayers || fallbackState.referencePlayers,
    cones: primaryFrame.cones || fallbackState.cones,
    zones: primaryFrame.zones || fallbackState.zones,
    arrows: primaryFrame.arrows || fallbackState.arrows,
    notes: primaryFrame.notes || fallbackState.notes,
    frames,
    linkedClipIds: Array.isArray(source.linkedClipIds) ? source.linkedClipIds.slice(0, 12).map((item) => normalizeText(item, 160)).filter(Boolean) : [],
  };
}
