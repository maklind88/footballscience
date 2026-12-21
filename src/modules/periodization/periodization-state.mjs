export {
  periodizationPhaseLibrary,
  periodizationTeamPrinciplesBySubPhase,
  periodizationMiniGamePrinciplesBySubPhase,
  periodizationOptionLibrary,
} from "./periodization-options.mjs";

export const periodizationMonthNames = Object.freeze([
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]);

export const periodizationYear = new Date().getFullYear();
export const periodizationFieldUpdatedAtKey = "fieldUpdatedAt";
export const periodizationScalarFields = Object.freeze(
  "seasonPhase|daySchedule|matchDay|sessionType|nutritionPlan|physicalLoad|pitchSize|preTrainingVideo|preTrainingNotes|psychologicalFocus|psychologicalNotes|mainFocus|gkFocus|warmUp|block1|block2|block3|block4|sessionNotes|sessionPlanLink|sessionVideoLink|sessionGpsReportLink".split(
    "|"
  )
);
export const periodizationMultiFields = Object.freeze(new Set("matchPhases|subPhases|teamPrinciples|miniGamePrinciples".split("|")));
export const periodizationTrackedFields = Object.freeze(new Set([...periodizationScalarFields, ...periodizationMultiFields]));

function defaultFormatDateValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function defaultParseDateValue(dateValue) {
  const [year, month, day] = String(dateValue || "")
    .split("-")
    .map((part) => Number(part));
  return new Date(year || periodizationYear, (month || 1) - 1, day || 1);
}

export function isPeriodizationDateValueInYear(dateValue, year = periodizationYear, options = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateValue))) {
    return false;
  }
  const parseDateValue = typeof options.parseDateValue === "function" ? options.parseDateValue : defaultParseDateValue;
  const formatDateValue = typeof options.formatDateValue === "function" ? options.formatDateValue : defaultFormatDateValue;
  const date = parseDateValue(dateValue);
  return date.getFullYear() === year && formatDateValue(date) === dateValue;
}

export function normalizePeriodizationMultiValue(value) {
  const rawValues = Array.isArray(value) ? value : String(value ?? "").split("|");
  return [...new Set(rawValues.map((item) => String(item).trim()).filter(Boolean))];
}

export function normalizePeriodizationDay(day = {}) {
  const normalized = {};
  periodizationScalarFields.forEach((key) => {
    const value = String(day[key] ?? "").trim();
    normalized[key] = key === "matchDay" && value.toUpperCase() === "N/A" ? "" : value;
  });
  periodizationMultiFields.forEach((key) => {
    normalized[key] = normalizePeriodizationMultiValue(day[key]);
  });
  const fieldUpdatedAt = {};
  if (day?.[periodizationFieldUpdatedAtKey] && typeof day[periodizationFieldUpdatedAtKey] === "object") {
    Object.entries(day[periodizationFieldUpdatedAtKey]).forEach(([key, value]) => {
      if (!periodizationTrackedFields.has(key)) {
        return;
      }
      const timestamp = new Date(value || 0).getTime();
      if (Number.isFinite(timestamp) && timestamp > 0) {
        fieldUpdatedAt[key] = new Date(timestamp).toISOString();
      }
    });
  }
  if (Object.keys(fieldUpdatedAt).length) {
    normalized[periodizationFieldUpdatedAtKey] = fieldUpdatedAt;
  }
  return normalized;
}

export function getPeriodizationFieldUpdatedAtMs(day = {}, field = "") {
  const timestamp = new Date(day?.[periodizationFieldUpdatedAtKey]?.[field] || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function isEmptyPeriodizationMergeValue(value) {
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  return String(value ?? "").trim() === "";
}

export function mergePeriodizationDayPreservingLocalEdits(localDay = {}, centralDay = {}) {
  const local = normalizePeriodizationDay(localDay);
  const central = normalizePeriodizationDay(centralDay);
  const merged = { ...central };
  const mergedMeta = {
    ...(central[periodizationFieldUpdatedAtKey] || {}),
    ...(local[periodizationFieldUpdatedAtKey] || {}),
  };
  periodizationTrackedFields.forEach((field) => {
    const localTimestamp = getPeriodizationFieldUpdatedAtMs(local, field);
    const centralTimestamp = getPeriodizationFieldUpdatedAtMs(central, field);
    if (localTimestamp && (!centralTimestamp || localTimestamp >= centralTimestamp)) {
      merged[field] = Array.isArray(local[field]) ? [...local[field]] : local[field];
      mergedMeta[field] = new Date(localTimestamp).toISOString();
      return;
    }
    if (centralTimestamp && (!localTimestamp || centralTimestamp > localTimestamp)) {
      merged[field] = Array.isArray(central[field]) ? [...central[field]] : central[field];
      mergedMeta[field] = new Date(centralTimestamp).toISOString();
      return;
    }
    if (isEmptyPeriodizationMergeValue(central[field]) && !isEmptyPeriodizationMergeValue(local[field])) {
      merged[field] = Array.isArray(local[field]) ? [...local[field]] : local[field];
    }
  });
  if (Object.keys(mergedMeta).length) {
    merged[periodizationFieldUpdatedAtKey] = mergedMeta;
  }
  return normalizePeriodizationDay(merged);
}

export function mergePeriodizationDayMapPreservingLocalEdits(localDays = {}, centralDays = {}) {
  const mergedDays = {};
  const dateValues = new Set([...Object.keys(centralDays || {}), ...Object.keys(localDays || {})]);
  dateValues.forEach((dateValue) => {
    const centralDay = centralDays?.[dateValue];
    const localDay = localDays?.[dateValue];
    if (centralDay && localDay) {
      mergedDays[dateValue] = mergePeriodizationDayPreservingLocalEdits(localDay, centralDay);
      return;
    }
    if (centralDay) {
      mergedDays[dateValue] = normalizePeriodizationDay(centralDay);
      return;
    }
    if (localDay) {
      mergedDays[dateValue] = normalizePeriodizationDay(localDay);
    }
  });
  return mergedDays;
}

export function createDefaultPeriodizationState(options = {}) {
  const formatDateValue = typeof options.formatDateValue === "function" ? options.formatDateValue : defaultFormatDateValue;
  const today = options.today instanceof Date ? options.today : new Date();
  const importedVersion = String(options.importedVersion || "");
  const importedDays =
    options.importedDays && typeof options.importedDays === "object" ? options.importedDays : {};
  return {
    selectedYear: today.getFullYear(),
    selectedMonthIndex: today.getMonth(),
    selectedDate: formatDateValue(new Date(today.getFullYear(), today.getMonth(), 1)),
    importVersion: importedVersion,
    days: importedDays,
  };
}

export function createPeriodizationStateAdapter(options = {}) {
  const formatDateValue = typeof options.formatDateValue === "function" ? options.formatDateValue : defaultFormatDateValue;
  const parseDateValue = typeof options.parseDateValue === "function" ? options.parseDateValue : defaultParseDateValue;
  const importedVersion = String(options.importedVersion || "");
  const importedDays = options.importedDays && typeof options.importedDays === "object" ? options.importedDays : {};
  const defaultPeriodizationState = createDefaultPeriodizationState({
    formatDateValue,
    importedDays,
    importedVersion,
    today: options.today,
  });

  function isDateValueInYear(dateValue, year = Number(String(dateValue).slice(0, 4))) {
    if (year < 1000 || year > 9999) return false;
    return isPeriodizationDateValueInYear(dateValue, year, { formatDateValue, parseDateValue });
  }

  function getScheduleEventsForDate(dateValue) {
    return typeof options.getScheduleEventsForDate === "function" ? options.getScheduleEventsForDate(dateValue) : [];
  }

  function getAllScheduleEvents() {
    return typeof options.getAllScheduleEvents === "function" ? options.getAllScheduleEvents() : [];
  }

  function getScheduleEventLabel(type) {
    return typeof options.getScheduleEventLabel === "function" ? options.getScheduleEventLabel(type) : "Training";
  }

  function isPeriodizationOffDay(day) {
    const schedule = String(day?.daySchedule || "").toLowerCase();
    const sessionType = String(day?.sessionType || "").toLowerCase();
    const load = String(day?.physicalLoad || "").toLowerCase();
    return schedule.includes("off") || sessionType.includes("off") || load.includes("off");
  }

  function getPeriodizationAutoMd(dateValue) {
    const targetDay = Date.parse(`${dateValue}T00:00:00Z`) / 864e5;
    let best = 9;
    for (const event of getAllScheduleEvents() || []) {
      const offset = event.type === "match" ? targetDay - Date.parse(`${event.date}T00:00:00Z`) / 864e5 : 9;
      if (
        offset >= -5 &&
        offset <= 3 &&
        (Math.abs(offset) < Math.abs(best) || (Math.abs(offset) === Math.abs(best) && offset < best))
      ) {
        best = offset;
      }
    }
    return best === 9 ? "" : `Match Day${best ? ` ${best > 0 ? "+" : ""}${best}` : ""}`;
  }

  function getPeriodizationScheduleDefaults(dateValue) {
    const events = getScheduleEventsForDate(dateValue);
    const mainEvent = events[0] ?? null;
    if (!mainEvent) {
      return {
        daySchedule: "Off",
        sessionType: "Off",
        physicalLoad: "Off",
        pitchSize: "",
      };
    }
    const type = mainEvent.type;
    const label = getScheduleEventLabel(type);
    return {
      daySchedule: type === "travel" ? "Travel Day" : label,
      sessionType:
        type === "training"
          ? "Training"
          : type === "match"
            ? "Match"
            : type === "recovery"
              ? "Recovery"
              : type === "off"
                ? "Off"
                : "",
      physicalLoad:
        type === "match"
          ? "Match"
          : type === "training"
            ? "Moderate"
            : type === "recovery"
              ? "Low"
              : type === "off"
                ? "Off"
                : "",
    };
  }

  function getDefaultPeriodizationDay(dateValue) {
    return normalizePeriodizationDay({
      seasonPhase: "Competition",
      matchDay: "",
      ...getPeriodizationScheduleDefaults(dateValue),
    });
  }

  function getPeriodizationDay(dateValue, state) {
    const savedDay = state?.days?.[dateValue] ?? {};
    const day = normalizePeriodizationDay({
      ...getDefaultPeriodizationDay(dateValue),
      ...savedDay,
    });
    if (getPeriodizationFieldUpdatedAtMs(savedDay, "matchDay")) {
      return day;
    }
    if (isPeriodizationOffDay(day)) {
      return { ...day, matchDay: "" };
    }
    const autoMatchDay = getPeriodizationAutoMd(dateValue);
    return autoMatchDay ? { ...day, matchDay: autoMatchDay } : day;
  }

  function mergePeriodizationImportedDays(days = {}) {
    const mergedDays = {};
    const dateValues = new Set([...Object.keys(importedDays), ...Object.keys(days || {})]);
    dateValues.forEach((dateValue) => {
      if (!isDateValueInYear(dateValue)) {
        return;
      }
      const importedDay = normalizePeriodizationDay(importedDays[dateValue] || {});
      const savedDay = normalizePeriodizationDay(days?.[dateValue] || {});
      const mergedDay = { ...importedDay };
      Object.entries(savedDay).forEach(([key, value]) => {
        // Timestamped empty fields are intentional clears, not missing imported values.
        if (getPeriodizationFieldUpdatedAtMs(savedDay, key)) {
          mergedDay[key] = value;
          return;
        }
        if (Array.isArray(value)) {
          if (value.length) {
            mergedDay[key] = value;
          }
          return;
        }
        if (String(value ?? "").trim()) {
          mergedDay[key] = value;
        }
      });
      mergedDays[dateValue] = normalizePeriodizationDay(mergedDay);
    });
    return mergedDays;
  }

  function clonePeriodizationState(source = defaultPeriodizationState) {
    const rawMonthIndex = Number(source.selectedMonthIndex);
    const selectedMonthIndex = Number.isFinite(rawMonthIndex)
      ? Math.min(11, Math.max(0, rawMonthIndex))
      : defaultPeriodizationState.selectedMonthIndex;
    const year = Number(source.selectedYear);
    const fallbackYear = Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : defaultPeriodizationState.selectedYear;
    const fallbackDate = formatDateValue(new Date(fallbackYear, selectedMonthIndex, 1));
    const selectedDate = isDateValueInYear(source.selectedDate) ? source.selectedDate : fallbackDate;
    const importVersion = String(source.importVersion || "");
    const days = {};
    if (source.days && typeof source.days === "object") {
      Object.entries(source.days).forEach(([dateValue, day]) => {
        if (isDateValueInYear(dateValue) && day && typeof day === "object") {
          days[dateValue] = normalizePeriodizationDay(day);
        }
      });
    }
    const mergedDays = importVersion === importedVersion ? days : mergePeriodizationImportedDays(days);
    return {
      selectedYear: parseDateValue(selectedDate).getFullYear(),
      selectedMonthIndex: parseDateValue(selectedDate).getMonth(),
      selectedDate,
      importVersion: importVersion === importedVersion ? importVersion : importedVersion,
      days: mergedDays,
    };
  }

  function mergePeriodizationStatePreservingLocalUi(localValue, centralValue) {
    let localState = null;
    let centralStateValue = null;
    try {
      localState = localValue ? JSON.parse(localValue) : null;
      centralStateValue = centralValue ? JSON.parse(centralValue) : null;
    } catch {
      return centralValue;
    }
    if (!localState || typeof localState !== "object" || !centralStateValue || typeof centralStateValue !== "object") {
      return centralValue;
    }
    const mergedDays = mergePeriodizationDayMapPreservingLocalEdits(localState.days, centralStateValue.days);
    return JSON.stringify({
      ...centralStateValue,
      days: mergedDays,
      selectedYear: localState.selectedYear ?? centralStateValue.selectedYear,
      selectedMonthIndex: localState.selectedMonthIndex ?? centralStateValue.selectedMonthIndex,
      selectedDate: localState.selectedDate ?? centralStateValue.selectedDate,
    });
  }

  return Object.freeze({
    clonePeriodizationState,
    defaultPeriodizationState,
    getDefaultPeriodizationDay,
    getPeriodizationAutoMd,
    getPeriodizationDay,
    getPeriodizationScheduleDefaults,
    isDateValueInYear,
    isPeriodizationOffDay,
    mergePeriodizationImportedDays,
    mergePeriodizationStatePreservingLocalUi,
    normalizePeriodizationDay,
    normalizePeriodizationMultiValue,
  });
}
