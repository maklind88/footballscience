import { addCalendarDays } from "../../core/runtime-ui-helpers.mjs";

const daysPerWeek = 7;

export function getSessionPlannerWeekDates(date) {
  const monday = addCalendarDays(date, -((date.getDay() + 6) % daysPerWeek));
  return Array.from({ length: daysPerWeek }, (_, index) => addCalendarDays(monday, index));
}

// Browsing only changes the visible week. Selecting a date opens that day's session.
export function createSessionPlannerDateNavigation({ getStrip, renderWeek, parseDate, formatDate }) {
  function scroll(direction) {
    if (!Number.isFinite(direction) || !direction) return;
    const strip = getStrip();
    const firstDate = strip?.querySelector("[data-session-date]")?.dataset.sessionDate;
    if (!firstDate) return;

    const nextWeek = addCalendarDays(parseDate(firstDate), Math.sign(direction) * daysPerWeek);
    strip.innerHTML = renderWeek(formatDate(nextWeek));
  }

  return { scroll };
}
