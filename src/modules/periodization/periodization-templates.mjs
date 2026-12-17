import { isTrainingDay, reuseOptions } from "./periodization-reuse.mjs";

export const templateGroups = { focus: "Tactical Focus", physicalLoad: "Physical Load", pitchSize: "Pitch Size" };
export const templateFields = {
  matchPhases: "Match phases", subPhases: "Sub phases", teamPrinciples: "Team principles",
  miniGamePrinciples: "Mini-game principles", physicalLoad: "Physical load", pitchSize: "Pitch size",
};
const training = { daySchedule: "Training", sessionType: "Training" };
const protectedTypes = { off: "Off", travel: "Travel", recovery: "Recovery", match: "Match" };

export function weekDates(start) {
  return Array.from({ length: 7 }, (_, i) => new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10));
}

export function describeWeek(start, events, getDay) {
  const dates = weekDates(start);
  const matches = events.filter(event => event.type === "match" && dates.includes(event.date));
  if (matches.length !== 1) return null;
  const anchor = dates.indexOf(matches[0].date);
  return dates.map((date, index) => {
    const day = getDay(date);
    const offset = index - anchor;
    const md = offset ? (offset > 0 ? "+" : "") + offset : "";
    const blocked = events.find(event => event.date === date && Object.hasOwn(protectedTypes, event.type));
    const activity = !offset ? "Match" : blocked ? protectedTypes[blocked.type] : day.daySchedule;
    const eligible = !blocked && offset >= -5 && offset <= 3 && isTrainingDay(day) &&
      activity === "Training" && day.matchDay === "Match Day " + md;
    const fields = Object.fromEntries(Object.keys(templateFields).map(key => [key, day[key]]));
    return { date, activity, offset, md, eligible, fields };
  });
}

// The stored snapshot contains no calendar events, notes or links to mutable day objects.
export function captureSlots(days) {
  const slots = {};
  for (const day of days) {
    if (!day.eligible) continue;
    const fields = {};
    for (const option of reuseOptions({ ...training, ...day.fields }, training)) {
      if (Object.hasOwn(templateGroups, option.id)) Object.assign(fields, option.fields);
    }
    if (Object.keys(fields).length) slots[day.offset] = fields;
  }
  return slots;
}

// Identical selection rules for the visible preview and the server-side write.
export function weekPatches(days, slots, groups) {
  const patches = {};
  for (const day of days) {
    if (!day.eligible || !slots[day.offset]) continue;
    const fields = {};
    const options = reuseOptions({ ...training, ...slots[day.offset] }, { ...training, ...day.fields });
    for (const option of options) {
      if (groups.includes(option.id)) Object.assign(fields, option.fields);
    }
    if (Object.keys(fields).length) patches[day.date] = fields;
  }
  return patches;
}
