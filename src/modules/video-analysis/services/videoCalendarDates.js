export const calendarMonthNames = Object.freeze([
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]);
export const calendarWeekdays = Object.freeze(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);

export function formatDate(value = "") {
  const [year, month, day] = String(value).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value || "No date";
}

export function isoMonth(value = "") {
  return String(value || "").match(/^(\d{4}-(?:0[1-9]|1[0-2]))(?:-|$)/)?.[1] || "";
}

export function currentIsoDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function addMonths(month, offset) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function calendarMonthDates(month, minimumWeeks = 0) {
  const first = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const offset = (first.getUTCDay() + 6) % 7;
  const days = end.getUTCDate();
  const count = Math.max(minimumWeeks, Math.ceil((offset + days) / 7)) * 7;
  return Array.from({ length: count }, (_, index) => {
    const day = index - offset + 1;
    return day >= 1 && day <= days ? `${month}-${String(day).padStart(2, "0")}` : "";
  });
}
