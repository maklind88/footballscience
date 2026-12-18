import { isTeamTraining } from "./periodization-plan-check.mjs";
import { isTrainingDay } from "./periodization-reuse.mjs";
import { normalizePeriodizationMultiValue, periodizationPhaseLibrary } from "./periodization-state.mjs";
import { weekDates } from "./periodization-templates.mjs";

export const focusOptions = Object.entries(periodizationPhaseLibrary)
  .flatMap(([phase, labels]) => labels.map(label => ({ phase, label })));

// Daily selections belong to the plan, not to individual Schedule activities.
export function focusWeek(start, getDay, getEvents) {
  return weekDates(start).flatMap(date => {
    const day = getDay(date);
    if (!isTrainingDay(day)) return [];
    const events = getEvents(date).filter(event => event?.date === date);
    if (events.some(event => ["match", "off", "recovery"].includes(event.type))) return [];
    if (events.some(event => event.type === "training") && !events.some(isTeamTraining)) return [];
    if (events.some(event => event.type === "travel") && !events.some(isTeamTraining) &&
        day.daySchedule !== "Training + Travel") return [];
    return [{
      date, md: String(day.matchDay || "").replace(/^Match Day\s*/, "MD"),
      matchPhases: normalizePeriodizationMultiValue(day.matchPhases),
      subPhases: normalizePeriodizationMultiValue(day.subPhases),
    }];
  });
}

// Used for the preview and again against the authoritative plan at save time.
export function focusAddition(day, label) {
  const option = focusOptions.find(item => item.label === label);
  if (!day || !option || day.subPhases.includes(label)) return null;
  const patch = { subPhases: [...day.subPhases, label] };
  if (!day.matchPhases.includes(option.phase)) patch.matchPhases = [...day.matchPhases, option.phase];
  return patch;
}
