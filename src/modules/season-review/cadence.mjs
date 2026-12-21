export const cadences = Object.freeze(["weekly", "fortnightly", "monthly", "matches-5", "custom"]);
export const validIntervalDays = days => Number.isSafeInteger(days) && days > 0;

function validDay(value) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) && !value.startsWith("0000") &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function monthlyDay(item, after) {
  // Follow the original day through short months, including a move before the first check-in.
  const enteredMonthly = item.history?.findLast(record => record.nextCadence === "monthly");
  const carried = item.reschedules?.findLast(move => move.carried && move.nextCadence === "monthly");
  const pattern = carried && (!enteredMonthly || carried.nextDate > enteredMonthly.nextDate) ? carried : enteredMonthly;
  const firstDue = pattern?.nextDate || [item.history?.[0]?.scheduledFor, item.reschedules?.[0]?.scheduledFor]
    .filter(validDay).sort()[0] || item.dueDate;
  const day = Number(firstDue.slice(-2));
  const candidate = new Date(after);
  function setMonth(offset) {
    candidate.setUTCMonth(candidate.getUTCMonth() + offset + 1, 0);
    candidate.setUTCDate(Math.min(day, candidate.getUTCDate()));
  }
  setMonth(item.dueDate.slice(0, 7) === after.slice(0, 7) ? 1 : 0);
  if (candidate.getTime() <= Date.parse(after)) setMonth(1);
  return candidate;
}

// The preview may explain a later date, but a suggestion stays within the chosen season.
export function suggestedNextDate(item, checkInDate, season, { previewBeyondSeason = false } = {}) {
  if (!season || !cadences.includes(item?.cadence) || item.cadence === "matches-5" || item.status === "closed") return "";
  const inSeason = day => validDay(day) && day >= season.startsOn && day <= season.endsOn;
  if (!inSeason(checkInDate) || !inSeason(item.dueDate)) return "";
  const after = checkInDate > item.dueDate ? checkInDate : item.dueDate;
  let candidate;
  if (item.cadence === "monthly") {
    candidate = monthlyDay(item, after);
  } else {
    const days = item.cadence === "custom" ? item.intervalDays : item.cadence === "weekly" ? 7 : 14;
    if (!validIntervalDays(days)) return "";
    const period = days * 86400000;
    const due = Date.parse(item.dueDate);
    candidate = new Date(due + (Math.floor((Date.parse(after) - due) / period) + 1) * period);
  }
  if (!Number.isFinite(candidate.getTime())) return "";
  const result = candidate.toISOString().slice(0, 10);
  return result > after && (previewBeyondSeason ? validDay(result) : inSeason(result)) ? result : "";
}
