import { createHomeAgenda } from "../home/home-agenda.mjs";
import { addDaysToDateValue } from "./presentation-deck-defaults.mjs";
import { linkedWeek } from "./presentation-week.mjs";
import { weekContent } from "./presentation-week-renderer.mjs";
import { createWeekFocus } from "./presentation-week-focus.mjs";

// Use the same authenticated, expiring day projections as Home. Only one week
// per meeting window is live, even when there are dozens of thumbnail copies.
export function createWeekFeed(editor) {
  const { win, documentRef, dependencies, view, state } = editor;
  const services = dependencies.accessServices;
  let active;

  function scope() {
    const user = services?.getUser?.();
    if (!user?.id || !services.getToken || !state.isOpen) return "";
    return JSON.stringify([user.id, user.teamId, user.organizationId, user.role]);
  }

  function refreshViews(navigation = false) {
    const model = view.renderedModel;
    if (!model || !state.isOpen) return;
    const container = view.root.querySelector("[data-presentation-stage] > .presentation-slide .presentation-week");
    if (container) {
      container.innerHTML = weekContent(model, model.slides[model.slideIndex]);
      // Rebind fresh day nodes at the current click before the browser can paint.
      const playback = editor.tools.motionPlayback;
      if (model.presenting || playback.status().preview) {
        playback.mount(view.root, model, editor.player.playbackSession.readyAt());
      }
    }
    if (!navigation) editor.player.thumbnails.refreshWeeks();
    editor.player.playbackSession.refreshWeek();
  }

  function clear() {
    if (!active) return;
    const { readers, week, listeners } = active;
    active = null;
    listeners.abort();
    for (const reader of readers) reader.clear();
    week.focus = week.days = week.timeZone = null;
    week.unavailable = true;
  }

  function startReading(start, owner) {
    const week = { start };
    const listeners = new AbortController();
    const { signal } = listeners;
    const days = Array(7).fill(null);
    const readers = [];
    active = { week, owner, readers, listeners, session: view.meetingSession };
    const current = () => !signal.aborted && owner === scope() && active.session === view.meetingSession;
    const invalidate = () => { clear(); refreshViews(); };
    const visibility = () => {
      if (documentRef.hidden) {
        for (const reader of readers) reader.clear();
        days.fill(null);
        week.focus = week.days = week.timeZone = null;
        refreshViews();
      } else if (current()) {
        readers.forEach((reader, i) => reader.sync(addDaysToDateValue(start, i)));
      } else invalidate();
    };
    documentRef.addEventListener("visibilitychange", visibility, { signal });
    const session = active.session;
    win.addEventListener("platform:user-change", () => {
      // Drop the data immediately. Keep the day slots during a recheck of
      // the same account so a token refresh doesn't reset the click order.
      const rechecking = current();
      clear();
      if (rechecking) week.unavailable = false;
      refreshViews();
      win.queueMicrotask(() => {
        if (!active && scope() === owner && view.meetingSession === session && view.renderedModel) sync(view.renderedModel);
      });
    }, { signal });

    function receive(i, result) {
      if (signal.aborted) return;
      // On an access denial clear the whole window, including cached previews.
      if (!current() || !result || result.enabled === false) return invalidate();
      days[i] = result;
      if (days.some(day => !day)) return;
      week.days = days.slice();
      week.timeZone = days.find(day => day.timeZone)?.timeZone;
      refreshViews();
    }

    // Coalesce simultaneous token lookups, without retaining a credential.
    let pending;
    const getAuthToken = () => pending ??= Promise.resolve().then(() => services.getToken())
      .finally(() => { pending = null; });
    for (let i = 0; i < 7; i++) {
      readers.push(createHomeAgenda({
        win, getAuthToken, getCurrentUser: services.getUser,
        canAccessSchedule: current, onChange: result => receive(i, result),
      }));
    }
    visibility();
    return week;
  }

  function sync(model) {
    const weeks = model.slides.map(slide => linkedWeek(model, slide));
    const start = weeks[model.slideIndex] || weeks[model.slideIndex + 1] || weeks.find(Boolean);
    if (!start) { clear(); return; }
    const owner = scope();
    if (active && (active.session !== view.meetingSession || active.owner !== owner || active.week.start !== start)) clear();
    model.scheduleWeek = active?.week || (owner ? startReading(start, owner) : { start, unavailable: true });
    const focus = model.scheduleWeek.focus;
    if (focus && (!weeks[model.slideIndex] || focus.slideId !== model.slides[model.slideIndex].id ||
      focus.presenting !== model.presenting)) model.scheduleWeek.focus = null;
  }
  return { sync, clear, ...createWeekFocus(editor, () => refreshViews(true)) };
}
