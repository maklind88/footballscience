import { normalizeDrawingGeometry } from "./presentationLayerGeometryService.js";

export const presentationModes = Object.freeze([
  { id: "overview", label: "Library" },
  { id: "builder", label: "Build" },
  { id: "draw", label: "Telestrate" },
  { id: "presenter", label: "Present" },
]);

export const presentationDrawingTools = Object.freeze([
  { id: "freehand", label: "Freehand" },
  { id: "arrow", label: "Arrow" },
  { id: "circle", label: "Circle" },
  { id: "spotlight", label: "Spotlight" },
  { id: "text", label: "Text" },
  { id: "freeze", label: "Freeze" },
  { id: "zoom", label: "Zoom" },
]);

const defaultSections = Object.freeze([
  { id: "opening", title: "Opening", sectionType: "opening", coachNote: "", items: [] },
  { id: "team-focus", title: "Team focus", sectionType: "team", coachNote: "", items: [] },
  { id: "player-focus", title: "Player focus", sectionType: "player", coachNote: "", items: [] },
]);

export function localId(prefix = "local") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}`;
}

export function stringValue(value = "") {
  return String(value || "").trim();
}

function numberValue(value, fallback = 0) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export function booleanValue(value, fallback = false) {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

export function normalizePresentationMode(mode = "") {
  return presentationModes.some((item) => item.id === mode) ? mode : "overview";
}

export function normalizePresentationDrawingTool(tool = "") {
  return presentationDrawingTools.some((item) => item.id === tool) ? tool : "arrow";
}

export function createDefaultPresentation() {
  return {
    id: "",
    title: "Football Science Review",
    purpose: "team-meeting",
    status: "draft",
    notes: "",
    sections: defaultSections.map((section, index) => ({ ...section, sortOrder: index, items: [] })),
    shareTargets: [],
  };
}

export function normalizePresentation(value = {}) {
  const fallback = createDefaultPresentation();
  const sections = Array.isArray(value.sections) && value.sections.length
    ? value.sections.map(normalizePresentationSection)
    : fallback.sections;
  return {
    ...fallback,
    id: stringValue(value.id),
    title: stringValue(value.title) || fallback.title,
    purpose: stringValue(value.purpose) || fallback.purpose,
    status: stringValue(value.status) || fallback.status,
    notes: stringValue(value.notes),
    metadata: value.metadata || {},
    sections,
    shareTargets: Array.isArray(value.shareTargets) ? value.shareTargets : [],
    smartCollections: Array.isArray(value.smartCollections) ? value.smartCollections : [],
  };
}

export function normalizeShareTarget(target = {}) {
  const targetType = stringValue(target.targetType || target.target_type || target.type) || "role";
  const targetId = stringValue(target.targetId || target.target_id || target.id);
  if (!targetId) return null;
  return {
    id: stringValue(target.id || target.shareTargetId || target.share_target_id),
    targetType,
    targetId,
    accessLevel: stringValue(target.accessLevel || target.access_level) || "view",
    metadata: target.metadata || {},
  };
}

export function defaultShareTargets(visibility = "coach-analyst") {
  if (visibility === "private") return [];
  if (visibility === "team") return [{ targetType: "team", targetId: "team", accessLevel: "view" }];
  if (visibility === "player-safe") return [{ targetType: "role", targetId: "player", accessLevel: "view" }];
  return [
    { targetType: "role", targetId: "coach", accessLevel: "edit" },
    { targetType: "role", targetId: "analyst", accessLevel: "edit" },
  ];
}

export function normalizeSmartCollection(collection = {}) {
  const metadata = collection.metadata || {};
  const shareTargets = Array.isArray(collection.shareTargets || collection.share_targets)
    ? (collection.shareTargets || collection.share_targets).map(normalizeShareTarget).filter(Boolean)
    : defaultShareTargets(collection.visibility || metadata.visibility || "coach-analyst");
  return {
    id: stringValue(collection.id || collection.collectionId || collection.collection_id),
    presentationId: stringValue(collection.presentationId || collection.presentation_id),
    title: stringValue(collection.title) || "Smart collection",
    description: stringValue(collection.description),
    collectionType: stringValue(collection.collectionType || collection.collection_type) || "smart",
    visibility: stringValue(collection.visibility || metadata.visibility) || "coach-analyst",
    sortMode: stringValue(collection.sortMode || collection.sort_mode || metadata.sortMode) || "newest",
    searchJson: collection.searchJson || collection.search_json || collection.search || {},
    isShared: collection.isShared !== false && collection.is_shared !== false,
    metadata: {
      ...metadata,
      pinned: booleanValue(metadata.pinned, false),
    },
    shareTargets,
    updatedAt: stringValue(collection.updatedAt || collection.updated_at),
  };
}

export function normalizePresentationSection(section = {}, index = 0) {
  return {
    id: stringValue(section.id) || localId("section"),
    title: stringValue(section.title) || "Presentation section",
    sectionType: stringValue(section.sectionType || section.section_type) || "custom",
    sortOrder: numberValue(section.sortOrder ?? section.sort_order, index),
    coachNote: stringValue(section.coachNote || section.coach_note || section.note),
    metadata: section.metadata || {},
    items: Array.isArray(section.items) ? section.items.map(normalizePresentationItem).filter(Boolean) : [],
  };
}

export function normalizePresentationItem(item = {}, index = 0) {
  const clipId = stringValue(item.clipId || item.clip_instance_id || item.clipInstanceId);
  if (!clipId) return null;
  return {
    id: stringValue(item.id) || localId("item"),
    clipId,
    sortOrder: numberValue(item.sortOrder ?? item.sort_order, index),
    customTitle: stringValue(item.customTitle || item.custom_title || item.title),
    coachNote: stringValue(item.coachNote || item.coach_note || item.note),
    startMs: item.startMs ?? item.start_ms ?? null,
    endMs: item.endMs ?? item.end_ms ?? null,
    freezePoints: Array.isArray(item.freezePoints || item.freeze_points_json) ? (item.freezePoints || item.freeze_points_json) : [],
    metadata: item.metadata || {},
    clip: item.clip || null,
    drawings: Array.isArray(item.drawings || item.drawingLayers || item.drawing_layers)
      ? (item.drawings || item.drawingLayers || item.drawing_layers).map(normalizeDrawingLayer)
      : [],
    objectTracks: Array.isArray(item.objectTracks || item.object_tracks)
      ? (item.objectTracks || item.object_tracks)
      : [],
    dynamicGraphics: Array.isArray(item.dynamicGraphics || item.dynamic_graphics)
      ? (item.dynamicGraphics || item.dynamic_graphics)
      : [],
  };
}

export function normalizeDrawingLayer(layer = {}, index = 0) {
  const tool = normalizePresentationDrawingTool(layer.tool);
  return {
    id: stringValue(layer.id) || localId("drawing"),
    presentationId: stringValue(layer.presentationId || layer.presentation_id),
    presentationItemId: stringValue(layer.presentationItemId || layer.presentation_item_id || layer.itemId),
    clipId: stringValue(layer.clipId || layer.clip_instance_id || layer.clipInstanceId),
    timestampMs: numberValue(layer.timestampMs ?? layer.timestamp_ms, 0),
    durationMs: layer.durationMs ?? layer.duration_ms ?? null,
    tool,
    geometry: normalizeDrawingGeometry(tool, layer.geometry || layer.geometryJson || layer.geometry_json || {}),
    style: layer.style || layer.styleJson || layer.style_json || {},
    text: stringValue(layer.text || layer.layerText || layer.layer_text),
    sortOrder: numberValue(layer.sortOrder ?? layer.sort_order, index),
    metadata: layer.metadata || {},
  };
}
