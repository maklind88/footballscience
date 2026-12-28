import { createFocusState, focusOverview, focusSelection, publicationPayload } from "./session-focus-model.mjs";
import { renderFocusDialog, renderFocusLauncher } from "./session-focus-view.mjs";

// Keep keyboard focus, the search caret and the three independent scroll
// positions stable when an action updates both the list and the preview.
function redraw(dialog, html, focusSelector, resetScroll) {
  const active = dialog.ownerDocument.activeElement;
  const attr = dialog.contains(active) && [...active.attributes].find(({ name }) => name.startsWith("data-focus-"));
  const caret = active?.type === "search" ? [active.selectionStart, active.selectionEnd] : null;
  const positions = new Map([...dialog.querySelectorAll("[data-focus-scroll]")].map(el => [el.dataset.focusScroll, el.scrollTop]));
  dialog.innerHTML = html;
  for (const el of dialog.querySelectorAll("[data-focus-scroll]")) {
    if (!resetScroll.includes(el.dataset.focusScroll)) el.scrollTop = positions.get(el.dataset.focusScroll) ?? 0;
  }
  if (!dialog.open) return;
  const control = focusSelector ? dialog.querySelector(focusSelector)
    : attr && [...dialog.querySelectorAll("[" + attr.name + "]")].find(el => el.getAttribute(attr.name) === attr.value);
  const next = control && !control.disabled && control.getClientRects().length ? control : dialog.querySelector("#fp-title");
  next?.focus({ preventScroll: true });
  if (caret && next?.type === "search") next.setSelectionRange(...caret);
}

export function createSessionFocusDialog({ root, getModel, canWrite, savePositionFocus, selectFocusActivity, reload, paint }) {
  let dialog;
  let state = createFocusState();
  let overview;
  let renderedCatalog;
  let selection;
  let focusNext = "";
  let scrollReset = [];

  function render(view) {
    const id = view.focusActivityId;
    if (id !== state.activityId) {
      state = { ...createFocusState(), activityId: id, target: state.target, mode: state.mode, detail: state.detail };
    }
    if (!overview || renderedCatalog !== view.catalog) {
      const previous = overview;
      renderedCatalog = view.catalog;
      overview = focusOverview(view.catalog);
      // After a conflict, keep only drafts whose recipient and actions are unchanged.
      for (const [key, draft] of state.drafts) {
        const mode = key.startsWith("player:") ? "players" : "positions";
        const before = previous?.[mode].find(row => row.key === key);
        const next = focusSelection(overview, { ...state, target: key, mode });
        if (!next || next.target.linked === false || before?.positionId !== next.target.positionId ||
          before.revision !== next.target.revision || next.selected.length !== draft.length) state.drafts.delete(key);
      }
    }
    root.innerHTML = renderFocusLauncher(view, overview, state);
    if (!dialog || !view.focusSchedule) return;
    if (!view.loading && view.catalog) {
      if (!overview[state.mode]?.length) state.mode = overview.linked ? "players" : "positions";
      const rows = overview[state.mode];
      if (!rows.some(row => row.key === state.target)) {
        const first = rows.find(row => row.linked !== false) ?? rows[0];
        state.target = first?.key ?? "";
      }
    }
    selection = focusSelection(overview, state);
    redraw(dialog, renderFocusDialog(view, overview, selection, state), focusNext, scrollReset);
    if (!view.loading) focusNext = "";
    scrollReset = [];
  }

  function close() {
    if (!dialog) return;
    dialog.close();
    dialog.remove();
    dialog = null;
    root.querySelector("[data-focus-open]")?.focus({ preventScroll: true });
  }

  function reset() {
    close();
    state = createFocusState();
    overview = selection = renderedCatalog = null;
    focusNext = "";
    scrollReset = [];
  }

  function open() {
    if (dialog || !getModel().focusSchedule?.activities?.length) return;
    dialog = root.ownerDocument.createElement("dialog");
    dialog.className = "fp-dialog";
    dialog.setAttribute("aria-labelledby", "fp-title");
    dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
    dialog.addEventListener("click", onClick);
    dialog.addEventListener("input", event => {
      const key = event.target.dataset.focusSearch;
      if (key !== "query" && key !== "search") return;
      state[key] = event.target.value;
      scrollReset = [key === "query" ? "roster" : "options"];
      paint();
    });
    dialog.addEventListener("change", event => {
      if (event.target.matches("[data-gm-focus-activity]")) {
        focusNext = "[data-gm-focus-activity]";
        selectFocusActivity(event.target.value);
      } else if (event.target.matches("[data-focus-phase]")) {
        state.phase = event.target.value;
        scrollReset = ["options"];
        paint();
      }
    });
    root.ownerDocument.body.append(dialog);
    paint();
    dialog.showModal();
    (dialog.querySelector("[data-gm-focus-activity]:enabled") ?? dialog.querySelector("#fp-title"))?.focus({ preventScroll: true });
  }

  function choose(key, mode) {
    state.status = state.error = state.phase = state.search = "";
    state.target = key;
    state.detail = Boolean(key);
    scrollReset = ["review", "work", "options"];
    if (mode) {
      state.mode = mode;
      state.query = "";
      scrollReset.push("roster");
    } else if (dialog.querySelector("[data-focus-back]")?.getClientRects().length ||
               !dialog.querySelector(".fp-work")?.getClientRects().length) {
      focusNext = "[data-focus-back]";
    }
    paint();
  }

  function edit(data) {
    const { target, selected, candidates } = selection;
    let items = [...selected];
    if (data.focusAction) {
      const item = candidates.find(row => row.id === data.focusAction);
      if (!item) return;
      if (items.includes(item)) items = items.filter(row => row !== item);
      else if (items.length < 2) items.push(item);
    } else if ("focusRemove" in data) {
      items.splice(Number(data.focusRemove), 1);
    } else if ("focusSwap" in data) {
      items.reverse();
    } else if ("focusReset" in data) {
      items = null;
    } else return;
    state.status = state.error = "";
    if (items) state.drafts.set(target.key, items.map(({ id, revision }) => ({ id, revision })));
    if (!items || !focusSelection(overview, state).changed) state.drafts.delete(target.key);
    paint();
  }

  function onClick(event) {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const data = button.dataset;
    if ("focusClose" in data) return close();
    if (getModel().loading || getModel().saving) return;
    if ("focusReload" in data) {
      state.error = state.status = "";
      if (state.conflict) state.drafts.delete(state.target);
      state.conflict = false;
      return void reload();
    }
    if (state.conflict) return;
    if (data.focusMode && overview[data.focusMode]?.length) return choose("", data.focusMode);
    if (data.focusPlayer) return choose("player:" + data.focusPlayer);
    if (data.focusPosition) return choose("position:" + data.focusPosition);
    if ("focusBack" in data) {
      state.detail = false;
      focusNext = '.fp-recipient[aria-pressed="true"]';
      return paint();
    }
    if (!selection || selection.target.linked === false || !canWrite()) return;
    if ("focusPublish" in data) return void publish(selection);
    edit(data);
  }

  async function publish(current) {
    const model = getModel();
    const { target, changed, selected } = current;
    if (!changed || !model.catalog?.focusSchedule?.activityId || model.focusMode !== "team") return;
    const { teamId, focusSchedule } = model.catalog;
    model.saving = true;
    state.status = state.error = "";
    paint();
    try {
      const response = await savePositionFocus(publicationPayload(current), teamId, focusSchedule.activityId);
      if (getModel() !== model) return;
      const saved = response?.positionFocus;
      if (!response?.ok || saved?.playerId !== target.playerId || saved?.positionId !== target.positionId) {
        throw new Error("Invalid focus response");
      }
      const key = target.playerId ? "playerFocuses" : "positionFocuses";
      const field = target.playerId ? "playerId" : "positionId";
      const others = (model.catalog[key] ?? []).filter(row => row[field] !== target[field]);
      model.catalog = { ...model.catalog, [key]: [...others, saved] };
      state.drafts.delete(target.key);
      state.status = selected.length ? "Published to the player app."
        : current.inherited ? "Position focus restored." : "Focus removed from the player app.";
    } catch (error) {
      if (getModel() !== model) return;
      state.conflict = error.status === 409;
      state.error = state.conflict ? "The focus or squad changed. Reload to review the latest version."
        : "Could not publish. Check your connection and try again.";
    } finally {
      if (getModel() === model) {
        model.saving = false;
        focusNext = "[data-gm-focus-feedback]";
        paint();
      }
    }
  }

  return { open, close, reset, render };
}
