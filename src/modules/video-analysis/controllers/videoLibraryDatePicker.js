import { renderVideoLibraryDatePickerDays } from "../components/VideoLibraryDatePicker.js";
import { addMonths, isoMonth } from "../services/videoCalendarDates.js";

const triggerSelector = "[data-video-library-picker-trigger]";
const daySelector = "[data-video-library-picker-day]";
const openPickers = new WeakMap();
const dayOffsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function placePicker(picker, trigger) {
  const rect = trigger.getBoundingClientRect();
  const { clientWidth, clientHeight } = picker.ownerDocument.documentElement;
  const width = picker.offsetWidth;
  const height = picker.offsetHeight;
  const below = rect.bottom + 6;
  const idealTop = below + height <= clientHeight ? below : rect.top - height - 6;
  picker.style.left = `${Math.max(8, Math.min(rect.right - width, clientWidth - width - 8))}px`;
  picker.style.top = `${Math.max(8, idealTop)}px`;
}

export function bindVideoLibraryDatePicker(root, onSelect) {
  openPickers.get(root)?.abort();
  const trigger = root.querySelector(triggerSelector);
  const picker = root.querySelector("#video-library-date-picker");
  if (!trigger || !picker) return;
  const monthSelect = picker.querySelector("[data-video-library-picker-month]");
  const yearInput = picker.querySelector("[data-video-library-picker-year]");
  const days = picker.querySelector("[data-video-library-picker-days]");
  const initialMonth = picker.dataset.month;
  let visibleMonth = initialMonth;

  const showMonth = (month, focusDate) => {
    const [year, monthNumber] = month.split("-");
    if (!isoMonth(month) || Number(year) < Number(yearInput.min) || Number(year) > Number(yearInput.max)) return false;
    visibleMonth = month;
    monthSelect.value = monthNumber;
    yearInput.value = year;
    days.innerHTML = renderVideoLibraryDatePickerDays(month, picker.dataset.date, focusDate);
    return true;
  };

  picker.onbeforetoggle = event => {
    if (event.newState === "open") showMonth(initialMonth);
    else openPickers.get(root)?.abort();
  };

  picker.ontoggle = event => {
    if (event.newState !== "open" || !picker.matches(":popover-open")) return;
    placePicker(picker, trigger);
    days.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
    const lifetime = new AbortController();
    openPickers.set(root, lifetime);
    const win = picker.ownerDocument.defaultView;
    const reposition = event => {
      if (!picker.contains(event.target)) placePicker(picker, trigger);
    };
    win.addEventListener("resize", reposition, { signal: lifetime.signal });
    win.addEventListener("scroll", reposition, { capture: true, signal: lifetime.signal });
  };

  picker.onclick = event => {
    const step = event.target.closest("[data-video-library-picker-step]");
    if (step) {
      showMonth(addMonths(visibleMonth, Number(step.dataset.videoLibraryPickerStep)));
      return;
    }
    const day = event.target.closest(daySelector);
    if (!day) return;
    picker.hidePopover();
    onSelect(day.dataset.videoLibraryPickerDay);
    root.querySelector(triggerSelector)?.focus({ preventScroll: true });
  };

  picker.onchange = event => {
    if (event.target !== monthSelect && event.target !== yearInput) return;
    if (!showMonth(`${yearInput.value}-${monthSelect.value}`)) yearInput.value = visibleMonth.slice(0, 4);
  };

  picker.onkeydown = event => {
    const date = event.target.closest(daySelector)?.dataset.videoLibraryPickerDay;
    const offset = dayOffsets[event.key];
    if (!date || !offset || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const target = new Date(`${date}T00:00:00Z`);
    target.setUTCDate(target.getUTCDate() + offset);
    const next = target.toISOString().slice(0, 10);
    if (showMonth(isoMonth(next), next)) days.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  };
}
