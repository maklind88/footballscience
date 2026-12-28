import { createLift } from "./performance-lift.mjs";
import { validSchedule } from "./performance-schedule-source.mjs";
import { isValidDate, shiftDate, weekDates } from "./performance-overview.mjs";

export function mountLiftWorkspace({ root, params, getToken, escape, active, getLiftSquad, getEvents, getSessionType, teamReady = () => true }) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(new Date());
  const initial = params.get("performanceDate");
  let day = isValidDate(initial) ? initial : today;
  root.innerHTML = `<div class="pr-room">
    <header class="pr-lift-toolbar">
      <h1>Performance Room</h1>
      <div role="group" aria-label="Lift calendar">
        <button type="button" data-lift-step="-7" aria-label="Previous week">‹</button>
        <input type="date" data-lift-date aria-label="Lift date">
        <button type="button" data-lift-step="7" aria-label="Next week">›</button>
        <button type="button" data-lift-step="0">Today</button>
      </div>
    </header>
    <p data-lift-calendar-notice role="status" hidden>Team calendar unavailable. You can still plan a Lift session by date.</p>
    <section class="pr-panel pr-lift" data-pr-lift></section>
  </div>`;
  const shell = root.firstElementChild;
  const date = shell.querySelector("[data-lift-date]");
  const editor = shell.querySelector("[data-pr-lift]");
  const notice = shell.querySelector("[data-lift-calendar-notice]");
  const lift = createLift({ getToken, escape, active, getLiftSquad, openDate(next) { date.value = day = next; mount(); } });

  function mount() {
    notice.hidden = teamReady();
    const dates = weekDates(day);
    const events = validSchedule(getEvents(), dates[0], shiftDate(dates[0], 7));
    const calendar = dates.map(date => {
      const rows = events.filter(event => event.date === date);
      return { date, events: rows, sessionType: rows.length ? getSessionType(date) : "" };
    });
    lift.mount(editor, day, calendar);
  }

  function select(next) {
    if (!active()) return;
    if (next !== day && isValidDate(next) && lift.canLeave()) {
      day = next;
      mount();
    }
    date.value = day;
  }
  date.onchange = () => select(date.value);
  shell.onclick = event => {
    const control = event.target.closest("[data-pr-action=day], [data-lift-step]");
    if (!control) return;
    if (control.dataset.prValue) {
      select(control.dataset.prValue);
      editor.querySelector('[data-pr-action=day][aria-pressed=true]')?.focus({ preventScroll: true });
    } else {
      const step = Number(control.dataset.liftStep);
      select(step ? shiftDate(day, step) : today);
    }
  };
  date.value = day;
  lift.selectPlayer(params.get("performancePlayer") || "");
  mount();
  return {
    active: () => active() && shell.isConnected,
    refreshTeam() {
      // A late sync can enrich the board, never replace an editor or dialog.
      if (!notice.hidden && teamReady() && lift.canRefreshBoard()) mount();
    },
    reset: () => { lift.reset(); shell.remove(); },
  };
}
