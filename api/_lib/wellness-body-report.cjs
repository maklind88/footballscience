const { isUuid } = require("./leaderboard-contract.js");
const { wellnessPainAreaLabels } = require("./wellness-pain-areas.cjs");

const mapVersion = "athlete-v1";
const maxWellnessBodyBytes = 24 * 1024;
const extraRegions = [
  "achilles", "inner-ankle", "outer-ankle", "hip-flexor", "outer-thigh", "inner-thigh",
  "patellar-tendon", "inner-knee", "outer-knee", "upper-trapezius",
];
const regions = new Set([
  ...Object.keys(wellnessPainAreaLabels),
  ...["left", "right"].flatMap((side) => extraRegions.map((name) => `${side}-${name}`)),
]);
const regionStems = new Set([...regions].map((region) => region.replace(/^(left|right)-/, "")));
const views = new Set(["front", "back", "left", "right"]);
const types = new Set(["soreness", "tightness", "stiffness", "dull-ache", "sharp-pain", "tenderness",
  "burning", "tingling", "numbness", "swelling", "instability", "other"]);
const onsets = new Set(["today", "during-training", "after-training", "during-match", "after-match", "existing"]);
const developments = new Set(["better", "same", "worse"]);
const triggerTypes = new Set(["rest", "walking", "jogging", "acceleration", "sprinting", "deceleration",
  "changing-direction", "jumping-landing", "passing-shooting", "stretching", "specific-movement"]);
const impacts = new Set(["none", "noticeable", "slight", "significant", "unable"]);
const statuses = new Set(["new", "ongoing", "recurrent", "resolved"]);
const optionalEnums = { onset: onsets, development: developments, impact: impacts, status: statuses };
const reportFields = new Set(["version", "mapVersion", "mode", "sensations", "modelVariant"]);
const sensationFields = new Set(["id", "region", "view", "point", "type", "intensity", "triggers",
  "note", "previousId", ...Object.keys(optionalEnums)]);
const pointFields = new Set(["view", "x", "y"]);
const hasOnlyFields = (value, allowed) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).every((key) => allowed.has(key));
const canonicalUuid = (value) => typeof value === "string" && value === value.trim().toLowerCase() && isUuid(value);
const coordinate = (value) => Number.isFinite(value) && value >= 0 && value <= 1;
const rounded = (value) => Math.round(value * 10_000) / 10_000;

function normalizeSensation(value) {
  if (!hasOnlyFields(value, sensationFields)) return null;
  const { id, region, view, point, type, intensity, triggers, note, previousId } = value;
  if (!canonicalUuid(id) || !regions.has(region) || !views.has(view) || !types.has(type) ||
      !Number.isInteger(intensity) || intensity < 0 || intensity > 10) return null;
  const result = { id, region, view, type, intensity };
  for (const [field, values] of Object.entries(optionalEnums)) {
    if (!Object.hasOwn(value, field)) continue;
    if (!values.has(value[field])) return null;
    result[field] = value[field];
  }
  if (point !== undefined) {
    if (!hasOnlyFields(point, pointFields) || point.view !== view || !coordinate(point.x) || !coordinate(point.y)) return null;
    result.point = { view, x: rounded(point.x), y: rounded(point.y) };
  }
  if (triggers !== undefined) {
    if (!Array.isArray(triggers) || triggers.length > triggerTypes.size || new Set(triggers).size !== triggers.length ||
      !triggers.every((code) => triggerTypes.has(code))) return null;
    result.triggers = [...triggers].sort();
  }
  if (note !== undefined) {
    if (typeof note !== "string" || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(note)) return null;
    const normalized = note.normalize("NFC").replace(/\s+/gu, " ").trim();
    if (Array.from(normalized).length > 200) return null;
    if (normalized) result.note = normalized;
  }
  if (previousId !== undefined) {
    if (!canonicalUuid(previousId) || previousId === id) return null;
    result.previousId = previousId;
  }
  return result;
}

function normalizeWellnessBodyReport(value) {
  if (!hasOnlyFields(value, reportFields) || value.version !== 1 || value.mapVersion !== mapVersion ||
      !["none", "reported"].includes(value.mode) || !Array.isArray(value.sensations)) return null;
  const header = { version: 1, mapVersion };
  if (Object.hasOwn(value, "modelVariant")) {
    if (!["female", "neutral"].includes(value.modelVariant)) return null;
    header.modelVariant = value.modelVariant;
  }
  if (value.mode === "none") {
    return value.sensations.length ? null : { ...header, mode: "none", sensations: [] };
  }
  if (value.sensations.length < 1 || value.sensations.length > 16) return null;
  const sensations = value.sensations.map(normalizeSensation);
  if (sensations.some((item) => !item) || new Set(sensations.map(({ id }) => id)).size !== sensations.length) return null;
  const previousIds = sensations.flatMap(({ previousId }) => previousId ? [previousId] : []);
  if (new Set(previousIds).size !== previousIds.length) return null;
  const report = { ...header, mode: "reported", sensations };
  return Buffer.byteLength(JSON.stringify(report), "utf8") <= maxWellnessBodyBytes ? report : null;
}

function isWellnessDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function projectWellnessBodyHistory(value) {
  if (!Array.isArray(value) || value.length > 30) throw new Error("Invalid Wellness report history.");
  return value.map((row) => {
    const bodyReport = normalizeWellnessBodyReport(row?.bodyReport);
    if (!isWellnessDay(row?.date) || !bodyReport) throw new Error("Invalid Wellness report history.");
    return { date: row.date, bodyReport };
  });
}

function projectWellnessBodyHeatmap(value) {
  const { from, through, regions: entries } = value ?? {};
  if (!isWellnessDay(from) || !isWellnessDay(through) || Date.parse(through) - Date.parse(from) !== 29 * 86400_000 ||
      !Array.isArray(entries) || entries.length > regions.size) throw new Error("Invalid Wellness heatmap.");
  const seen = new Set();
  const projection = entries.map((entry) => {
    const { region, players, reports } = entry ?? {};
    if (!regions.has(region) || seen.has(region) || !Number.isSafeInteger(players) || players < 1 ||
        !Number.isSafeInteger(reports) || reports < players || reports > players * 30) {
      throw new Error("Invalid Wellness heatmap.");
    }
    seen.add(region);
    return { region, players, reports };
  });
  return { from, through, regions: projection };
}

function normalizeBodyReportContext(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([region, triggers]) => {
    if ((!regions.has(region) && !regionStems.has(region)) || !Array.isArray(triggers) || !triggers.length ||
      triggers.length > triggerTypes.size || new Set(triggers).size !== triggers.length ||
      !triggers.every((id) => triggerTypes.has(id))) return [];
    return [[region, [...triggers]]];
  }));
}

module.exports = {
  mapVersion, maxWellnessBodyBytes, regions, views, types, onsets, developments, triggerTypes, impacts, statuses,
  normalizeWellnessBodyReport, isWellnessDay, projectWellnessBodyHistory, projectWellnessBodyHeatmap,
  normalizeBodyReportContext,
};
