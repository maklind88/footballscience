import { createHomeAgenda } from "../home/home-agenda.mjs";
import { formatScheduleDateValue } from "../schedule/events.mjs";
import { meetingConflict } from "./process.mjs";
import { dayMarkup } from "./booking-day.mjs";

// One read-only calendar per open editor. No names, notes or proposed times
// are sent to Schedule. Its existing client owns refresh, expiry and withdrawal.
export function bindBookingDay(editor, model, context) {
  const { el, ref } = editor;
  const { win, getCurrentUser, getAuthToken, getSchedule, isCurrent } = context;
  const doc = el.ownerDocument;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let panel, date, agenda, previousMarkup;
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
    if (overflow && chosen && !panel.contains(doc.activeElement)) {
      list.scrollTop = chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2;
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
    const focused = panel.contains(doc.activeElement);
    const scroll = panel.querySelector("ol")?.scrollTop || 0;
    resize.disconnect();
    previousMarkup = markup;
    panel.innerHTML = markup;
    const list = panel.querySelector("ol");
    if (list) resize.observe(list);
    if (focused) {
      if (list) list.scrollTop = scroll;
      (list?.scrollHeight > list?.clientHeight ? list : fields.time).focus({ preventScroll: true });
    }
  }

  function reset() {
    resize.disconnect();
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
  el.addEventListener("click", event => {
    const button = event.target.closest("[data-use-time]");
    if (!button || !active() || !panel?.contains(button) || button.form.inert) return;
    const time = button.form.elements.time;
    time.value = button.dataset.useTime;
    time.focus({ preventScroll: true });
    time.dispatchEvent(new win.Event("input", { bubbles: true }));
    time.dispatchEvent(new win.Event("change", { bubbles: true }));
  });
  sync();
}
