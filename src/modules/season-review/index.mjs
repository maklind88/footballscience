import { formatScheduleDateValue } from "../schedule/events.mjs";
import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { createClient } from "./client.mjs";
import { mountCoachReview } from "./coach-review.mjs";
import { extractPartB, parseDocument, validateImport, extractSeasonOriginal, validateSeasonOriginal } from "./document.mjs";
import { carryPlan } from "./carry.mjs";
import { showCarryDialog } from "./carry-editor.mjs";
import { showDialog } from "./editor.mjs";
import { buildCommand } from "./forms.mjs";
import { button, targetSeasons } from "./ui.mjs";
import { canSelectCheckin, wasInSeason, originalsOf, canImportOriginal } from "./domain.mjs";
import { changeSeason, jump, navigate, reminderSeason, revealDue, revealFollow, updateResults } from "./navigation.mjs";
import { seasonSummary, selectionBar, workspace } from "./views.mjs";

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

function markActivated(root, model) {
  const targets = targetSeasons(model);
  if (!targets.length) return;
  const used = targets.map(s => new Set(model.followUps.filter(f => wasInSeason(f, s.id) && f.sourceSeasonId === model.document?.seasonId).flatMap(f => f.blockIds)));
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
  function measure() {
    const sticky = win.getComputedStyle(header).position === "sticky";
    root.style.setProperty("--sr-header-height", (sticky ? header.offsetHeight : 0) + "px");
    const tools = root.querySelector(".sr-reader-tools");
    if (tools) root.style.setProperty("--sr-reader-height", tools.offsetHeight + "px");
  }
  const headerSize = new win.ResizeObserver(measure);
  const controller = new win.AbortController();
  const { signal } = controller;
  const request = createClient(context, signal);
  const current = () => !signal.aborted && context.isCurrent();
  const state = { today: formatScheduleDateValue(new Date()), selected: new Set() };
  state.matchCount = season => context.matchCount?.(season, state.today, state.model.teamId);
  let editor;
  let closeCoachReview;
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
    // The workspace can stay open across local midnight. Never reset an open draft.
    if (options.type === "reflection") state.today = formatScheduleDateValue(new Date());
    editor = showDialog(root, state, options, cancel, save);
  }
  function message(text) {
    if (editor) editor.message(text);
    else root.querySelector("[data-sr-message]").textContent = text;
  }
  function render(notice = "") {
    // The reader always follows the season on screen. A check-in can refer to
    // another season, so its source is looked up independently by season ID.
    state.model.document = state.model.documents.find(doc => doc.seasonId === state.season?.id);
    state.parsed = state.page === "summary" || state.page === "reader"
      ? state.parsedBySeason.get(state.season?.id) : null;
    if (!header.isConnected) {
      header.innerHTML = renderWorkspaceTopCardIdentity({ title: "Season Review" });
      header.append(summary);
      host.prepend(header);
    }
    summary.innerHTML = seasonSummary(state);
    closeCoachReview?.();
    root.innerHTML = workspace(state);
    const archive = root.querySelector(".sr-coaches");
    closeCoachReview = archive && mountCoachReview(archive, context, state.model, state.season, season => {
      changeSeason(state, season, "coaches");
      render();
    });
    if (state.selecting && state.page === "reader") markActivated(root, state.model);
    headerSize.disconnect();
    headerSize.observe(header);
    const tools = root.querySelector(".sr-reader-tools");
    if (tools) headerSize.observe(tools);
    measure();
    message(notice);
    root.querySelector(".sr-content").focus({ preventScroll: true });
    if (incoming && state.season) {
      if (state.model.idpEnabled) open({ type: "reflection", idp: incoming });
      else message("IDP is unavailable for this team. No link has been saved.");
      incoming = null;
    }
  }
  function install(model) {
    const documents = originalsOf(model);
    state.model = { ...model, documents };
    // Keep the journal independent of the size and structure of saved documents.
    const sources = new Map(documents.map(doc => [doc.seasonId, doc]));
    const parsed = new Map();
    state.parsedBySeason = {
      has: id => sources.has(id),
      get(id) {
        if (sources.has(id) && !parsed.has(id)) parsed.set(id, parseDocument(sources.get(id).text));
        return parsed.get(id);
      },
    };
  }
  function unavailable() {
    close();
    headerSize.disconnect();
    header.remove();
    changeSeason(state, null);
    state.model = state.parsed = state.parsedBySeason = null;
    root.innerHTML = `<section class="sr-panel"><p role="alert">Could not open this workspace.</p>
      ${button("refresh", "Try again")}</section>`;
  }
  async function load(reminder) {
    busy = true;
    root.innerHTML = '<p role="status">Loading…</p>';
    try {
      const model = await request(state.model);
      if (!current()) return;
      install(model);
      const home = initialSeason(model, win, state.today);
      state.homeSeasonId = home?.id;
      const target = reminderSeason(model, reminder);
      const page = target ? "follow" : "reflections";
      changeSeason(state, target || home, page);
      state.showAllDue = Boolean(target);
      render();
      if (target) {
        // Let the shared shell finish restoring its saved scroll position first.
        const content = root.querySelector(".sr-content");
        win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
          if (!current() || editor || state.season !== target || state.page !== page || content !== doc.activeElement) return;
          if (reminder.overview) revealDue(root);
          else revealFollow(root, reminder.id);
        }));
      }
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
      const command = editor.command ? editor.command() : buildCommand(form, editor, state);
      const model = await request(state.model, command);
      if (!current()) return;
      close();
      install(model);
      if (type === "checkin-summary") {
        // Keep the viewed season even when the selected check-in belongs to an earlier year.
        state.season = model.seasons.find(s => s.id === state.season.id);
        render(command.summary ? "Season Summary updated." : "Selection removed. Check-in kept.");
        const item = model.followUps.find(f => f.id === command.id);
        revealFollow(root, item.id, item.history.findIndex(h => h.id === command.entryId));
        return;
      }
      const destination = type === "carry" ? command.nextSeasonId :
        ["checkin", "reschedule"].includes(type) && model.followUps.find(f => f.id === command.id)?.seasonId;
      const season = model.seasons.find(s => s.id === (destination || command.seasonId || state.season.id));
      const moved = destination && destination !== state.season.id;
      const stayOnDue = state.page === "follow" && state.showAllDue && command.type === "rebook";
      if (type === "activate" || (type === "reschedule" && !stayOnDue) || moved) changeSeason(state, season, "follow");
      else state.season = season;
      if (type === "reflection") {
        state.returnTo = null;
        state.filters = {};
        state.page = "reflections";
      }
      if (type === "import") changeSeason(state, season, "reader");
      const count = command.items?.length;
      const notice = type === "carry" ? count + (count === 1 ? " follow-up" : " follow-ups") + " scheduled privately for " + season.label + "."
        : type === "reschedule" ? "Reminder moved. No check-in recorded."
        : type === "archive" ? "Reflection archived." : "Saved privately.";
      render(notice);
      if (type === "activate" || type === "reflection" || type === "import" || moved) host.scrollIntoView({ block: "start" });
      if (stayOnDue) revealDue(root);
      else if (type === "reschedule") revealFollow(root, command.id);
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
    if (!canImportOriginal(state.model, state.season)) return;
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    busy = true;
    root.inert = true;
    try {
      if (file.size > 160000) throw new Error();
      const general = Array.isArray(state.model.additionalOriginals);
      const raw = await file.text();
      if (!current()) return;
      const plain = general && /\.txt$/i.test(file.name) && !/^[ \t]*#[ \t]/m.test(raw.trimStart());
      if (plain && /^[ \t]*(?:Del|Part)[ \t]+[AB]\b/im.test(raw)) throw new Error();
      const source = plain ? "# Season reflection\n" + raw.replace(/^\uFEFF/, "") : raw;
      const text = general ? extractSeasonOriginal(source) : extractPartB(source);
      const parsed = general ? validateSeasonOriginal(text, state.season) : validateImport(text);
      if (!general && parsed.year !== "2026") throw new Error();
      root.inert = false;
      open({ type: "import", text, parsed });
    } catch (error) {
      if (current()) message(error instanceof RangeError
        ? "The year in the Markdown title does not match " + state.season.label + ". Check the file or select the season in Admin → Clubs & teams."
        : "Choose a season reflection up to 160 KB. For Markdown, use one # title followed by your text.");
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
    state.filters.page = 1;
    updateResults(root, state);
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
    if (action === "find") {
      const search = root.querySelector("[data-sr-filters]");
      search.hidden = !search.hidden;
      control.setAttribute("aria-expanded", String(!search.hidden));
      if (!search.hidden) search.querySelector("[name=search]").focus();
      else {
        state.filters = {};
        render();
        root.querySelector("[data-sr-action=find]")?.focus({ preventScroll: true });
      }
      return;
    }
    const { model } = state;
    const note = model.reflections.find(n => n.id === ref);
    if (action === "cancel") return cancel();
    if (action === "choose") return root.querySelector("[type=file]").click();
    if (action === "idp" || action === "evidence") return linkedFocus(ref, note);
    if (action === "record") {
      if (!event.isTrusted || editor || !state.season || !control.closest(".sr-create")) return;
      return open({ type: "reflection", memo: true });
    }
    if (action === "add" || action === "note") return open({ type: "reflection", note });
    if (action === "search-note") return open({ type: "source-note", note, revision: control.dataset.revision });
    if (action === "carry") {
      const plan = carryPlan(model, state.season.id);
      if (!plan.candidates.length) return message("No items available to carry forward.");
      close();
      editor = showCarryDialog(root, state, plan, cancel, save);
      return;
    }
    if (action === "quick-date" && editor?.type === "reschedule") {
      const input = editor.form.elements.nextDate;
      input.value = ref;
      input.focus();
      return;
    }
    if (action === "checkin-summary") {
      const [id, entryId] = ref.split("/");
      const item = model.followUps.find(f => f.id === id);
      const entry = item?.history.find(h => h.id === entryId);
      if (!canSelectCheckin(model, item, entry)) return message("This check-in is no longer available.");
      return open({ type: action, item, entry });
    }
    if (action === "reschedule") return open({ type: action, item: model.followUps.find(f => f.id === ref) });
    if (action === "archive" || action === "source-note") return open({ type: action, note });
    if (action === "from-note" || action === "activate") return open({ type: "activate", note });
    if (action === "attach" || action === "checkin") {
      const id = action === "attach" ? editor.form.elements.attach.value : ref;
      const item = model.followUps.find(f => f.id === id);
      if (!item) return message("Choose a follow-up first.");
      if (action === "attach" && !editor.canDiscard()) return;
      return open({ type: "checkin", item, idp: editor?.idp });
    }
    if (action === "clear") {
      state.selected.clear();
      root.querySelectorAll("[data-sr-select]:checked").forEach(box => { box.checked = false; });
      root.querySelector("[data-sr-selection]").hidden = true;
    }
    navigate(root, state, control, render, message);
  }
  root.addEventListener("click", click, { signal });
  root.addEventListener("change", change, { signal });
  root.addEventListener("input", filter, { signal });
  load(context.reminder);
  return () => {
    controller.abort();
    closeCoachReview?.();
    close();
    changeSeason(state, null);
    state.model = state.parsed = state.parsedBySeason = null;
    headerSize.disconnect();
    host.replaceChildren();
  };
}
