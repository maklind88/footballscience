import { calendarMonthDates, calendarMonthNames, calendarWeekdays, currentIsoDate, formatDate } from "../services/videoCalendarDates.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { escapeHtml } from "./renderHelpers.js";

const dayLabel = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export function renderVideoLibraryDatePickerDays(month, selectedDate, focusedDate) {
  const today = currentIsoDate();
  const dates = calendarMonthDates(month, 6);
  const active = [focusedDate, selectedDate, today].find(date => date && dates.includes(date)) || dates.find(Boolean);
  return dates.map(date => date
    ? `<button type="button" data-video-library-picker-day="${date}"
        aria-label="${escapeHtml(dayLabel.format(new Date(`${date}T00:00:00Z`)))}"
        aria-pressed="${date === selectedDate}" ${date === today ? 'aria-current="date"' : ""}
        tabindex="${date === active ? 0 : -1}">${Number(date.slice(-2))}</button>`
    : '<span aria-hidden="true"></span>').join("");
}

export function renderVideoLibraryDatePicker(month, selectedDate = "") {
  const [year, monthNumber] = month.split("-");
  return `
    <button type="button" class="video-analysis-calendar-date" data-video-library-picker-trigger
      popovertarget="video-library-date-picker" aria-haspopup="dialog" aria-label="Go to date" title="Go to date"
      ${selectedDate ? `aria-description="Selected date: ${escapeHtml(formatDate(selectedDate))}"` : ""}>
      ${playerHeaderIcon("calendarDays")}
    </button>
    <div id="video-library-date-picker" class="video-analysis-calendar-picker" popover="auto"
      role="dialog" aria-label="Choose a date" data-month="${escapeHtml(month)}" data-date="${escapeHtml(selectedDate)}">
      <div class="video-analysis-calendar-picker__nav">
        <button type="button" data-video-library-picker-step="-1" aria-label="Previous month">${playerHeaderIcon("chevronLeft")}</button>
        <select data-video-library-picker-month aria-label="Month">
          ${calendarMonthNames.map((label, index) => {
            const value = String(index + 1).padStart(2, "0");
            return `<option value="${value}" ${value === monthNumber ? "selected" : ""}>${label}</option>`;
          }).join("")}
        </select>
        <input type="number" data-video-library-picker-year aria-label="Year" min="1900" max="2199" step="1" value="${escapeHtml(year)}">
        <button type="button" data-video-library-picker-step="1" aria-label="Next month">${playerHeaderIcon("chevronRight")}</button>
      </div>
      <div class="video-analysis-calendar-picker__weekdays" aria-hidden="true">${calendarWeekdays.map(day => `<span>${day}</span>`).join("")}</div>
      <div class="video-analysis-calendar-picker__days" role="group" aria-label="Days" data-video-library-picker-days>
        ${renderVideoLibraryDatePickerDays(month, selectedDate)}
      </div>
    </div>
  `;
}
