export const squadRecentAvailabilityDays = 14;

const compactDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function parseDateValue(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
    return null;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function normalizeSquadAvailabilityPeriod(period) {
  const { startDate, endDate } = period ?? {};
  return parseDateValue(startDate) && parseDateValue(endDate) && startDate <= endDate
    ? { startDate, endDate }
    : null;
}

export function formatSquadAvailabilityPeriod(period) {
  if (!period) return "Season";
  const start = parseDateValue(period.startDate);
  const end = parseDateValue(period.endDate);
  if (!start || !end) return "Season";
  if (period.startDate === period.endDate) return fullDate.format(end);
  const startFormatter = start.getUTCFullYear() === end.getUTCFullYear() ? compactDate : fullDate;
  return `${startFormatter.format(start)} – ${fullDate.format(end)}`;
}

export function getRecentSquadAvailabilityPeriod(today = new Date()) {
  const year = String(today.getFullYear()).padStart(4, "0");
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  const endDate = `${year}-${month}-${day}`;
  const start = parseDateValue(endDate);
  start.setUTCDate(start.getUTCDate() - (squadRecentAvailabilityDays - 1));
  return { startDate: start.toISOString().slice(0, 10), endDate };
}
