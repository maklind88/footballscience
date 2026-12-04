import { formatScheduleDateValue, getScheduleMonthGridDates, parseScheduleDateValue } from "./events.mjs";

const minYear = 100;
const maxYear = 9999;
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "long" });
const monthYearFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "full" });
const daySteps = Object.freeze({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 });

function isSupportedDate(date) {
  return date.getFullYear() >= minYear && date.getFullYear() <= maxYear;
}

function inMonth(date, year, month) {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(date.getDate(), lastDay));
}

function dateForKey(date, key, shiftKey) {
  const weekday = (date.getDay() + 6) % 7;
  const day = key === "Home" ? -weekday : key === "End" ? 6 - weekday : daySteps[key];
  if (Number.isInteger(day)) return new Date(date.getFullYear(), date.getMonth(), date.getDate() + day);
  if (key === "PageUp" || key === "PageDown") {
    const delta = (key === "PageUp" ? -1 : 1) * (shiftKey ? 12 : 1);
    return inMonth(date, date.getFullYear(), date.getMonth() + delta);
  }
  return null;
}

export function bindScheduleDateJump(root, { getDate, onSelect }) {
  const widget = root?.querySelector?.("[data-schedule-date-jump]");
  if (!widget) return;

  const trigger = widget.querySelector("button");
  const panel = widget.querySelector("[role='dialog']");
  const dates = panel.querySelector("tbody");
  const monthControl = panel.querySelector("[data-schedule-jump-month]");
  const yearControl = panel.querySelector("[data-schedule-jump-year]");
  const monthLabel = panel.querySelector("#scheduleJumpMonthLabel");
  const prev = panel.querySelector("[data-schedule-jump-step='-1']");
  const next = panel.querySelector("[data-schedule-jump-step='1']");
  let activeDate;
  let selectedDateValue;

  monthControl.innerHTML = Array.from({ length: 12 }, (_, month) =>
    `<option value="${month}">${monthFormat.format(new Date(2000, month, 1))}</option>`
  ).join("");

  function focusActiveDay() {
    const day = dates.querySelector("[tabindex='0']");
    if (!day) return;
    day.focus({ preventScroll: true });
    const dayBox = day.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();
    if (dayBox.bottom > panelBox.bottom || dayBox.top < panelBox.top) {
      day.scrollIntoView({ block: "nearest" });
    }
  }

  function keepPanelInViewport() {
    if (panel.hidden) return;
    const viewportHeight = widget.ownerDocument.defaultView.innerHeight;
    panel.style.maxBlockSize = `${Math.max(0, viewportHeight - panel.getBoundingClientRect().top - 12)}px`;
  }

  function showMonth(date, focus = false) {
    if (!isSupportedDate(date)) return;
    activeDate = date;
    const year = date.getFullYear();
    const month = date.getMonth();
    const label = monthYearFormat.format(date);
    if (monthLabel.textContent !== label) monthLabel.textContent = label;
    monthControl.value = String(month);
    if (yearControl.value !== String(year)) yearControl.value = String(year);
    prev.disabled = year === minYear && month === 0;
    next.disabled = year === maxYear && month === 11;
    const activeValue = formatScheduleDateValue(date);
    const today = formatScheduleDateValue(new Date());
    const grid = getScheduleMonthGridDates(year, month);
    dates.innerHTML = Array.from({ length: 6 }, (_, week) => `<tr>${grid.slice(week * 7, week * 7 + 7).map((day) => {
      if (!isSupportedDate(day)) return "<td></td>";
      const value = formatScheduleDateValue(day);
      return `<td aria-selected="${value === selectedDateValue}"><button type="button" data-schedule-jump-day="${value}"
        class="${day.getMonth() !== month ? "is-adjacent-month" : ""}" tabindex="${value === activeValue ? 0 : -1}"
        aria-label="${dayFormat.format(day)}"${value === today ? ' aria-current="date"' : ""}>${day.getDate()}</button></td>`;
    }).join("")}</tr>`).join("");
    if (focus) focusActiveDay();
  }

  function applyYear() {
    if (panel.hidden) return;
    const year = yearControl.valueAsNumber;
    if (Number.isInteger(year) && year >= minYear && year <= maxYear) {
      if (year !== activeDate.getFullYear()) showMonth(inMonth(activeDate, year, activeDate.getMonth()));
    } else {
      yearControl.value = String(activeDate.getFullYear());
    }
  }

  function close({ restoreFocus = false } = {}) {
    if (panel.hidden) return;
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  trigger.addEventListener("click", () => {
    if (!panel.hidden) {
      close();
      return;
    }
    const selected = parseScheduleDateValue(getDate());
    selectedDateValue = formatScheduleDateValue(selected);
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    keepPanelInViewport();
    showMonth(isSupportedDate(selected) ? selected : new Date(), true);
  });

  panel.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || panel.hidden) return;
    const { scheduleJumpDay, scheduleJumpStep } = button.dataset;
    if (scheduleJumpDay) {
      close();
      onSelect(scheduleJumpDay);
    } else if (scheduleJumpStep) {
      showMonth(inMonth(activeDate, activeDate.getFullYear(), activeDate.getMonth() + Number(scheduleJumpStep)));
    }
  });

  monthControl.addEventListener("change", () => {
    if (!panel.hidden) showMonth(inMonth(activeDate, activeDate.getFullYear(), Number(monthControl.value)));
  });
  yearControl.addEventListener("input", () => {
    if (yearControl.value.length === 4) applyYear();
  });
  yearControl.addEventListener("change", applyYear);

  widget.addEventListener("keydown", (event) => {
    if (panel.hidden) return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close({ restoreFocus: true });
      return;
    }
    if (event.target === yearControl && event.key === "Enter") {
      event.preventDefault();
      applyYear();
      focusActiveDay();
      return;
    }
    if (event.target.closest("[data-schedule-jump-day]")) {
      const date = dateForKey(parseScheduleDateValue(event.target.dataset.scheduleJumpDay), event.key, event.shiftKey);
      if (date) {
        event.preventDefault();
        showMonth(date, true);
      }
    }
  });

  widget.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !widget.contains(event.relatedTarget)) close();
  });

  widget.ownerDocument.addEventListener("pointerdown", (event) => {
    if (!widget.contains(event.target)) close();
  });
  widget.ownerDocument.defaultView.addEventListener("resize", keepPanelInViewport);
}
