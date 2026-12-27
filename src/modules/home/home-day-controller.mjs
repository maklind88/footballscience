import { homeClock, selectHomeDay } from "./home-day.mjs";
import { renderActivity, renderHomeFeature, renderHomeTimeline } from "./home-day-renderer.mjs";
import { createHomeAgenda } from "./home-agenda.mjs";
import { birthdaysOn } from "./home-birthdays.mjs";
import { renderHomeUpcomingLineupCard } from "./upcoming-lineup-card.mjs";
import { isDateInHomeSeason } from "./home-season-dates.mjs";

function stepDate(date, step) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + step);
  return value.toISOString().slice(0, 10);
}

const lastMarkup = new WeakMap();

// Replace only the changing region. Preserve keyboard focus across a minute boundary.
function update(root, html, doc) {
  if (lastMarkup.get(root) === html) return;
  lastMarkup.set(root, html);
  const buttons = [...root.querySelectorAll("button")];
  const focused = buttons.indexOf(doc.activeElement);
  root.innerHTML = html;
  if (focused >= 0) root.querySelectorAll("button")[focused]?.focus({ preventScroll: true });
}

export function createHomeDayController({
  win, doc, getGrid, selectors, getCurrentUser, getAuthToken, canAccessSchedule, canAccessWorkspace,
  isHome, selectDate, onNewDay, onRefreshSeason,
}) {
  let day, agenda, context, access, timer, scope, date, today, season;
  let teamZone = "";
  let birthdays = [];
  let remaining = false;
  let detail = null;
  let returnFocus;
  const grid = () => getGrid()?.querySelector?.(".home-coach-day");
  const dialog = () => grid()?.querySelector(".home-activity");
  const visible = () => !doc.hidden && isHome() && Boolean(getCurrentUser()?.id);
  const feed = createHomeAgenda({
    win, getAuthToken, getCurrentUser, canAccessSchedule,
    onChange(value) {
      if (!visible() || (value && value.date !== date)) return;
      if (currentScope() !== scope) return refreshScope();
      if (agenda === null && value === null) return;
      agenda = value;
      if (value?.timeZone) teamZone = value.timeZone;
      if (today !== todayValue()) return onNewDay();
      if (detail !== null) closeActivity();
      draw();
    },
  });

  // A clock refresh can replace the opener before Escape, or the entire
  // dashboard just after it. Only reuse an index in the same published agenda.
  function captureActivityFocus() {
    const button = doc.activeElement;
    if (!agenda?.timeZone || !button?.matches?.(".home-row[data-home-activity], .home-feature [data-home-activity]")) return;
    const source = agenda;
    const index = Number(button.dataset.homeActivity);
    const region = button.matches(".home-row") ? ".home-timeline" : ".home-feature";
    return () => {
      if (agenda !== source || !visible() || currentScope() !== scope) return;
      grid()?.querySelector(`${region} [data-home-activity="${index}"]`)?.focus({ preventScroll: true });
    };
  }

  function openActivity(index) {
    detail = index;
    const node = dialog();
    update(node, renderActivity(day, day.rows[index], access), doc);
    node.oncancel = event => {
      event.preventDefault();
      closeActivity(true);
    };
    if (!node.open) {
      returnFocus = captureActivityFocus();
      node.showModal();
    } else node.querySelector("[data-home-close]").focus();
  }

  function closeActivity(restoreFocus = false) {
    const node = dialog();
    if (node?.open) node.close();
    if (node) lastMarkup.delete(node);
    node?.replaceChildren();
    detail = null;
    if (restoreFocus) returnFocus?.();
    returnFocus = undefined;
  }

  function reset() {
    win?.clearTimeout?.(timer);
    feed.clear();
    closeActivity();
    context = day = scope = null;
    agenda = undefined;
    teamZone = "";
    birthdays = [];
    remaining = false;
  }

  function todayValue() {
    if (teamZone && scope === currentScope()) return homeClock(new Date(), teamZone).date;
    return selectors.getTodayValue?.();
  }

  function refreshScope() {
    suspend();
    reset();
    if (visible()) onNewDay();
  }

  function renderRows() {
    const root = grid();
    if (!day || !root) return;
    const feature = root.querySelector(".home-feature");
    const timeline = root.querySelector(".home-timeline");
    update(feature, renderHomeFeature(day.overview, access), doc);
    timeline.hidden = !access.schedule;
    if (access.schedule) update(timeline, renderHomeTimeline(day, remaining, season, today, birthdays), doc);
    else update(timeline, "", doc);
    if (dialog()?.open && day.rows[detail]) update(dialog(), renderActivity(day, day.rows[detail], access), doc);
  }

  function draw() {
    if (!grid() || !context) return;
    win.clearTimeout(timer);
    const now = new Date();
    const session = access.session && access.schedule ? selectors.getSessionForDate?.(date) : null;
    day = selectHomeDay({
      state: access.schedule ? selectors.getScheduleState?.() : null, date,
      clubInitials: context.homeClub?.initials,
      sessionMinutes: session && selectors.getSessionTotalMinutes?.(session),
      agenda, clock: homeClock(now, teamZone), now,
      deviceZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    renderRows();
    if (visible()) timer = win.setTimeout(tick, 60000 - (now.valueOf() % 60000));
  }

  function tick() {
    if (!visible()) return suspend();
    if (scope !== currentScope()) return refreshScope();
    onRefreshSeason?.();
    if (today !== todayValue()) return onNewDay();
    draw();
  }

  function currentScope() {
    const user = getCurrentUser();
    return JSON.stringify([user?.id, user?.teamId, user?.organizationId, user?.role, canAccessSchedule()]);
  }

  function sync(options) {
    const root = grid();
    if (!root) return;
    const key = currentScope();
    if (scope !== key) reset();
    // A focus refresh can replace the entire grid. Only a still-current
    // published agenda keeps its indices across that redraw.
    const restore = options.context && agenda?.timeZone && date === options.date && visible() ? detail : null;
    const restoreOpener = returnFocus;
    if (date !== options.date || options.context) {
      closeActivity();
      if (date !== options.date) {
        remaining = false;
        agenda = undefined;
      }
    }
    scope = key;
    date = options.date;
    today = options.today;
    season = options.season;
    if (options.context) {
      const { homeClub, upcomingLineup, todayValue, season } = options.context;
      context = { homeClub, upcomingLineup, todayValue, season };
    }
    if (!context) return;
    const upcomingLineup = canAccessSchedule() && selectors.getLineupForDate
      ? selectors.getLineupForDate(context.upcomingLineup, date) : context.upcomingLineup;
    access = {
      schedule: canAccessSchedule(), matchDate: upcomingLineup?.dateValue,
      session: canAccessWorkspace("session-planner"), period: canAccessWorkspace("periodization"),
    };
    // Resolve against the selected day, even outside today's upcoming birthday window.
    // Keep profile events out of the agenda indices used by activity navigation.
    const calendar = date === today ? options.context?.birthdayCalendar : null;
    birthdays = access.schedule ? birthdaysOn(calendar ?? selectors.getBirthdayCalendar?.(date), date) : [];
    if (!options.context || upcomingLineup !== context.upcomingLineup) {
      root.querySelector(".dashboard-upcoming-lineup-card").outerHTML = renderHomeUpcomingLineupCard({
        ...context, homeDate: date, upcomingLineup, canAccessSchedule: access.schedule,
      });
    }
    draw();
    if (restore !== null && access.schedule && day.rows[restore]) {
      if (restoreOpener) restoreOpener();
      else root.querySelector(`.home-row[data-home-activity="${restore}"]`)?.focus({ preventScroll: true });
      openActivity(restore);
    }
    if (access.schedule && visible()) feed.sync(date);
  }

  function suspend() {
    win.clearTimeout(timer);
    feed.clear();
    closeActivity();
    if (day || agenda) {
      agenda = undefined;
      day = null;
      const root = grid();
      if (root) {
        update(root.querySelector(".home-timeline"), "", doc);
        update(root.querySelector(".home-feature"), "", doc);
      }
    }
  }

  function bind() {
    const root = getGrid()?.closest?.("[data-workspace-view]");
    const refresh = () => {
      if (!grid()) return;
      if (!visible()) return suspend();
      if (currentScope() !== scope) return refreshScope();
      onRefreshSeason?.();
      if (today !== todayValue()) return onNewDay();
      draw();
      if (access?.schedule) feed.sync(date);
    };
    if (root && win.MutationObserver) {
      new win.MutationObserver(refresh).observe(root, { attributeFilter: ["class", "hidden"] });
    }
    doc.addEventListener("visibilitychange", refresh);
    win?.addEventListener?.("pagehide", suspend);
    win?.addEventListener?.("pageshow", refresh);
    win?.addEventListener?.("focus", refresh);
    win?.addEventListener?.("online", refresh);
    win?.addEventListener?.("platform:user-change", () => {
      suspend();
      reset();
      if (grid()) win.queueMicrotask(() => { if (visible()) onNewDay(); });
    });
  }

  function handleClick(target) {
    const button = target.closest?.("button");
    if (!day || !button || !grid()?.contains(button)) return false;
    if (currentScope() !== scope) {
      refreshScope();
      return true;
    }
    const data = button.dataset;
    if (data.homeActivity !== undefined) {
      const index = Number(data.homeActivity);
      if (!canAccessSchedule() || !day.rows[index]) return true;
      openActivity(index);
      return true;
    }
    if (dialog()?.open) closeActivity(data.homeClose !== undefined);
    if (data.homeClose !== undefined) return true;
    if (data.homeRemaining !== undefined) {
      remaining = !remaining;
      renderRows();
      return true;
    }
    if (data.homePick) {
      const choices = grid().querySelectorAll(".dashboard-match-selection-actions [data-match-selection-target]");
      [...choices].find((choice) => choice.dataset.matchSelectionTarget === data.homePick)?.click();
      return true;
    }
    if (data.homeStep || data.homeMatchDay) {
      const next = data.homeMatchDay || stepDate(date, Number(data.homeStep));
      if (/^\d{4}-\d\d-\d\d$/.test(next) && isDateInHomeSeason(next, season)) {
        selectDate(next, data.homeStep);
      }
      return true;
    }
    return false;
  }

  return { sync, bind, handleClick, reset, todayValue, captureActivityFocus };
}
