import { bindBookingDay } from "./booking-schedule.mjs";
import { bindProfileOptions } from "./profile.mjs";
import { formatScheduleDateValue } from "../schedule/events.mjs";
import { matchingGuide } from "./priorities.mjs";
import { preparationAction } from "./preparation-actions.mjs";
import { activitiesForDay } from "./observation-plan.mjs";
import { selectStaff } from "./selectors.mjs";
import { selectedDayPerson } from "./overview.mjs";
import { renderHeader, renderPage } from "./pages.mjs";
import { createClient } from "./client.mjs";
import { checkSlot } from "./conversation-mode.mjs";
import { buildCommand } from "./commands.mjs";
import { addCommitment, discard, showEditor } from "./editor.mjs";
import { confirmDeletion, download, exportBooking, home, pause, resume, selectDay, showCompletion } from "./day-actions.mjs";
import { button, e } from "./ui.mjs";

export function mount(host, context) {
  // Keep the docked chat and notifications outside SDP forms, styles and page repaints.
  host.innerHTML = renderHeader() + '<div class="sdp platform-module-shell"></div>';
  const root = host.querySelector(".sdp");
  const tools = host.querySelector(".sd-workspace-actions");
  const library = tools.querySelector('[data-ref="library"]');
  const { win, getSchedule = () => ({}) } = context;
  const controller = new AbortController();
  const { signal } = controller;
  const client = createClient(context, signal);
  const state = home();
  const current = () => !signal.aborted && context.isCurrent();
  const today = () => formatScheduleDateValue(new Date());
  let model, editor, deletion, revision = 0, busy = false;
  function message(value) {
    const target = editor?.el.querySelector("[data-error]") || root.querySelector(".sd-message");
    if (target) target.textContent = value;
  }
  function close() {
    deletion?.abort();
    editor?.stopSpeech?.();
    editor?.el.close();
    editor?.el.remove();
    editor = null;
  }
  function paint(notice = "") {
    if (!current() || !model) return;
    const profile = root.querySelector("[data-profile]");
    const opened = profile?.dataset.profile === state.person
      ? [...profile.querySelectorAll("[data-section][open]")].map(d => d.dataset.section) : [];
    root.innerHTML = renderPage(model, state);
    tools.hidden = state.page === "recap";
    if (state.page === "library") library.setAttribute("aria-current", "page");
    else library.removeAttribute("aria-current");
    for (const section of root.querySelectorAll("[data-section]")) {
      if (opened.includes(section.dataset.section)) section.open = true;
    }
    message(notice);
  }
  function failure(error) {
    if (!current()) return;
    if (!model || [401, 403].includes(error.status)) {
      close();
      state.paused?.stopSpeech?.();
      Object.assign(state, home());
      model = null;
      tools.hidden = true;
      root.innerHTML = `<p role="alert">${e(error.message)}</p>${button("refresh", "Try again")}`;
    } else {
      if (state.page === "recap" && !editor && !root.querySelector(".sd-content")) paint();
      message(error.status === 409 ? (error.message + " Close and refresh to check the latest version.") : error.message);
    }
  }
  async function load(notice = "", background = false, completion = null) {
    const version = ++revision;
    if (!model) root.innerHTML = '<p role="status">Loading your staff…</p>';
    try {
      const data = await client.load();
      if (!current() || version !== revision) return;
      const managers = new Set(data.staff.filter(s => s.canManage).map(s => s.id));
      const revoked = model && (data.teamId !== model.teamId || data.actorId !== model.actorId || (model.admin && !data.admin) ||
        model.managed.some(row => !managers.has(row.staff.id)));
      if (revoked) {
        close();
        state.paused?.stopSpeech?.();
        model = null;
        tools.hidden = true;
        root.replaceChildren();
        Object.assign(state, home());
        completion = null;
        notice = "Your access changed. The list has been refreshed.";
      }
      if (editor) return;
      const seasons = model?.teamId === data.teamId ? model.seasons : await client.seasons(data.teamId);
      if (!current() || version !== revision || editor) return;
      const day = today();
      const next = selectStaff({ ...data, seasons, activities: activitiesForDay(getSchedule(), day) }, day, new Date().toTimeString().slice(0, 5));
      if (background && model && JSON.stringify(next) === JSON.stringify(model)) return;
      const previous = model;
      model = next;
      if (completion) showCompletion(host, state, previous, next, completion, paint);
      else paint(notice);
    } catch (error) {
      if (version === revision) failure(notice ? Object.assign(new Error("Saved. Refresh to load your changes."), { status: error.status }) : error);
    }
  }
  function open(type, ref, id) {
    const period = type === "leadershipFocus" && editor?.el.querySelector("[name=leadershipSeason]")?.value;
    close();
    editor = showEditor(root, model, type, ref, id, type === "passport" ? state.filters.focus : "");
    if (["meeting", "prepare"].includes(editor.type)) bindBookingDay(editor, model, context);
    if (period) editor.returnPeriod = period;
    editor.el.addEventListener("cancel", event => {
      event.preventDefault();
      if (!busy) requestClose(editor);
    });
  }
  async function requestClose(original) {
    if (await discard(original) && current() && editor === original) {
      close();
      if (state.person) paint();
    }
  }
  async function lock(action) {
    if (busy || !current()) return;
    busy = true;
    revision++;
    const form = editor?.el.querySelector("form");
    const controls = form ? [...form.querySelectorAll("button:not(:disabled)")] : [];
    if (form) form.inert = true;
    controls.forEach(node => { node.disabled = true; });
    message("Working…");
    try { await action(); }
    catch (error) { failure(error); }
    finally {
      if (form) form.inert = false;
      controls.forEach(node => { node.disabled = false; });
      busy = false;
    }
  }
  async function save(form, complete) {
    if (["leadership", "passport"].includes(editor.type) || (["meeting", "prepare", "observation"].includes(editor.type) && !editor.row)) return;
    if (!editor.listener) editor.stopSpeech?.();
    if (editor.listener?.hasDraft && !editor.listener.reviewing) {
      throw new Error("Return to Conversation Mode and finish to review your draft, or close to discard it.");
    }
    if (editor.unsavedQuestions && !complete && !form.elements.cancelMeeting?.checked) {
      editor.el.querySelector("[data-conversation]").open = true;
      throw new Error("Choose Save privately to keep your edited questions before booking.");
    }
    if (editor.row && ["meeting", "prepare"].includes(editor.type) &&
      editor.row.plan.version !== (model.plans[editor.row.staff.id]?.version || 0)) {
      throw new Error("This plan changed while paused. Copy your notes, then reopen the conversation to review the changes.");
    }
    const draft = buildCommand(form, editor, complete);
    const command = complete && editor.listener?.reviewing ? editor.listener.approved(draft) : draft;
    if (command.type === "meeting" && !command.id) {
      const bookingId = matchingGuide(model, editor.row, command)?.bookingId;
      if (bookingId) command.bookingId = bookingId;
    }
    const focusPeriod = editor.type === "leadershipFocus" && (editor.returnPeriod || editor.ref.slice(0, 4));
    const id = editor.row?.staff.id;
    const file = form.elements.attachment?.files?.[0];
    if (file) command.attachment = await client.upload(model, id, file);
    if (!current()) return;
    await client.send(model, id, command);
    if (!current()) return;
    const recap = complete && editor.el.classList.contains("sd-closing");
    if (recap) {
      // Remove other people's records before revealing the shared screen.
      for (const child of [...root.children]) if (child !== editor.el) child.remove();
      editor.el.insertAdjacentHTML("beforebegin", '<div role="status" class="sd-message">Confirming conversation…</div>');
    }
    close();
    if (complete) Object.assign(state, { page: recap ? "recap" : "staff", person: id, filters: {}, meetingId: "" });
    await load("Saved.", false, complete ? command : null);
    if (focusPeriod && current() && model && model.managed.some(r => r.staff.id === model.actorId)) {
      open("leadership", focusPeriod, "");
    }
  }
  async function deletePastConversation(person, id) {
    const original = model;
    if (deletion) return;
    deletion = new AbortController();
    try {
      if (!await confirmDeletion(original, person, id, win, deletion.signal) || !current()) return;
    } finally {
      deletion = null;
    }
    if (model !== original || state.page !== "meetings" || state.paused || editor) {
      return message("Conversations changed. Check the list and try again.");
    }
    await lock(async () => {
      await client.send(original, person, { type: "deleteMeeting", id });
      if (!current()) return;
      await load("Conversation deleted.");
      root.querySelector(".sd-content")?.focus({ preventScroll: true });
    });
  }
  function click(target) {
    const { action, ref = "", person } = target.dataset;
    const id = person || state.person;
    if (busy || !current()) return;
    if (action === "toggleDay" || action === "selectDay") return selectDay(root, state.filters, ref, paint);
    if (action === "pauseConversation") {
      pause(root, state, editor, paint);
      editor = null;
      return;
    }
    if (action === "resumeConversation") return editor = resume(root, state);
    if (state.paused && ["conversation", "prepare", "meeting", "deleteMeeting"].includes(action)) {
      message("Finish or close the paused conversation first.");
      root.querySelector('[data-action="resumeConversation"]').focus();
      return;
    }
    if (action === "refresh") return lock(() => load());
    if (action === "pickConversation") {
      if (state.paused || !model.managed.length) return;
      state.filters.picking = !state.filters.picking;
      delete state.filters.picker;
      paint();
      root.querySelector(state.filters.picking ? '[name="picker"]' : '[data-action="pickConversation"]')?.focus();
      return;
    }
    if (action === "listPanel") {
      if (ref === "clear") state.filters = {};
      else state.filters.panel = state.filters.panel === ref ? "" : ref;
      paint();
      const control = ref === "clear" ? '[name="search"]' : '[data-action="listPanel"][data-ref="' + ref + '"]';
      root.querySelector(control)?.focus({ preventScroll: true });
      return;
    }
    if (["page", "person", "firstConversations"].includes(action)) {
      const page = action === "page" ? ref : "staff";
      const person = action === "person" ? ref : "";
      const inStaff = state.page === "staff" && page === "staff";
      const saved = inStaff && (state.person ? state.staffFilters : state.filters);
      const returning = inStaff && state.person && !person && saved ? state.person : "";
      const filters = action === "firstConversations" ? { follow: "first", panel: "filters" } : returning ? saved : {};
      Object.assign(state, { page, person, filters, staffFilters: person && saved || null });
      paint();
      if (returning) {
        const row = [...root.querySelectorAll('.sd-directory [data-action="person"]')].find(el => el.dataset.ref === returning);
        if (row) {
          row.focus({ preventScroll: true });
          row.scrollIntoView({ block: "nearest" });
          return;
        }
      }
      root.querySelector(".sd-content").focus({ preventScroll: true });
      host.scrollIntoView({ block: "start" });
      return;
    }
    if (action === "close") return requestClose(editor);
    if (action === "openBooked" && editor?.row?.scheduled.some(m => m.id === ref)) {
      const original = editor;
      return discard(original).then(ok => {
        if (ok && current() && !busy && editor === original && original.row?.staff.id === person) open("meeting", ref, person);
      }).catch(failure);
    }
    if (action === "deleteMeeting") return deletePastConversation(id, ref);
    if (action === "download") return lock(async () => {
      const { url } = await client.send(model, id, { type: "download", id: ref });
      if (current() && url.startsWith("https://")) download(url, "evidence");
      message("");
    });
    if (action === "addCommitment") return addCommitment(editor, model.today);
    if (action === "removeCommitment") return target.closest("[data-commitment]").remove();
    if (action === "calendar") return exportBooking(win, editor);
    if (["savePrivate", "suggest", "append", "reuse"].includes(action)) {
      const original = editor;
      return preparationAction(target, { editor, model, client, lock, message, active: () => current() && editor === original });
    }
    const suggest = action === "observation" && state.page === "overview" && !ref;
    open(action, ref, id || (suggest ? selectedDayPerson(model, state.filters) : ""));
  }

  function filter(target) {
    if (!target.hasAttribute("data-filter")) return;
    if (target.name === "attention") delete state.filters.dayKey;
    state.filters[target.name] = target.value;
    const pos = target.selectionStart;
    paint();
    const field = root.querySelector('[data-filter][name="' + target.name + '"]');
    field?.focus({ preventScroll: true });
    if (pos != null) field?.setSelectionRange(pos, pos);
  }
  bindProfileOptions(root, signal);
  function handleClick(event) {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    event.preventDefault();
    try { click(target); } catch (error) { failure(error); }
  }
  tools.addEventListener("click", handleClick, { signal });
  root.addEventListener("click", handleClick, { signal });
  root.addEventListener("submit", event => {
    event.preventDefault();
    if (editor?.el.classList.contains("sd-in-session") || (event.submitter && !event.submitter.getClientRects().length)) return;
    if (editor?.listener?.reviewing && event.submitter?.name !== "finish") return;
    const complete = event.submitter?.name === "finish";
    if (checkSlot(editor, complete ? "completed" : "scheduled")) {
      if (editor.el.classList.contains("sd-closing")) {
        message("These times overlap. Return to notes and check the meeting settings in preparation.");
      } else {
        editor.el.querySelector("[data-booking-settings]").open = true;
        event.target.elements.date.focus();
      }
      return;
    }
    lock(() => save(event.target, complete));
  }, { signal });
  root.addEventListener("change", event => { if (event.target.tagName === "SELECT") filter(event.target); }, { signal });
  root.addEventListener("input", event => { if (event.target.type === "search") filter(event.target); }, { signal });
  root.addEventListener("error", event => { if (event.target.tagName === "IMG") event.target.remove(); }, { signal, capture: true });
  const refresh = () => {
    if (!current()) return destroy();
    if (!busy && !document.hidden) load("", true);
  };
  const timer = win.setInterval(refresh, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); }, { signal });
  win.addEventListener("online", refresh, { signal });
  win.addEventListener("focus", refresh, { signal });
  win.addEventListener("pagehide", clear, { signal });
  win.addEventListener("pageshow", refresh, { signal });
  function clear() {
    close();
    state.paused?.stopSpeech?.();
    revision++;
    model = null;
    tools.hidden = true;
    Object.assign(state, home());
    root.replaceChildren();
  }
  function destroy() {
    clear();
    win.clearInterval(timer);
    controller.abort();
    host.replaceChildren();
  }
  load();
  return destroy;
}
