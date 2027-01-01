import { slideTemplateOptions } from "./presentation-slide-templates.mjs";

export const presentationSchema = "footballscience-presentation-mode-v1";
const presentationMeetingTypes = {
  team: {
    id: "team",
    label: "Team Meeting",
    coverTitle: "",
    passTypeLabel: "",
  },
  technical: {
    id: "technical",
    label: "Technical Staff Meeting",
    coverTitle: "Technical Staff Meeting",
    passTypeLabel: "Technical staff briefing",
  },
};
export const maxTextOverrideLength = 5000;
export const maxTextBoxesPerSlide = 48;
export const maxShapesPerSlide = 48;
export const maxUndoHistory = 80;
export const textBoxKinds = new Set(["text", "symbol", "image", "video", "lineup"]);
export const slideTemplateTypes = new Set(slideTemplateOptions.map(option => option.value));
export const localMediaKinds = new Set(["image", "video"]);
export const infoSlideMergeFields = [
  "layout",
  "canvasOnly",
  "precisionCanvas",
  "title",
  "body",
  "fontSize",
  "accentColor",
  "textColor",
  "matchSquadPlayerIds",
  "formation",
  "lineup",
  "buildUp",
  "setPiecePlayId",
  "setPieceVariantId",
  "mediaKind",
  "mediaId",
  "mediaLocal",
  "mediaMimeType",
  "mediaName",
  "mediaSize",
  "mediaWidth",
  "mediaHeight",
  "mediaOffsetX",
  "mediaOffsetY",
];

export function noop() {}

export function getDataObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export function clonePlain(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

export function defaultReadJson() {
  return null;
}

export function defaultWriteJson() {}

export function defaultFormatDateLabel(dateValue) {
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return String(dateValue || "");
  }
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function normalizeDateValue(value = "", fallback = "") {
  const dateValue = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(dateValue) ? dateValue : fallback;
}

export function addDaysToDateValue(dateValue = "", dayOffset = 0) {
  const normalizedDate = normalizeDateValue(dateValue, "");
  if (!normalizedDate) {
    return "";
  }
  const [year, month, day] = normalizedDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + Number(dayOffset || 0)));
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toISOString().slice(0, 10);
}

export function getScheduleEventTitle(event = {}) {
  return String(event?.title || event?.name || event?.label || "").replace(/\s+/g, " ").trim();
}

export function getMatchOpponentLabel(event = {}) {
  const explicitOpponent = String(event?.opponent || event?.opponentName || event?.awayTeam || "").replace(/\s+/g, " ").trim();
  if (explicitOpponent) {
    return explicitOpponent;
  }
  const title = getScheduleEventTitle(event)
    .replace(/\([^)]*\)/g, " ")
    .replace(/^match\s*[:\-]?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const vsMatch = title.match(/\bvs\.?\s+(.+)$/i);
  if (vsMatch?.[1]) {
    return vsMatch[1].trim();
  }
  if (/^(match|game|match day|gameday)$/i.test(title)) {
    return "";
  }
  return title;
}

export function isMatchScheduleEvent(event = {}) {
  return String(event?.type || "").trim().toLowerCase() === "match";
}

export function normalizeInfoSlideFieldUpdatedAt(value = {}) {
  const fields = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([field, timestamp]) => infoSlideMergeFields.includes(field) && getPresentationTimestampMs(timestamp))
      .map(([field, timestamp]) => [field, String(timestamp).trim()])
  );
}

export function markInfoSlideFieldsUpdatedAt(slide = {}, fields = [], updatedAt = new Date().toISOString()) {
  return {
    ...slide,
    fieldUpdatedAt: normalizeInfoSlideFieldUpdatedAt({
      ...(slide.fieldUpdatedAt || {}),
      ...Object.fromEntries(fields.map((field) => [field, updatedAt])),
    }),
  };
}

export function getSlideLabel(title = "", fallback = "Slide") {
  const label = String(title || "").trim() || fallback;
  return label.length > 18 ? `${label.slice(0, 17).trim()}...` : label;
}

export function getSessionPitchLabel(blocks = []) {
  const values = [
    ...new Set(
      (Array.isArray(blocks) ? blocks : [])
        .map((block) => String(block?.pitchSize || "").trim())
        .filter(Boolean)
    ),
  ];
  if (!values.length) {
    return "";
  }
  return values.length === 1 ? values[0] : "Mixed pitch";
}

export function createDefaultInfoSlide(dateValue = "") {
  return {
    id: `info-${dateValue || "date"}-main`,
    layout: "bullets",
    title: "Team Information",
    body: "- Meeting point\n- Training focus\n- Staff note",
    fontSize: "56",
    accentColor: "#38bdf8",
    textColor: "#f8fafc",
  };
}

export function normalizePresentationMeetingType(value = "") {
  const meetingType = String(value || "").trim().toLowerCase();
  return presentationMeetingTypes[meetingType]?.id || presentationMeetingTypes.team.id;
}

export function getPresentationMeetingConfig(meetingType = "team") {
  return presentationMeetingTypes[normalizePresentationMeetingType(meetingType)];
}

export function createDefaultInfoSlides(dateValue = "", meetingType = "team") {
  if (normalizePresentationMeetingType(meetingType) !== "technical") {
    return [createDefaultInfoSlide(dateValue)];
  }
  return [
    {
      id: `technical-${dateValue || "date"}-main`,
      layout: "bullets",
      title: "Technical Notes",
      body: "- Training objective\n- Staff responsibilities\n- Player management\n- Video / opponent notes",
      fontSize: "52",
      accentColor: "#38bdf8",
      textColor: "#f8fafc",
    },
  ];
}

export function getPresentationTimestampMs(value = "") {
  const timestamp = Date.parse(String(value || ""));
  return Number.isFinite(timestamp) ? timestamp : 0;
}
