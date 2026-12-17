import {
  isEmptyPeriodizationMergeValue as empty, isPeriodizationDateValueInYear, normalizePeriodizationDay,
  periodizationOptionLibrary,
} from "./periodization-state.mjs";

const tactics = ["matchPhases", "subPhases", "teamPrinciples", "miniGamePrinciples"];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function isTrainingDay(day) {
  return ["Training", "Training + Travel"].includes(day?.daySchedule) &&
    !["Off", "Match", "Recovery"].includes(day.sessionType) &&
    !["Off", "Match"].includes(day.physicalLoad) && day.matchDay !== "Match Day";
}

// Phase selections govern the available sub-phases and principles. Only fill
// gaps when the existing parent selections agree with the previous plan.
export function reuseOptions(source, target) {
  if (!isTrainingDay(source) || !isTrainingDay(target)) return [];
  const from = normalizePeriodizationDay(source);
  const to = normalizePeriodizationDay(target);
  const options = [];
  const focus = {};
  for (const key of tactics) {
    if (empty(to[key]) && !empty(from[key])) focus[key] = from[key];
  }
  const compatible = ["matchPhases", "subPhases"].every((key, index) => {
    if (!empty(to[key])) return same([...from[key]].sort(), [...to[key]].sort());
    return tactics.slice(index + 1).every(field => empty(to[field]));
  });
  if (compatible && Object.keys(focus).length) options.push({ id: "focus", label: "Tactical Focus", fields: focus });
  if (!to.gkFocus && from.gkFocus) options.push({ id: "gkFocus", label: "GK Focus", fields: { gkFocus: from.gkFocus } });
  for (const [id, label] of [["pitchSize", "Pitch Size"], ["physicalLoad", "Physical Load"]]) {
    if (!to[id] && periodizationOptionLibrary[id].includes(from[id])) {
      options.push({ id, label, fields: { [id]: from[id] } });
    }
  }
  return options;
}

export function previousPlans(state, getDay) {
  const date = state.selectedDate;
  const target = getDay(date);
  if (!isTrainingDay(target)) return [];
  const matches = [], other = [];
  for (const from of Object.keys(state.days).filter(d => d < date).sort().reverse()) {
    if (!isPeriodizationDateValueInYear(from, Number(from.slice(0, 4)))) continue;
    const source = getDay(from);
    const options = reuseOptions(source, target);
    if (!options.length) continue;
    const list = source.matchDay === target.matchDay ? matches : other;
    if (list.length < 12) list.push({ from, source, options });
    if (matches.length === 12) break;
  }
  return matches.concat(other).slice(0, 12);
}
