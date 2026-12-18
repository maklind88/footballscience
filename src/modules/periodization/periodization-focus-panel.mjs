import { coverageMatrix, priorTrainingWeeks } from "./periodization-coverage.mjs";
import { focusAddition, focusOptions, focusWeek } from "./periodization-focus.mjs";
import { renderFocusPlanner } from "./periodization-focus-view.mjs";
import { requestWeek } from "./periodization-week-request.mjs";

const key = "football-periodization-v2";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const samePatch = (patch, expected) => patch && Object.keys(patch).length === Object.keys(expected).length &&
  Object.entries(expected).every(([field, value]) => same(patch[field], value));
const stale = "The plan or Schedule changed. Refresh and review the week.";
const unconfirmed = "Save not confirmed. Refresh and check Change History before trying again.";
const refresh = "Saved centrally. Refresh to check the latest plan.";

function visible(panel, selector) {
  return [...panel.querySelectorAll(selector)].find(item => item.getClientRects().length);
}

export function bindFocusPlanner(board, options) {
  const { win, getScope, canEdit, getToken, getDay, getEvents, escape } = options;
  const bridge = () => win?.footballScienceCentralState;
  const revision = () => bridge()?.getStatus?.()?.metadata?.[key]?.revision;
  const localDays = start => focusWeek(start, getDay, getEvents);
  let active, busy = false;
  const current = view => view && view === active && view.scope === getScope() && canEdit();
  function pending() {
    const state = options.getSaveState?.();
    return state?.localWritePrepared || state?.pendingCentralSync || !bridge()?.isHydrated?.();
  }
  function close(section, focus = false) {
    if (!active || (section && !section.contains(active.trigger))) return;
    const { panel, trigger } = active;
    active = null;
    panel.replaceChildren();
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (focus) trigger.focus({ preventScroll: true });
  }
  function notice(view, message) {
    view.panel.innerHTML = '<p class="pwr-status" role="status"></p>';
    view.panel.firstElementChild.textContent = message;
  }
  function draw(view, selector) {
    view.panel.innerHTML = renderFocusPlanner(view, escape);
    if (!selector) return;
    const focus = visible(view.panel, selector);
    focus?.focus({ preventScroll: true });
    if (focus) (focus.closest(".pf-confirm") || focus).scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function attach(view, trigger) {
    view.trigger = trigger;
    view.panel = trigger.nextElementSibling;
    view.panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
  }
  async function open(trigger) {
    const section = trigger.closest("[data-week-focus]");
    const start = section.dataset.weekFocus;
    const view = active = { start, scope: getScope(), index: -1 };
    attach(view, trigger);
    notice(view, "Loading tactical focus...");
    try {
      const token = await getToken();
      if (!current(view) || !view.panel.isConnected) return;
      if (!token || !view.scope || pending()) return notice(view, "Finish syncing before planning tactical focus.");
      const data = await requestWeek("periodizationFocus", start, token);
      if (!current(view) || !view.panel.isConnected) return;
      const days = localDays(start);
      if (pending() || data.revision !== revision() || !same(days, data.days)) return notice(view, stale);
      if (!days.length) return notice(view, "No team training planned this week.");
      const { rows } = coverageMatrix(priorTrainingWeeks(start, options));
      const selected = days.find(day => !day.subPhases.length) || days[0];
      Object.assign(view, { days, date: selected.date, revision: data.revision, scheduleRevision: data.scheduleRevision,
        canUndo: data.canUndo, counts: new Map(rows.map(row => [row.label, row.days.length])) });
      draw(view);
    } catch (err) {
      if (current(view)) notice(view, err.status === 403 ? "Planner access denied." : "Planner unavailable. Refresh and try again.");
    }
  }
  function select(view, date, index = -1) {
    const day = view.days.find(item => item.date === date);
    if (!day) return;
    const preview = focusAddition(day, focusOptions[index]?.label);
    if (index !== -1 && !preview) return;
    Object.assign(view, { date, index, preview, receipt: null });
    draw(view, preview ? '[data-pf-action="add"]' : '[data-pf-day="' + date + '"]');
  }
  function clearSelection(view) {
    const { index, date } = view;
    Object.assign(view, { index: -1, preview: null, receipt: null });
    draw(view, '[data-pf-choice="' + index + '"][data-pf-date="' + date + '"]:enabled');
    if (!view.panel.contains(win.document.activeElement)) {
      const row = visible(view.panel, '[data-pf-day="' + date + '"]') ||
        visible(view.panel, '[data-pf-choice="' + index + '"]:enabled');
      (row || view.trigger).focus({ preventScroll: true });
    }
  }

  async function save(view, undo) {
    if (undo ? !view.canUndo || !view.receipt || view.receipt.undone : !view.preview) return;
    const { start, date, index, scheduleRevision } = view;
    const day = view.days.find(item => item.date === date);
    const expected = undo ? view.receipt.before : view.preview;
    const before = Object.fromEntries(Object.keys(expected).map(field => [field, day[field]]));
    const command = { date, revision: view.revision, scheduleRevision, action: undo ? "undo" : "add" };
    if (!undo) command.label = focusOptions[index].label;
    let saved = false;
    busy = true;
    const original = view.panel;
    original.inert = true;
    original.setAttribute("aria-busy", "true");
    try {
      const token = await getToken();
      if (!current(view) || !original.isConnected) return;
      if (!token || !view.scope || pending() || revision() !== view.revision || !same(localDays(start), view.days)) {
        return notice(view, stale);
      }
      const receipt = await requestWeek("periodizationFocus", start, token, command);
      saved = true;
      if (!current(view)) return;
      options.onSaved();
      const { selectedDate, selectedYear, selectedMonthIndex } = options.getState();
      const hydrated = await bridge().hydrate({ fresh: true, keys: [key] });
      if (!current(view)) return;
      const state = options.readState();
      if (!hydrated || pending() || revision() !== receipt.savedRevision || !samePatch(receipt.patches?.[date], expected) ||
          !Object.entries(expected).every(([field, value]) => same(state?.days?.[date]?.[field], value))) {
        return notice(view, refresh);
      }
      // A shared plan's selection can belong to the last editor on another device.
      const selection = original.isConnected ? { selectedDate, selectedYear, selectedMonthIndex } : options.getState();
      options.setState({ ...state, selectedDate: selection.selectedDate, selectedYear: selection.selectedYear,
        selectedMonthIndex: selection.selectedMonthIndex });
      options.render();
      const trigger = board.querySelector('[data-week-focus="' + start + '"]:not([hidden]) [data-focus-toggle]');
      if (!trigger || !current(view)) return;
      attach(view, trigger);
      Object.assign(day, expected);
      if (!same(localDays(start), view.days)) return notice(view, refresh);
      view.revision = receipt.savedRevision;
      view.receipt = { before, undone: undo };
      view.preview = null;
      draw(view, '[data-pf-action="done"]');
    } catch (err) {
      if (current(view)) notice(view, saved ? refresh : err.status === 409 ? stale :
        err.status === 403 ? "Planner access denied." : unconfirmed);
    } finally {
      original.inert = false;
      original.removeAttribute("aria-busy");
      busy = false;
    }
  }

  // A container breakpoint can hide the focused confirmation during rotation.
  function focusout(event) {
    const button = event.target;
    const action = button.dataset?.pfAction;
    if (!action || event.relatedTarget || busy || !current(active) || !active.panel.contains(button) ||
        button.getClientRects().length) return;
    const replacement = visible(active.panel, '[data-pf-action="' + action + '"]');
    replacement?.focus({ preventScroll: true });
    replacement?.closest(".pf-confirm")?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  win?.addEventListener?.("platform:user-change", () => close());
  return {
    close, focusout, isBusy: () => busy,
    cancel() {
      if (busy) return;
      if (current(active) && active.preview) return clearSelection(active);
      close(null, true);
    },
    click(target) {
      const button = target.closest("button");
      if (!button || busy || button.disabled) return;
      if (button.hasAttribute("data-focus-toggle")) {
        const closing = button === active?.trigger;
        close();
        if (!closing && canEdit()) return open(button);
        return;
      }
      const view = active;
      if (!current(view) || !view.panel.contains(button)) return;
      const { pfAction, pfDay, pfChoice, pfDate } = button.dataset;
      if (pfAction === "cancel" || pfAction === "done") return clearSelection(view);
      if (pfAction === "add" || pfAction === "undo") return save(view, pfAction === "undo");
      if (pfDay) return select(view, pfDay);
      if (pfChoice !== undefined) {
        if (view.index === Number(pfChoice) && view.date === pfDate) return clearSelection(view);
        return select(view, pfDate, Number(pfChoice));
      }
    },
  };
}
