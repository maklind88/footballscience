import { formatScheduleDateValue } from "../schedule/events.mjs";
import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { createClient } from "./client.mjs";
import { extractPartB, parseDocument, validateImport } from "./document.mjs";
import { showDialog } from "./editor.mjs";
import { buildCommand } from "./forms.mjs";
import { button, targetSeasons } from "./ui.mjs";
import { wasInSeason } from "./domain.mjs";
import { reflectionList, seasonSummary, selectionBar, workspace } from "./views.mjs";

function initialSeason(model, win, today) {
  let id;
  try {
    const key = "football-home-season-v1:" + JSON.stringify([model.actorId, model.teamId]);
    id = win.localStorage.getItem(key);
  } catch {}
  if (id) return model.seasons.find(s => s.id === id);
  const active = model.seasons.filter(s => s.startsOn <= today && today <= s.endsOn);
  return active.length === 1 ? active[0] : undefined;
}

function changeSeason(state, season, page) {
  state.selected.clear();
  state.season = season;
  state.filters = {};
  const pending = season && state.model.followUps.some(item => item.seasonId === season.id && item.status === "open");
  state.page = page || (pending ? "follow" : "overview");
}

function jump(root, id) {
  if (!/^(index|b\d+)$/.test(id)) return;
  const element = root.querySelector("#sr-block-" + id);
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: "start" });
}

function markActivated(root, model) {
  const targets = targetSeasons(model);
  if (!targets.length) return;
  const used = targets.map(s => new Set(model.followUps.filter(f => wasInSeason(f, s.id)).flatMap(f => f.blockIds)));
  for (const input of root.querySelectorAll("[data-sr-select]")) {
    if (!used.every(ids => ids.has(input.dataset.srSelect))) continue;
    input.disabled = true;
    input.title = "Already linked in every available follow-up season";
    input.setAttribute("aria-label", input.title + " · " + input.getAttribute("aria-label"));
  }
}

export function mountSeasonReview(context) {
  const { root: host } = context;
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  // The shared chat and its file inputs must stay outside the private review handlers.
  const root = doc.createElement("div");
  root.className = "season-review platform-module-shell";
  host.replaceChildren(root);
  const header = doc.createElement("header");
  header.className = "workspace-top-card";
  const summary = doc.createElement("div");
  summary.className = "workspace-top-card__actions sr-heading";
  const headerSize = new win.ResizeObserver(() => {
    root.style.setProperty("--sr-header-height", header.offsetHeight + "px");
  });
  const controller = new win.AbortController();
  const { signal } = controller;
  const request = createClient(context, signal);
  const current = () => !signal.aborted && context.isCurrent();
  const state = { today: formatScheduleDateValue(new Date()), selected: new Set() };
  let editor;
  let busy = false;
  let incoming = context.idp;

  function close() {
    editor?.close();
    editor = null;
  }
  function cancel() {
    if (!busy && editor?.canDiscard()) close();
  }
  function open(options) {
    close();
    editor = showDialog(root, state, options, cancel, save);
  }
  function message(text) {
    if (editor) editor.message(text);
    else root.querySelector("[data-sr-message]").textContent = text;
  }
  function render(notice = "") {
    if (!header.isConnected) {
      header.innerHTML = renderWorkspaceTopCardIdentity({ title: "Season Review" });
      header.append(summary);
      host.prepend(header);
      headerSize.observe(header);
    }
    summary.innerHTML = seasonSummary(state);
    root.innerHTML = workspace(state);
    if (state.model.document && state.page === "overview") markActivated(root, state.model);
    message(notice);
    root.querySelector(".sr-content").focus({ preventScroll: true });
    if (incoming && state.season) {
      if (state.model.idpEnabled) open({ type: "reflection", idp: incoming });
      else message("IDP is unavailable for this team. No link has been saved.");
      incoming = null;
    }
  }
  function install(model) {
    state.model = model;
    state.parsed = model.document ? parseDocument(model.document.text) : null;
  }
  function unavailable() {
    close();
    headerSize.disconnect();
    header.remove();
    state.model = state.parsed = null;
    state.selected.clear();
    root.innerHTML = `<section class="sr-panel"><p role="alert">Could not open this workspace.</p>
      ${button("refresh", "Try again")}</section>`;
  }
  async function load() {
    busy = true;
    root.innerHTML = '<p role="status">Loading…</p>';
    try {
      const model = await request(state.model);
      if (!current()) return;
      install(model);
      const home = initialSeason(model, win, state.today);
      state.homeSeasonId = home?.id;
      changeSeason(state, home);
      render();
    } catch {
      if (current()) unavailable();
    } finally { busy = false; }
  }
  async function save() {
    if (busy || !current() || !editor) return;
    const { form, type } = editor;
    const plan = form.elements.plan?.checked;
    busy = true;
    form.inert = true;
    try {
      const command = buildCommand(form, editor, state);
      const model = await request(state.model, command);
      if (!current()) return;
      close();
      install(model);
      const destination = type === "checkin" && model.followUps.find(f => f.id === command.id)?.seasonId;
      const season = model.seasons.find(s => s.id === (destination || command.seasonId || state.season.id));
      const moved = destination && destination !== state.season.id;
      if (type === "activate" || moved) changeSeason(state, season, "follow");
      else state.season = season;
      if (type === "reflection") {
        state.filters = {};
        state.page = "reflections";
      }
      if (type === "import") state.page = "overview";
      render(type === "archive" ? "Reflection archived." : "Saved privately.");
      if (type === "activate" || type === "reflection" || moved) host.scrollIntoView({ block: "start" });
      if (plan && type === "reflection") {
        const note = command.id ? model.reflections.find(n => n.id === command.id) : model.reflections.at(-1);
        open({ type: "activate", note });
      }
    } catch (error) {
      if (!current()) return;
      if (!editor || error.status === 403) unavailable();
      else message(error.status ? error.message : "Could not confirm this save. Reload the page before trying again.");
    } finally {
      busy = false;
      form.inert = false;
    }
  }
  async function previewFile(input) {
    if (!state.season || state.season.id !== state.model.importSeasonId || state.model.document) return;
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    busy = true;
    root.inert = true;
    try {
      if (file.size > 160000) throw new Error();
      const text = extractPartB(await file.text());
      if (!current()) return;
      const parsed = validateImport(text);
      if (parsed.year !== "2026") throw new Error();
      root.inert = false;
      open({ type: "import", text, parsed });
    } catch {
      if (current()) message("Choose the original Markdown file with the complete 2026 reflection in Part B.");
    } finally {
      root.inert = false;
      busy = false;
    }
  }
  function change({ target }) {
    if (busy || !current()) return;
    if (target.type === "file") return previewFile(target);
    if (target.dataset.srSelect) {
      if (target.checked && state.selected.size >= 100) {
        target.checked = false;
        return message("Choose up to 100 passages at a time.");
      }
      const id = target.dataset.srSelect;
      if (target.checked) state.selected.add(id);
      else state.selected.delete(id);
      const bar = root.querySelector("[data-sr-selection]");
      bar.hidden = !state.selected.size;
      bar.innerHTML = selectionBar(state);
    }
  }
  function filter({ target }) {
    if (busy || !current() || !target.closest("[data-sr-filters]")) return;
    state.filters[target.name] = target.type === "checkbox" ? target.checked : target.value;
    root.querySelector("[data-sr-results]").innerHTML = reflectionList(state);
  }
  async function linkedFocus(ref, note) {
    const [id, index] = ref.split("/");
    const link = note?.idp || state.model.followUps.find(f => f.id === id)?.history[index]?.link;
    busy = true;
    try {
      const { idpEnabled, teamId, clubId, version } = state.model;
      if (!link || !idpEnabled || !await context.openIdp(link, { teamId, clubId, version })) throw new Error();
    } catch {
      if (current()) message("This IDP focus is unavailable.");
    } finally { busy = false; }
  }
  function click(event) {
    const anchor = event.target.closest('a[href^="#sr-block-"]');
    if (anchor) event.preventDefault();
    if (busy || !current()) return;
    if (anchor) return jump(root, anchor.hash.slice(10));
    const control = event.target.closest("[data-sr-action]");
    if (!control) return;
    const { srAction: action, ref } = control.dataset;
    if (action === "refresh") return load();
    const { model } = state;
    const note = model.reflections.find(n => n.id === ref);
    if (action === "cancel") return cancel();
    if (action === "choose") return root.querySelector("[type=file]").click();
    if (action === "idp" || action === "evidence") return linkedFocus(ref, note);
    if (action === "add" || action === "note") return open({ type: "reflection", note });
    if (action === "archive" || action === "source-note") return open({ type: action, note });
    if (action === "from-note" || action === "activate") return open({ type: "activate", note });
    if (action === "attach" || action === "checkin") {
      const id = action === "attach" ? editor.form.elements.attach.value : ref;
      const item = model.followUps.find(f => f.id === id);
      if (!item) return message("Choose a follow-up first.");
      if (editor?.form.elements.observation.value && !editor.canDiscard()) return;
      return open({ type: "checkin", item, idp: editor?.idp });
    }
    if (action === "jump") return jump(root, ref);
    if (action === "back" || action === "open-season") {
      const target = model.seasons.find(s => s.id === (action === "back" ? state.homeSeasonId : ref));
      if (!target) return message("This season is no longer available.");
      changeSeason(state, target, action === "open-season" ? "overview" : undefined);
      render();
      return host.scrollIntoView({ block: "start" });
    }
    if (action === "original") {
      changeSeason(state, model.seasons.find(s => s.id === model.document.seasonId), "overview");
      render();
      return jump(root, ref || "index");
    }
    if (action === "clear") {
      state.selected.clear();
      root.querySelectorAll("[data-sr-select]:checked").forEach(box => { box.checked = false; });
      root.querySelector("[data-sr-selection]").hidden = true;
    }
    if (action === "page") { state.page = ref; render(); host.scrollIntoView({ block: "start" }); }
  }
  root.addEventListener("click", click, { signal });
  root.addEventListener("change", change, { signal });
  root.addEventListener("input", filter, { signal });
  load();
  return () => {
    controller.abort();
    close();
    state.model = state.parsed = null;
    headerSize.disconnect();
    host.replaceChildren();
  };
}
