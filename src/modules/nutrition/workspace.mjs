import { addDays, validDate, weekDays } from "./nutrition-dates.mjs";
import { getContext, conversationSubject, record, sections } from "./nutrition-state.mjs";
import { calendarAction, NutritionInputError, prepareChange } from "./nutrition-actions.mjs";
import { workspaceShell } from "./nutrition-renderer.mjs";
import { bindPlannerControls, calendarPage } from "./nutrition-calendar.mjs";
import { openNutritionSettings } from "./nutrition-settings.mjs";
import { bindReplies, inboxAction, inboxPage } from "./nutrition-inbox.mjs";
import { hasInboxDate, inboxPlayers, inInbox, isConversation } from "./nutrition-inbox-model.mjs";
import { bindPlanInteractions, plansPage } from "./nutrition-plans.mjs";
import { bindNutritionUpdates, bindScheduleUpdates, preservePosition } from "./nutrition-updates.mjs";
import { fields, createEditor } from "./nutrition-editor.mjs";

import { bulkAction, renderBulk } from "./nutrition-bulk.mjs";
import { cateringAction, renderCatering } from "./nutrition-catering.mjs";
import { overviewAction } from "./nutrition-overview.mjs";
import { personalAction } from "./nutrition-personal.mjs";
import { reviewPage, weekPage } from "./nutrition-week.mjs";
import { bindWeekControls } from "./nutrition-week-controls.mjs";
import { applyWeek } from "./nutrition-week-model.mjs";

const pages = { calendar: calendarPage, plans: plansPage };

function createPersistence({ props, root, ui, query, render, signal, replies }) {
  let saving = false, conflict = false;
  function problem(message) {
    const area = query(".nflash");
    if (!area) return;
    area.classList.add("problem");
    area.setAttribute("role", "alert");
    area.hidden = false;
    area.textContent = message;
    area.scrollIntoView({ block: "nearest" });
  }

  function showConflict() {
    problem("A newer version was saved. Copy any unsaved edits, then refresh Nutrition before you continue.");
    root.querySelectorAll('button:not([data-act="reload"])').forEach(b => { b.disabled = true; });
  }

  function showError(error) {
    if (error instanceof NutritionInputError) {
      const field = query(".editor .error");
      if (field) {
        field.textContent = error.message;
        field.scrollIntoView({ block: "nearest" });
      } else problem(error.message);
      return;
    }
    if (error?.code === "conflict" || error?.status === 409) conflict = true;
    if (conflict) showConflict();
    else problem(error?.code === "unavailable" ? error.message : "Could not reach Nutrition. Check your connection and try again.");
  }

  async function exchange(change, dialog) {
    if (saving || signal.aborted || (change && conflict)) return;
    saving = true;
    const suite = query("#fs-nutrition-suite");
    suite.setAttribute("aria-busy", "true");
    if (!dialog) {
      suite.inert = true;
      const status = query(".nflash");
      status.classList.remove("problem");
      status.textContent = change ? "Saving…" : "Refreshing…";
      status.hidden = false;
    }
    try {
      const updated = change ? await props.save(change.next, change.op) : await props.reload();
      if (signal.aborted) return;
      if (dialog) {
        ui.data = updated;
        return;
      }
      if (change?.op === "send") replies.sent();
      const next = change?.ui || { view: isConversation(ui) ? ui.view : "", message: "Nutrition refreshed" };
      if (change?.op === "confirmShare" && ui.reviewInbox) {
        Object.assign(next, { view: "chat", date: ui.date, fromInbox: true, reviewInbox: false, replyTarget: null, declining: false });
      }
      const players = props.getRoster?.() || ui.roster;
      const selected = players.find(row => row.id === ui.player?.id);
      conflict = false;
      render({
        ...next, data: updated, roster: players, player: selected || players[0],
        today: props.getToday?.() || ui.today, schedule: props.getSchedule?.() || ui.schedule,
        view: selected || ui.tab !== "plans" ? next.view || "" : inInbox(ui) ? "inbox" : "",
      });
    } catch (error) {
      if (dialog) throw error;
      if (!signal.aborted) showError(error);
    } finally {
      saving = false;
      suite.inert = false;
      suite.removeAttribute("aria-busy");
    }
  }

  return { showError, exchange, blocked: () => saving || conflict };
}

export function mountNutritionWorkspace(root, props) {
  const { data, today, roster, schedule } = props;
  const controller = new AbortController();
  const { signal } = controller;
  const query = selector => root.querySelector(selector);
  const on = (event, handler) => root.addEventListener(event, handler, { signal });
  let feedbackTimer, afterRender;
  signal.addEventListener("abort", () => clearTimeout(feedbackTimer), { once: true });
  const player = roster.find(p => record(data, p.id, today)?.live) || roster[0];
  const ui = {
    data, today, roster, schedule, date: today, player, tab: "calendar",
    format: "month",
    view: "", temp: {}, message: "", wide: false,
  };
  const replies = bindReplies({ on, ui, query, signal });
  const io = createPersistence({ props, root, ui, query, render, signal, replies });
  const editor = createEditor({ query, on, ui, render, blocked: io.blocked });
  const updates = bindScheduleUpdates({ props, root, ui, query, render, signal, io, editor });
  bindPlanInteractions({ on, query, ui });
  bindPlannerControls({ on, ui, query });

  function render(state = {}) {
    if (signal.aborted) return;
    const scroll = query(".squadlist")?.scrollTop || 0;
    if (!ui.inboxReturn && !inInbox(ui) && (state.view === "inbox" || (state.view === "chat" && state.fromInbox))) {
      ui.inboxReturn = { id: ui.player?.id, date: ui.date };
    }
    Object.assign(ui, { undo: null, view: "", temp: {}, message: "", wide: false }, state);
    updates.beforeRender();
    if (ui.view !== "reviewShare") ui.reviewInbox = false;
    const editingFromInbox = ui.reviewInbox || (ui.planFromInbox && ["meal", "removeMeal"].includes(ui.view));
    if (ui.view === "chat" && ui.fromInbox && !hasInboxDate(record(ui.data, ui.player?.id, ui.date), ui.date, ui.outstandingOnly)) {
      ui.view = "inbox";
      ui.replyTarget = null;
      ui.declining = false;
    }
    if (!isConversation(ui)) {
      ui.fromInbox = false;
      if (!ui.reviewInbox && !["meal", "removeMeal"].includes(ui.view)) {
        ui.replyTarget = null;
        ui.declining = false;
      }
    }
    if (!inInbox(ui) && !editingFromInbox) {
      ui.inboxReturn = null;
      ui.outstandingOnly = false;
    }
    if (!editingFromInbox && !(ui.view === "chat" && ui.fromInbox)) ui.inboxOrder = null;
    const ctx = getContext(ui);
    if (inInbox(ui)) ctx.inboxRows = inboxPlayers(ctx);
    const body = isConversation(ctx) ? inboxPage(ctx) : ctx.view === "checks" ? "" :
      ctx.view === "planWeek" ? weekPage(ctx) : ctx.view === "weekCheck" ? reviewPage(ctx) :
      ctx.view === "catering" ? renderCatering(ctx) : renderBulk(ctx) || pages[ctx.tab](ctx);
    root.innerHTML = workspaceShell(ctx, body);
    const list = query(".squadlist");
    if (list) {
      list.scrollTop = scroll;
      const active = list.querySelector('[aria-pressed="true"]');
      if (active && active.offsetTop - list.offsetTop > scroll + list.clientHeight) {
        list.scrollTop = active.offsetTop - list.offsetTop;
      }
    }
    editor.reset();
    bindWeekControls(ctx, query);
    replies.restore();
    afterRender?.();
    clearTimeout(feedbackTimer);
    const feedback = query(".nflash");
    if (ui.message) {
      if (ui.undo) {
        const undo = document.createElement("button");
        undo.type = "button";
        undo.dataset.act = "undoOrder";
        undo.textContent = "Undo";
        feedback.append(" ", undo);
      }
      feedbackTimer = setTimeout(() => {
        if (feedback.isConnected && !io.blocked()) feedback.hidden = true;
      }, ui.undo ? 9000 : 3000);
    }
  }

  // The bell and the all-weeks inbox both resolve an explicit thread click
  // to a player and date. Only the existing chat action can clear pending.
  async function openThread(next) {
    const expanding = ui.view !== "chat" || !ui.fromInbox || ui.player?.id !== next.player.id;
    render({ replyTarget: null, declining: false, ...next, fromInbox: true, view: "chat" });
    const row = query(".ni-open");
    if (!row) return;
    if (expanding) {
      row.scrollIntoView({ block: row.offsetHeight > window.innerHeight * .8 ? "start" : "nearest" });
      row.querySelector(".ni-detail")?.classList.add("ni-enter");
    }
    const plan = record(ui.data, ui.player.id, ui.date);
    if (plan?.pending && plan.chat?.at(-1)?.n === ui.date) await dispatch("chat");
    if (signal.aborted || io.blocked()) return;
    const focus = expanding ? ".ni-open .n-thread" : ".ni-open .ni-topics [aria-pressed=true]";
    query(focus)?.focus({ preventScroll: true });
  }

  function settingsClosed({ next, saved, conflict }) {
    if (conflict) return io.showError({ code: "conflict" });
    if (next) return render(next);
    if (saved && !editor.hasEdits() && !isConversation(ui)) {
      const trigger = document.activeElement?.dataset.act;
      preservePosition(root, query, () => render({ ...ui, message: "Settings saved" }));
      if (["settings", "defaults", "mealTemplates"].includes(trigger)) {
        query('[data-act="' + trigger + '"]')?.focus({ preventScroll: true });
      }
    } else afterRender?.();
  }

  function dispatch(action, key = "", submit = false) {
    if (signal.aborted || (io.blocked() && action !== "reload")) return;
    if (["settings", "defaults", "mealTemplates"].includes(action)) {
      return openNutritionSettings({
        suite: query("#fs-nutrition-suite"), ui, action, save: io.exchange, navigate: navigation,
        canLeave: editor.confirmLeave, onClose: settingsClosed,
      });
    }
    if (["toggleRoster", "planMeals", "mealPreview"].includes(action)) return;
    const values = fields(query("form"));
    if (editor.localControl(action, key, values)) return;
    if (!submit && !isConversation(ui) && !["close", "removeMeal", "remove", "weekBack"].includes(action) && !editor.confirmLeave()) return;
    if (action === "reload") return io.exchange();
    const ctx = getContext(ui);
    try {
      if ((action === "checkWeek" || action === "publishWeek") && updates.changedWhileEditing()) {
        throw new NutritionInputError(action === "publishWeek"
          ? "The team schedule changed. Return to Edit week to check it before sharing."
          : "The team schedule changed. Save your draft and check the new schedule before sharing.");
      }
      if (action === "checkWeek" && ctx.view === "planWeek") {
        const { edits } = applyWeek(ctx, values, structuredClone(ctx.data));
        render({ view: "weekCheck", temp: { weekFields: values, weekDirty: !!edits, selection: ctx.temp.selection } });
        query(".nbar")?.scrollIntoView({ block: "nearest" });
        return;
      }
      const result = navigation(ctx, action, key, values);
      if (result?.write || (submit && !result)) {
        const change = prepareChange({ ...ctx, temp: result?.temp || ctx.temp }, result?.write || action, values);
        return io.exchange(change);
      }
      if (!result) return;
      if (["thread", "threadDate"].includes(action) && result.view === "chat") return openThread(result);
      render(result);
      if (action === "toggleOutstanding") {
        (query('[data-act="toggleOutstanding"]') || query('[data-act="inbox"]'))?.focus({ preventScroll: true });
      }
      if (action === "thread") {
        const row = Array.from(root.querySelectorAll(".n-thread")).find(b => b.dataset.key === key);
        row?.focus({ preventScroll: true });
        row?.scrollIntoView({ block: "nearest" });
      }
      if (action === "answer" || action === "decline") query(".ni-compose textarea")?.focus();
      if (action === "openPersonal") query('[name="ptitle"]')?.focus({ preventScroll: true });
      if (action === "openSlot" || action === "edit" || action === "add") {
        query('[name="title"]')?.focus({ preventScroll: true });
      }
      if (action === "editDay") query('.day-entry input[type=text]')?.focus({ preventScroll: true });
      if (["checks", "inbox", "catering", "importMenu", "copyMenu", "focus", "clubTemplates", "tab", "planWeek", "weekStep", "weekBack", "weekExit"].includes(action)) {
        query(".nbar")?.scrollIntoView({ block: "nearest" });
      }
      const width = root.clientWidth;
      const stacked = width <= 930 && (width > 620 || ui.format === "month");
      if (query(".plan") && width <= 930 && (result.view || (stacked && action === "date") || action === "orderDay")) {
        query("aside")?.scrollIntoView({ block: "start" });
      }
    } catch (error) { io.showError(error); }
  }

  on("click", event => {
    const b = event.target.closest("button[data-act]");
    if (!b) return;
    if (!b.disabled) dispatch(b.dataset.act, b.dataset.key);
  });
  on("keydown", event => {
    if (event.key !== "Escape" || !inInbox(ui) || ui.view !== "chat" || event.defaultPrevented) return;
    event.preventDefault();
    if (ui.declining) dispatch("cancelDecline");
    else dispatch("thread", ui.player.id);
  });
  on("submit", event => {
    event.preventDefault();
    if (event.target.dataset.submit) dispatch(event.submitter?.dataset.submit || event.target.dataset.submit, "", true);
  });
  render();
  afterRender = bindNutritionUpdates({ props, root, ui, query, render, signal, io, openThread });
  return () => { controller.abort(); root.replaceChildren(); };
}

function plansAction(ctx, action, key) {
  if (action === "resolveRequest" || action === "reopenRequest") {
    return { write: action, temp: { index: +key } };
  }
  if (action === "pick") return { player: ctx.roster.find(row => row.id === key) };
  if (action === "pickDay" && validDate(key)) {
    return { view: ["livePreview", "previewPlan"].includes(ctx.view) ? ctx.view : "day", date: key, wide: false };
  }
  if (action === "move") return { date: Number(key) ? addDays(ctx.date, Number(key)) : ctx.today };
  if (action === "phoneMode") return { view: ctx.view, wide: key === "week" };
  if (["previewPlan", "livePreview"].includes(action)) return { view: action, wide: action === "previewPlan" };
  if (action === "create") return { view: action, temp: { k: ctx.week ? 0 : -1 } };
  if (action === "review") return { view: action, date: ctx.plan.alerts[0] };
  if (action === "chat") {
    const subject = conversationSubject(ctx.plan);
    const date = isConversation(ctx) || subject?.type === "Reply" || !weekDays(ctx.date).includes(subject?.n) ? ctx.date : subject.n;
    return ctx.plan?.pending ? { write: "readChat", temp: { replyDate: date } } : { view: "chat", date, fromInbox: false };
  }
  if (["day", "saveWeek", "reviewShare", "discard", "end"].includes(action)) return { view: action };
}

function navigation(ctx, action, key, values) {
  if (ctx.tab === "calendar") {
    if (action === "planWeek") return { view: "planWeek" };
    if (action === "weekStep") return { view: "planWeek", date: addDays(ctx.date, Number(key) * 7) };
    if (action === "weekExit") return {};
    if (action === "weekBack") return { view: "planWeek", temp: ctx.temp };
  }
  const result = inboxAction(ctx, action, key) || overviewAction(ctx, action, key) || bulkAction(ctx, action, key, values) || cateringAction(ctx, action, key, values)
    || (ctx.tab === "plans" && personalAction(ctx, action, key, values));
  if (result) return result;
  if (action === "tab" && Object.hasOwn(sections, key)) {
    const ui = { tab: key };
    if (key === "plans" && !record(ctx.data, ctx.player?.id, ctx.date)) {
      ui.player = ctx.alerts[0] || ctx.roster.find(p => record(ctx.data, p.id, ctx.date)?.live) || ctx.player;
    }
    return ui;
  }
  if (action === "close") return {};
  if (action === "reviewRoster") {
    const player = ctx.alerts.find(p => record(ctx.data, p.id, ctx.date)?.alerts?.includes(ctx.date)) || ctx.alerts[0];
    return { tab: "plans", player };
  }
  if (action === "edu") return { edu: Number(key) };
  if (action === "openDay") return { tab: "calendar", ...calendarAction(ctx, "daynote") };
  if (action === "lib") return { library: key };
  if (["useKit", "useFood", "addFood"].includes(action)) return { view: action, temp: { k: Number(key) } };
  if (action === "targetPlan") {
    const player = ctx.roster.find(row => row.id === values.recipient);
    if (!player || !validDate(values.target)) throw new NutritionInputError("Choose a player and date.");
    return { tab: "plans", view: "create", temp: ctx.temp, player, date: values.target };
  }
  if (ctx.tab === "plans") return plansAction(ctx, action, key);
  if (ctx.tab === "calendar" && action === "openSlot") {
    const [date, slot] = key.split("/");
    if (validDate(date) && /^[0-7]$/.test(slot)) return { date, view: "meal", temp: { slot: Number(slot) } };
    return;
  }
  if (ctx.tab === "calendar") return calendarAction(ctx, action, key);
}
