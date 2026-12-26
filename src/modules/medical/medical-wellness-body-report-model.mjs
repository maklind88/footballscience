const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const centralRegions = ["head", "neck", "chest", "abdomen", "upper-back", "lower-back"];
const pairedRegions = [
  "shoulder", "upper-arm", "elbow", "forearm", "wrist", "hand", "hip", "groin",
  "quadriceps", "knee", "shin", "ankle", "foot", "glute", "hamstring", "back-of-knee",
  "calf", "heel", "achilles", "inner-ankle", "outer-ankle", "hip-flexor", "outer-thigh",
  "inner-thigh", "patellar-tendon", "inner-knee", "outer-knee", "upper-trapezius",
];
const regions = new Set([...centralRegions, ...pairedRegions.flatMap((region) =>
  [`left-${region}`, `right-${region}`])]);
const views = new Set(["front", "back", "left", "right"]);
const types = new Set([
  "soreness", "tightness", "stiffness", "dull-ache", "sharp-pain", "tenderness", "burning", "tingling",
  "numbness", "swelling", "instability", "other",
]);
const sets = {
  onset: new Set(["today", "during-training", "after-training", "during-match", "after-match", "existing"]),
  development: new Set(["better", "same", "worse"]),
  impact: new Set(["none", "noticeable", "slight", "significant", "unable"]),
  status: new Set(["new", "ongoing", "recurrent", "resolved"]),
};
const triggers = new Set([
  "rest", "walking", "jogging", "acceleration", "sprinting", "deceleration", "changing-direction",
  "jumping-landing", "passing-shooting", "stretching", "specific-movement",
]);
const reviewReasons = new Set(["new", "increasing", "persistent", "recurrent", "functional-limitation", "linked-injury"]);
const customLabels = {
  "functional-limitation": "Functional limitation",
  "linked-injury": "Linked to an injury",
  "jumping-landing": "Jumping / landing",
  "passing-shooting": "Passing / shooting",
  "impact:none": "No impact",
  "impact:unable": "Unable to do the activity",
  "onset:existing": "Present before today",
};

export const bodyLabel = (code, field) =>
  customLabels[`${field}:${code}`] || customLabels[code] || code[0].toUpperCase() + code.slice(1).replaceAll("-", " ");

export function reportDate(value) {
  if (typeof value !== "string" || !datePattern.test(value) || value.startsWith("0000")) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function projectSensation(entry) {
  if (!entry || typeof entry.id !== "string" || !uuidPattern.test(entry.id) || !regions.has(entry.region) || !views.has(entry.view)
    || !types.has(entry.type) || !Number.isInteger(entry.intensity) || entry.intensity < 0 || entry.intensity > 10) return null;
  const { id, region, view, type, intensity } = entry;
  const result = { id, region, view, type, intensity };
  const point = entry.point;
  if (point?.view === view && [point.x, point.y].every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
    result.point = { x: point.x, y: point.y };
  }
  for (const [field, allowed] of Object.entries(sets)) {
    if (allowed.has(entry[field])) result[field] = entry[field];
  }
  if (Array.isArray(entry.triggers)) result.triggers = [...new Set(entry.triggers.filter((value) => triggers.has(value)))];
  if (typeof entry.note === "string" && entry.note.trim() && Array.from(entry.note).length <= 200) {
    result.note = entry.note.trim();
  }
  return result;
}

function projectActivityContext(entries) {
  const byDay = new Map();
  for (const entry of Array.isArray(entries) ? entries.slice(0, 300) : []) {
    const { date, type, title, source } = entry ?? {};
    if (!reportDate(date) || !["match", "training"].includes(type) || source !== "recorded-rpe" ||
      typeof title !== "string" || !title.trim()) continue;
    const day = byDay.get(date) ?? [];
    day.push({ type, title: title.trim().slice(0, 120) });
    byDay.set(date, day);
  }
  return byDay;
}

export function projectMedicalReports(data) {
  if (data?.ok !== true || !Array.isArray(data.reports) || data.reports.length > 30) return null;
  const days = new Set();
  const records = [];
  const activities = projectActivityContext(data.activityContext);
  const entries = Array.isArray(data.reviewAlerts) ? data.reviewAlerts.slice(0, 30 * 16) : [];
  const alerts = new Map();
  for (const entry of entries) {
    if (typeof entry?.id !== "string" || !uuidPattern.test(entry.id) || !reportDate(entry.date)
      || !Array.isArray(entry.reasons)) continue;
    const reasons = [...new Set(entry.reasons.slice(0, reviewReasons.size).filter(reason => reviewReasons.has(reason)))];
    if (reasons.length) alerts.set(`${entry.date}:${entry.id}`, reasons);
  }
  for (const entry of data.reports) {
    const { date, bodyReport } = entry || {};
    if (!reportDate(date) || days.has(date) || bodyReport?.version !== 1 || bodyReport.mapVersion !== "athlete-v1"
      || !Array.isArray(bodyReport.sensations) || bodyReport.sensations.length > 16
      || !["none", "reported"].includes(bodyReport.mode)) return null;
    const sensations = bodyReport.sensations.map(projectSensation);
    if (sensations.some((entry) => !entry) || new Set(sensations.map(({ id }) => id)).size !== sensations.length
      || (bodyReport.mode === "none") !== (sensations.length === 0)) return null;
    days.add(date);
    for (const sensation of sensations) {
      const reasons = alerts.get(`${date}:${sensation.id}`);
      if (reasons && sensation.status !== "resolved") sensation.reviewReasons = reasons;
    }
    const activityContext = activities.get(date);
    const { modelVariant } = bodyReport;
    if (modelVariant !== undefined && !["female", "neutral"].includes(modelVariant)) return null;
    records.push({ date, sensations, ...(modelVariant && { modelVariant }), ...(activityContext && { activityContext }) });
  }
  return records.sort((left, right) => right.date.localeCompare(left.date));
}

export function availableBodyFilters(reports) {
  const sensations = reports.flatMap((report) => report.sensations);
  const choices = (key) => [...new Set(sensations.map((sensation) => sensation[key]).filter(Boolean))]
    .sort((left, right) => bodyLabel(left, key).localeCompare(bodyLabel(right, key)));
  return { region: choices("region"), type: choices("type") };
}

export function filterMedicalReports(reports, filters) {
  const { from, through, region, type, change, minimum } = filters;
  const bySensation = Boolean(region || type || change || minimum !== "");
  const matchesSensation = (sensation) => (!region || sensation.region === region)
    && (!type || sensation.type === type)
    && (!change || sensation.status === change || sensation.development === change)
    && (minimum === "" || sensation.intensity >= Number(minimum));
  return reports.filter(({ date }) => (!from || date >= from) && (!through || date <= through))
    .flatMap((report) => {
      if (!bySensation) return [report];
      const sensations = report.sensations.filter(matchesSensation);
      return sensations.length ? [{ ...report, sensations }] : [];
    });
}

export function dailyIntensity(reports) {
  return reports.filter(({ sensations }) => sensations.length).map(({ date, sensations }) => ({
    date, intensity: Math.max(...sensations.map((sensation) => sensation.intensity)),
  })).reverse();
}
