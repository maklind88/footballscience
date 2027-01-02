import { createHomeAgenda } from "../home/home-agenda.mjs";
import { formatScheduleDateValue } from "../schedule/events.mjs";
import { meetingConflict } from "./process.mjs";
import { dayMarkup } from "./booking-day.mjs";

// Keep one tab stop in the time picker. Browsing slots never edits the form.
function visiblePage(grid) {
  const row = grid.children[4].offsetTop - grid.firstElementChild.offsetTop;
  return Math.max(1, Math.round(grid.clientHeight / row)) * row;
}

function updateArrows(grid) {
  const [up, down] = grid.parentElement.querySelectorAll("[data-page-times]");
  if (!up) return;
  up.setAttribute("aria-disabled", grid.scrollTop < 1);
  down.setAttribute("aria-disabled", grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 1);
}

function browseTimes(event) {
  const button = event.target.closest("[data-use-time]");
  if (!button) return;
  const grid = button.parentElement;
  const choices = [...grid.children];
  const index = choices.indexOf(button);
  const target = {
    ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - 4, ArrowDown: index + 4,
    Home: 0, End: choices.length - 1,
  }[event.key];
  if (!Number.isInteger(target)) return;
  event.preventDefault();
  const next = choices[Math.max(0, Math.min(choices.length - 1, target))];
  grid.querySelector('[tabindex="0"]').tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
}

function positionTimes(grid, previous) {
  if (!grid) return;
  const anchor = grid.querySelector('[tabindex="0"]');
  grid.scrollTop = previous ?? anchor.offsetTop - (grid.clientHeight - anchor.offsetHeight) / 2;
  // The platform restores dialog scroll on each redraw. Capture the new
  // position even at zero, which does not cause a native scroll event.
  grid.ownerDocument.defaultView.footballScienceOverlayStability?.capture?.(grid);
  updateArrows(grid);
  grid.addEventListener("scroll", () => updateArrows(grid), { passive: true });
}

// One read-only calendar per open editor. No names, notes or proposed times
// are sent to Schedule. Its existing client owns refresh, expiry and withdrawal.
export function bindBookingDay(editor, model, context) {
  const { el, ref } = editor;
  const { win, getCurrentUser, getAuthToken, getSchedule, isCurrent } = context;
  const doc = el.ownerDocument;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let panel, date, agenda, previousMarkup, tick;
  const active = () => el.open && el.isConnected && !el.matches(".sd-in-session, .sd-closing") &&
    el.querySelector("[data-booking-settings]")?.open && editor.row?.staff.canManage && isCurrent();
  // The agenda API always resolves the actor's primary team. Never show it for
  // another selected team. Without an explicit selection SDP resolves the primary too.
  const sameTeam = () => !context.teamId || getCurrentUser()?.teamId === model.teamId;
  const feed = createHomeAgenda({
    win, getCurrentUser, getAuthToken, canAccessSchedule: () => active() && sameTeam(),
    onChange(value) {
      if (!active() || !panel?.isConnected || doc.hidden || (value && value.date !== date)) return;
      agenda = value;
      render();
    },
  });

  // Only scroll the list, including on rotation. Keep the date and time fields in place.
  const resize = new win.ResizeObserver(([{ target: list }]) => {
    if (!panel?.contains(list)) return;
    const overflow = list.scrollHeight > list.clientHeight;
    list.tabIndex = overflow ? 0 : -1;
    const chosen = list.querySelector("[data-slot=selected]");
    if (overflow && chosen && !list.contains(doc.activeElement)) {
      list.scrollTop = chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2;
      win.footballScienceOverlayStability?.capture?.(list);
    }
  });

  function render() {
    const { elements: fields } = el.querySelector("form");
    if (date !== fields.date.value) return;
    const meetings = model.managed.flatMap(row => row.scheduled.filter(m => row !== editor.row || m.id !== ref));
    const duration = fields.duration.validity.valid && !fields.cancelMeeting?.checked ? fields.duration.valueAsNumber : 0;
    const now = new Date();
    const today = formatScheduleDateValue(now);
    const earliest = date === today ? now.getHours() * 60 + now.getMinutes() + 1 : date < today ? 1440 : 0;
    // A booking can stay open past the next start time or midnight.
    win.clearTimeout(tick);
    if (date >= today) tick = win.setTimeout(sync, 60000 - now.getSeconds() * 1000 - now.getMilliseconds());
    const markup = dayMarkup({
      date, time: fields.time.value, duration, deviceZone, agenda, meetings, earliest,
      schedule: agenda == null ? {} : getSchedule?.(),
      // A gap alone cannot resolve duplicate bookings or the quarterly review rule.
      canUseTime: time => !meetingConflict(editor.row.plan.meetings, {
        status: "scheduled", id: ref || "", date, time, duration,
        templateId: fields.templateId.value, areaId: fields.areaId.value,
      }),
    });
    if (previousMarkup === markup) return;
    const focused = panel.contains(doc.activeElement) ? doc.activeElement : null;
    const scroll = panel.querySelector("ol")?.scrollTop || 0;
    const pickerTop = focused?.closest(".sd-time-picker") && panel.querySelector(".sd-times").scrollTop;
    resize.disconnect();
    previousMarkup = markup;
    panel.innerHTML = markup;
    const list = panel.querySelector("ol");
    if (list) resize.observe(list);
    const grid = panel.querySelector(".sd-times");
    positionTimes(grid, pickerTop);
    if (focused) {
      let next;
      if (focused.dataset.useTime) next = grid?.querySelector(`[data-use-time="${focused.dataset.useTime}"]`);
      if (focused.dataset.pageTimes) next = panel.querySelector(`[data-page-times="${focused.dataset.pageTimes}"]`);
      if (focused.matches("ol") && list) {
        list.tabIndex = 0;
        list.scrollTop = scroll;
        next = list;
      }
      (next || fields.time).focus({ preventScroll: true });
    }
  }

  function reset() {
    resize.disconnect();
    win.clearTimeout(tick);
    feed.clear();
    panel?.replaceChildren();
    panel = date = agenda = previousMarkup = undefined;
  }

  function sync() {
    if (!active()) {
      doc.removeEventListener("visibilitychange", sync);
      return reset();
    }
    doc.addEventListener("visibilitychange", sync);
    if (doc.hidden) return reset();
    const next = el.querySelector(".sd-booking-day");
    const value = el.querySelector("[name=date]").value;
    if (panel !== next || date !== value) {
      reset();
      panel = next;
      date = value;
      if (date && sameTeam() && /^20\d\d-\d\d-\d\d$/.test(date)) feed.sync(date);
      else agenda = null;
    }
    render();
  }

  // Choosing another person replaces the form. Pause/resume and Conversation
  // Mode keep the dialog but must immediately release the day on a shared screen.
  const observer = new win.MutationObserver(sync);
  observer.observe(el, { childList: true, attributeFilter: ["open", "class"] });
  el.addEventListener("toggle", event => {
    if (event.target.matches("[data-booking-settings]")) sync();
  }, true);
  function changed(event) {
    if (["date", "time", "duration", "templateId", "areaId", "cancelMeeting"].includes(event.target.name)) sync();
  }
  el.addEventListener("input", changed);
  el.addEventListener("change", changed);
  el.addEventListener("keydown", browseTimes);
  el.addEventListener("click", event => {
    let button = event.target.closest("[data-use-time], [data-page-times]");
    if (!button || !active() || !panel?.contains(button) || button.form.inert) return;
    if (button.dataset.pageTimes) {
      const grid = panel.querySelector(".sd-times");
      grid.scrollTop += Number(button.dataset.pageTimes) * visiblePage(grid);
      return;
    }
    // Recheck the clock before applying a choice, even if a timer was throttled.
    sync();
    if (!panel?.contains(button)) {
      button = panel?.querySelector(`[data-use-time="${button.dataset.useTime}"]`);
      if (!button) return;
    }
    const time = button.form.elements.time;
    button.focus({ preventScroll: true });
    if (time.value === button.dataset.useTime) return;
    time.value = button.dataset.useTime;
    time.dispatchEvent(new win.Event("input", { bubbles: true }));
    time.dispatchEvent(new win.Event("change", { bubbles: true }));
  });
  sync();
}
