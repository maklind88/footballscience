const DAY = 86400000;
const date = iso => new Date(iso + "T00:00:00Z");
const key = value => new Date(value).toISOString().slice(0, 10);

export function validDate(iso) {
  return /^\d{4}-\d\d-\d\d$/.test(iso) && Number.isFinite(+date(iso)) && key(date(iso)) === iso;
}

export const addDays = (iso, count) => key(+date(iso) + DAY * count);
export const indexInWeek = iso => (date(iso).getUTCDay() + 6) % 7;
export const weekStart = iso => addDays(iso, -indexInWeek(iso));
export const dateNumber = iso => Number(iso.slice(-2));

export function dateRange(from, to, max = 62) {
  if (!validDate(from) || !validDate(to) || from > to) return [];
  const length = (date(to) - date(from)) / DAY + 1;
  if (length > max) return [];
  return Array.from({ length }, (_, i) => addDays(from, i));
}

export const weekDays = iso => dateRange(weekStart(iso), addDays(weekStart(iso), 6));

export function monthDays(iso, offset = 0) {
  const d = date(iso);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset + 1, 0);
  return dateRange(key(start), key(end));
}

export function shiftPeriod(iso, mode, offset) {
  if (mode === "day") return addDays(iso, offset);
  if (mode === "week") return addDays(iso, offset * 7);
  const range = monthDays(iso, offset);
  return range[Math.min(dateNumber(iso), range.length) - 1];
}

const format = options => {
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
  return iso => formatter.format(date(iso));
};

export const showDate = format({ weekday: "long", month: "short", day: "numeric" });
export const shortDate = format({ month: "short", day: "numeric" });
export const weekday = format({ weekday: "short" });
export const monthName = format({ month: "long", year: "numeric" });
export const weekName = iso => shortDate(weekStart(iso)) + " – " + shortDate(addDays(weekStart(iso), 6));
