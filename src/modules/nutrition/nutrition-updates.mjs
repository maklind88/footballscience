import { monthDays, validDate, weekDays, weekStart } from "./nutrition-dates.mjs";
import { equal, record } from "./nutrition-state.mjs";

// The bell identifies a thread, never supplies its contents. A stale click
// cannot acknowledge another message, another week or an archived player.
function findThread(ui, { id, playerId, date, week }) {
  if (!validDate(date) || week !== weekStart(date)) return;
  const player = ui.roster.find(row => row.id === playerId);
  const plan = player && record(ui.data, playerId, date);
  const latest = plan?.chat?.at(-1);
  if (!plan?.live || !plan.pending || latest?.type !== "Adjustment" || latest.n !== date ||
      id !== week + "/" + playerId + "/" + plan.chat.length) return;
  return { tab: "plans", player, date, replyTarget: plan.chat.length - 1 };
}

export function preservePosition(root, query, redraw) {
  const focus = root.ownerDocument.activeElement;
  const searching = focus === query(".player-search");
  const selection = searching && [focus.selectionStart, focus.selectionEnd];
  const list = query(".squadlist")?.scrollTop;
  const tabs = query(".ntabs")?.scrollLeft;
  const positions = [];
  for (let node = root; node; node = node.parentElement) {
    if (node.scrollTop || node.scrollLeft) positions.push([node, node.scrollTop, node.scrollLeft]);
  }
  redraw();
  if (list != null && query(".squadlist")) query(".squadlist").scrollTop = list;
  if (tabs) query(".ntabs").scrollLeft = tabs;
  if (searching) {
    const input = query(".player-search");
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(...selection);
  }
  for (const [node, top, left] of positions) {
    node.scrollTop = top;
    node.scrollLeft = left;
  }
}

// A direct link can mount Nutrition before the authorized team schedule arrives.
// Notifications only trigger a read through the existing scoped source adapter.
export function bindScheduleUpdates({ props, root, ui, query, render, signal, io, editor }) {
  const win = root.ownerDocument.defaultView;
  let pending = false;
  const changed = (fresh, days) => days.some(iso => !equal(ui.schedule(iso), fresh(iso)));
  const open = () => ui.tab === "calendar" && (!ui.view || ui.view === "planWeek");
  function refresh() {
    if (signal.aborted || !props.isCurrent?.() || !props.getSchedule) return;
    pending = true;
    if (io.blocked() || !open() || editor.hasEdits() || query(".n-settings-dialog[open]")) return;
    const fresh = props.getSchedule();
    const week = weekDays(ui.date);
    const dates = !ui.view && ui.format === "month" ? [...monthDays(ui.date), ...week] : week;
    const redraw = changed(fresh, dates);
    ui.schedule = fresh;
    pending = false;
    if (redraw) preservePosition(root, query, () => render({ ...ui }));
  }
  win.addEventListener("footballscience:central-state-ready", refresh, { signal });
  win.addEventListener("footballscience:central-state-partial", event => {
    if (event.detail?.readKeys?.some(key => ["football-schedule-v1", "football-periodization-v2"].includes(key))) refresh();
  }, { signal });
  return {
    beforeRender() {
      if (!pending || !open() || ui.temp?.weekDirty || !props.isCurrent()) return;
      ui.schedule = props.getSchedule();
      pending = false;
      if (ui.view === "planWeek" && ui.temp.weekFields) delete ui.temp.weekFields;
    },
    changedWhileEditing: () => pending && changed(props.getSchedule(), weekDays(ui.date)),
  };
}

export function bindNutritionUpdates({ props, root, ui, query, render, signal, io, openThread }) {
  if (!props.subscribeUpdates) return;
  let running = false, latestVersion = 0, target;
  const active = () => !signal.aborted && props.isCurrent();
  function canApply() {
    if (!active() || io.blocked()) return false;
    if (query(".n-settings-dialog[open]")) {
      target = null;
      return false;
    }
    // Never replace an editor or a confirmation, including one opened while
    // the GET was in flight. Filters are outside forms and restored by render.
    const form = query("form");
    const confirming = ui.view === "catering" && ui.temp.mode === "confirm";
    if (!form && !confirming) return true;
    if (form && ["chat", "inbox"].includes(ui.view) && !form.contains(root.ownerDocument.activeElement) &&
        !form.elements.namedItem("msg")?.value) return true;
    const banner = query(".nflash");
    if (banner && !banner.classList.contains("problem") && (target || banner.hidden)) {
      banner.textContent = target ? "Finish editing, then open the notification again."
        : "Nutrition has changed. Finish your draft here. We’ll check for conflicts when you save.";
      banner.hidden = false;
    }
    target = null;
    return false;
  }

  function apply(data) {
    const roster = props.getRoster();
    const player = roster.find(row => row.id === ui.player?.id);
    const keep = player && (ui.view !== "chat" || record(data, player.id, ui.date));
    const view = keep || ui.tab !== "plans" ? ui.view : ui.fromInbox ? "inbox" : "";
    preservePosition(root, query, () => render({
      data, roster, player: player || roster[0], view,
      today: props.getToday(), schedule: props.getSchedule(), temp: ui.temp, wide: ui.wide,
    }));
  }

  async function sync() {
    if (running || !active() || (!target && latestVersion <= props.getVersion()) || !canApply()) return;
    running = true;
    const expected = latestVersion;
    try {
      if (expected > props.getVersion()) await props.refresh(expected, canApply, apply);
      if (!active() || !target || props.getVersion() < latestVersion || !canApply()) return;
      const next = findThread(ui, target);
      target = null;
      if (next) await openThread(next);
    } catch (error) {
      // Network failures during passive refresh should not interrupt editing.
      // The next revision check retries against the last applied snapshot.
      if (active() && target) {
        target = null;
        io.showError(error);
      }
    } finally {
      running = false;
      if (latestVersion > expected) void sync();
    }
  }

  const unsubscribe = props.subscribeUpdates(update => {
    if (!active() || !Number.isSafeInteger(update?.version) || update.version < 0) return;
    latestVersion = Math.max(latestVersion, update.version);
    if (update.target) target = update.target;
    return sync();
  });
  signal.addEventListener("abort", () => unsubscribe?.(), { once: true });
  // A deferred revision may have been the only update broadcast. Retry after
  // cancel, navigation or a successful save, once synchronous rendering ends.
  return () => {
    if (!running && (target || latestVersion > props.getVersion())) queueMicrotask(sync);
  };
}
