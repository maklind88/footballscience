import { formatScheduleDateValue } from "../schedule/events.mjs";
import { activitiesForDay } from "./observation-plan.mjs";
import { selectStaff } from "./selectors.mjs";
import { renderPage } from "./pages.mjs";
import { createClient } from "./client.mjs";
import { buildCommand } from "./commands.mjs";
import { addCommitment, discard, showEditor, showSuggestions } from "./editor.mjs";
import { calendarFile } from "./meeting.mjs";
import { button, e } from "./ui.mjs";

function download(url, name) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.referrerPolicy = "no-referrer";
  link.click();
}

export function mount(root, context) {
  const { win, getSchedule = () => ({}) } = context;
  const controller = new AbortController();
  const { signal } = controller;
  const client = createClient(context, signal);
  const state = { page: "overview", person: "", filters: {} };
  const current = () => !signal.aborted && context.isCurrent();
  const today = () => formatScheduleDateValue(new Date());
  let model, editor, revision = 0, busy = false;
  function message(value) {
    const target = editor?.el.querySelector("[data-error]") || root.querySelector(".sd-message");
    if (target) target.textContent = value;
  }
  function close() {
    editor?.stopSpeech?.();
    editor?.el.close();
    editor?.el.remove();
    editor = null;
  }
  function paint(notice = "") {
    if (!current() || !model) return;
    root.innerHTML = renderPage(model, state);
    message(notice);
  }
  function failure(error) {
    if (!current()) return;
    if (!model || [401, 403].includes(error.status)) {
      close();
      model = null;
      root.innerHTML = `<p role="alert">${e(error.message)}</p>${button("refresh", "Try again")}`;
    } else {
      message(error.status === 409 ? (error.message + " Close and refresh to check the latest version.") : error.message);
    }
  }
  async function load(notice = "", background = false) {
    const version = ++revision;
    if (!model) root.innerHTML = '<p role="status">Loading your staff…</p>';
    try {
      const data = await client.load();
      if (!current() || version !== revision) return;
      const managers = new Set(data.staff.filter(s => s.canManage).map(s => s.id));
      const revoked = model && (data.teamId !== model.teamId || (model.admin && !data.admin) ||
        model.managed.some(row => !managers.has(row.staff.id)));
      if (revoked) {
        close();
        model = null;
        root.replaceChildren();
        Object.assign(state, { page: "overview", person: "", filters: {} });
        notice = "Your access changed. The list has been refreshed.";
      }
      if (editor) return;
      const seasons = model?.teamId === data.teamId ? model.seasons : await client.seasons(data.teamId);
      if (!current() || version !== revision || editor) return;
      const day = today();
      const next = selectStaff({ ...data, seasons, activities: activitiesForDay(getSchedule(), day) }, day);
      if (background && model && JSON.stringify(next) === JSON.stringify(model)) return;
      model = next;
      paint(notice);
    } catch (error) {
      if (version === revision) failure(notice ? Object.assign(new Error("Saved. Refresh to load your changes."), { status: error.status }) : error);
    }
  }
  function open(type, ref, id) {
    close();
    editor = showEditor(root, model, type, ref, id, getSchedule);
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
    if (["leadership", "passport"].includes(editor.type) || (editor.type === "observation" && !editor.row)) return;
    editor.stopSpeech?.();
    const command = buildCommand(form, editor, complete);
    const id = editor.row?.staff.id;
    const file = form.elements.attachment?.files?.[0];
    if (file) command.attachment = await client.upload(model, id, file);
    if (!current()) return;
    await client.send(model, id, command);
    if (!current()) return;
    close();
    if (complete) Object.assign(state, { page: "staff", person: id, filters: {} });
    await load("Saved.");
    if (complete && current() && model) {
      const meeting = model.plans[id]?.meetings?.find(m => m.status === "completed" &&
        m.date === command.date && m.time === command.time && m.templateId === command.templateId);
      if (meeting) {
        const notice = root.querySelector(".sd-message");
        notice.innerHTML = "Meeting completed. " + button("reflection", "Leadership reflection", meeting.id, "quiet", id);
        notice.scrollIntoView({ block: "nearest" });
      }
    }
  }
  function click(target) {
    const { action, ref, person } = target.dataset;
    const id = person || state.person;
    if (busy || !current()) return;
    if (action === "refresh") return lock(() => load());
    if (action === "page" || action === "person") {
      Object.assign(state, { page: action === "page" ? ref : "staff", person: action === "person" ? ref : "", filters: {} });
      paint();
      root.querySelector(".sd-content").focus({ preventScroll: true });
      root.scrollIntoView({ block: "start" });
      return;
    }
    if (action === "close") {
      requestClose(editor);
      return;
    }
    if (action === "download") return lock(async () => {
      const { url } = await client.send(model, id, { type: "download", id: ref });
      if (current() && url.startsWith("https://")) download(url, "evidence");
      message("");
    });
    if (action === "addCommitment") return addCommitment(editor, model.today);
    if (action === "removeCommitment") return target.closest("[data-commitment]").remove();
    if (action === "calendar") {
      const meeting = editor.row.plan.meetings.find(m => m.id === editor.ref);
      const url = URL.createObjectURL(new Blob([calendarFile(meeting)], { type: "text/calendar" }));
      download(url, "development-meeting.ics");
      win.setTimeout(() => URL.revokeObjectURL(url), 5000);
      return;
    }
    if (action === "reuse") {
      const fields = editor.el.querySelector("form").elements;
      fields.preparation.value = model.privateNotes[editor.row.staff.id].notes.find(n => n.id === ref).body;
      fields.preparation.dispatchEvent(new Event("input", { bubbles: true }));
      fields.preparation.focus();
      return;
    }
    if (["savePrivate", "suggest", "append"].includes(action)) {
      const staffId = editor.row.staff.id;
      const meetingId = editor.ref === "new" ? "" : editor.ref;
      const original = editor;
      const source = editor.el.querySelector("form");
      const fields = source.elements;
      if (action === "append") {
        fields.preparation.value += "\n\nAI questions for review\n" + editor.ai.join("\n");
        fields.preparation.dispatchEvent(new Event("input", { bubbles: true }));
        target.disabled = true;
        return;
      }
      return lock(async () => {
        if (action === "suggest") {
          const result = await client.send(model, staffId, { type: "prepare", meetingId, areaId: fields.areaId.value, templateId: fields.templateId.value });
          if (!current() || editor !== original || !source.isConnected || editor.row.staff.id !== staffId) return;
          showSuggestions(editor, result);
          message("");
          return;
        }
        const body = fields.preparation.value;
        const { noteId, createdAt } = await client.send(model, staffId, { type: "private", kind: "preparation", body, meetingId });
        if (!current() || editor !== original || !source.isConnected || editor.row.staff.id !== staffId) return;
        const previous = model.privateNotes[staffId] || { version: 0, notes: [] };
        model.privateNotes[staffId] = { version: previous.version + 1,
          notes: [...previous.notes, { id: noteId, kind: "preparation", body: body.trim(), createdAt, meetingId }] };
        if (!editor.otherEdits && fields.preparation.value === body) editor.dirty = false;
        message("Private guide saved. Only you can see it.");
      });
    }
    const pickStaff = action === "observation" && !model.managed.some(r => r.staff.id === id);
    open(action, ref, pickStaff ? "" : id);
  }

  function filter(target) {
    if (!target.hasAttribute("data-filter")) return;
    state.filters[target.name] = target.value;
    const pos = target.selectionStart;
    paint();
    const field = root.querySelector('[data-filter][name="' + target.name + '"]');
    field?.focus({ preventScroll: true });
    if (pos != null) field?.setSelectionRange(pos, pos);
  }
  root.addEventListener("click", event => {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    event.preventDefault();
    try { click(target); } catch (error) { failure(error); }
  }, { signal });
  root.addEventListener("submit", event => {
    event.preventDefault();
    if (editor?.el.classList.contains("sd-in-session")) return;
    lock(() => save(event.target, event.submitter?.name === "finish"));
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
    revision++;
    model = null;
    root.replaceChildren();
  }
  function destroy() {
    clear();
    win.clearInterval(timer);
    controller.abort();
  }
  load();
  return destroy;
}
