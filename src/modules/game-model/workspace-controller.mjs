import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { gameModelPositions, gameModelSubPhases } from "./catalog.mjs";
import { getPositionFocusSelection, renderPositionFocusPanel } from "./position-focus-panel.mjs";
import { createSessionFocusDialog } from "./session-focus-dialog.mjs";
import { renderGameModelWorkspace, sections } from "./workspace-renderer.mjs";
import { captureDraft, draftPayload, validateDraft } from "./workspace-draft-fields.mjs";
import { createSkillControls, refreshSkillIndex, storeSkill, focusSkill } from "./workspace-skill-controls.mjs";

function initialState() {
  return {
    view: "game-model",
    subPhaseId: gameModelSubPhases[0]?.id || "",
    kind: "team-principle",
    positionId: "",
    focusMode: "team",
    focusByMode: { team: {}, gk: {} },
    focusActivityId: "",
    focusSchedule: null,
    skillFilters: {},
    showArchived: false,
    catalog: null,
    items: [],
    draft: null,
    loading: false,
    saving: false,
    conflict: null,
    draftError: "",
    error: "",
    status: "",
    catalogError: "",
    reloadAfterError: false,
  };
}

function requireResult(result, key, fallback) {
  if (result?.ok === true && result[key]) return result[key];
  const error = new Error(result?.reason || fallback);
  error.status = result?.status;
  throw error;
}

const isConflict = (error) => Number(error?.status) === 409;

function writeErrorMessage(error, fallback) {
  return [400, 403, 422].includes(Number(error?.status)) && error.message ? error.message : fallback;
}

export function createGameModelWorkspace({ root, getCatalog, saveItem, saveSkill, savePositionFocus, canEdit = () => false, positionFocusOnly = false }) {
  let model = initialState();
  let generation = 0;
  let paintedEditable = false;
  const skills = !positionFocusOnly && createSkillControls({ root, getModel: () => model, canWrite, startDraft, paint });
  const teamFocus = positionFocusOnly && createSessionFocusDialog({
    root, getModel: () => model, canWrite, savePositionFocus, selectFocusActivity, reload: load, paint,
  });

  function canWrite() {
    return model.catalog?.canEdit === true && Boolean(canEdit());
  }

  function focus(selector) {
    root.querySelector(selector)?.focus({ preventScroll: true });
  }

  function focusItem(itemId, action) {
    const item = Array.from(root.querySelectorAll("[data-gm-item-id]")).find((row) => row.dataset.gmItemId === itemId);
    const control = item?.querySelector(action) || root.querySelector("[data-gm-add]");
    control?.focus({ preventScroll: true });
  }

  function dismissItemMenu(menu) {
    menu.open = false;
    menu.querySelector("[data-gm-item-menu-trigger]")?.focus({ preventScroll: true });
  }

  function paint(focusSelector) {
    paintedEditable = canWrite();
    const view = { ...model, editable: paintedEditable };
    if (positionFocusOnly && model.focusMode === "team") {
      teamFocus.render(view);
    } else {
      if (positionFocusOnly) teamFocus.close();
      root.innerHTML = positionFocusOnly ? renderPositionFocusPanel(view) : renderGameModelWorkspace(view);
    }
    if (focusSelector) focus(focusSelector);
  }

  function resolveConflict() {
    if (!model.draft || model.conflict?.mode !== "reload") return;
    const rows = model.draft.kind === "technical-skill" ? model.skillIndex.skills : model.items;
    const latest = rows.find((item) => item.id === model.draft.id);
    if (!latest && model.draft.isNew) {
      model.conflict = null;
      model.draftError = "";
    } else if (!latest || latest.archived) {
      model.conflict = { mode: "unavailable" };
      model.draftError = "This item is no longer available. Copy any edits you want to keep before closing the form.";
    } else {
      model.conflict = { mode: "compare", latest };
      model.draftError = "This item changed while you were editing. Review the saved version before applying your edits.";
    }
  }

  async function load({ moveFocus = false, returnToSessionPicker = false } = {}) {
    if (model.loading) return;
    const current = generation;
    model.loading = true;
    model.catalogError = "";
    model.error = "";
    model.status = "";
    paint();
    try {
      const response = await getCatalog(model.focusActivityId);
      if (current !== generation) return;
      const items = requireResult(response, "items", "Game Model could not load.");
      if (!response.teamId || !Array.isArray(items)) throw new Error("Invalid Game Model response.");
      model.catalog = response;
      model.items = items;
      if (!positionFocusOnly) refreshSkillIndex(model);
      if (positionFocusOnly) {
        const activityId = response.focusSchedule.activityId ?? "";
        if (model.focusActivityId !== activityId) model.focusByMode = { team: {}, gk: {} };
        model.focusSchedule = response.focusSchedule;
        model.focusActivityId = activityId;
      }
      for (const focus of Object.values(model.focusByMode)) {
        if (focus.conflict) resetPositionFocus(focus);
      }
      model.reloadAfterError = false;
      resolveConflict();
    } catch {
      if (current !== generation) return;
      if (model.draft) {
        model.draftError = "The latest saved version could not load. Try again.";
      } else if (model.catalog) {
        model.error = "Game Model could not refresh. Try again.";
        model.reloadAfterError = true;
      } else {
        model.catalogError = "Game Model could not load. Try again.";
      }
    } finally {
      if (current === generation) {
        model.loading = false;
        const focusTarget = model.draft ? "[data-gm-draft-feedback]" : model.catalog ? "[data-gm-heading]" : "[data-gm-reload]";
        paint(moveFocus ? focusTarget : "");
        if (returnToSessionPicker) {
          const picker = root.querySelector("[data-gm-focus-activity]");
          (picker || root.querySelector(focusTarget))?.focus({ preventScroll: true });
        }
      }
    }
  }

  function render(focusMode = "team") {
    const changedMode = positionFocusOnly && model.focusMode !== focusMode;
    if (changedMode) model.focusMode = focusMode;
    if (!model.catalog && !model.loading && !model.catalogError) {
      void load();
    } else if (changedMode || !root.firstElementChild || canWrite() !== paintedEditable) {
      paint();
    }
  }

  function reset() {
    generation += 1;
    if (positionFocusOnly) teamFocus.reset();
    model = initialState();
    root.replaceChildren();
  }

  function startDraft(item) {
    if (!canWrite() || model.draft || model.saving || model.loading) return;
    if (item) {
      model.draft = { ...item, positionIds: [...(item.positionIds || [])], isNew: false };
    } else {
      const crypto = root.ownerDocument.defaultView?.crypto;
      if (!crypto?.randomUUID) {
        model.error = "Game Model cannot create an item in this browser.";
        paint();
        return;
      }
      model.draft = {
        id: crypto.randomUUID(),
        kind: model.kind,
        subPhaseId: model.subPhaseId,
        title: "",
        when: "",
        detail: "",
        positionIds: model.kind === "individual-action" && model.positionId ? [model.positionId] : [],
        archived: false,
        revision: 0,
        isNew: true,
      };
    }
    model.draftError = "";
    model.conflict = null;
    model.status = "";
    model.error = "";
    paint('[name="title"]');
  }

  function closeDraft() {
    const item = model.draft;
    if (!item || model.saving) return;
    model.draft = null;
    model.draftError = "";
    model.conflict = null;
    paint();
    if (item.kind === "technical-skill") focusSkill(root, item.id);
    else if (item.isNew) focus("[data-gm-add]");
    else focusItem(item.id, "[data-gm-edit]");
  }

  function resetPositionFocus(focus) {
    Object.assign(focus, { draft: null, status: "", error: "", conflict: false });
  }

  function selectFocusActivity(activityId) {
    if (!positionFocusOnly || model.saving || model.loading || model.focusActivityId === activityId
        || !model.focusSchedule?.activities.some(({ id }) => id === activityId)) return;
    model.focusByMode = { team: {}, gk: {} };
    model.focusActivityId = activityId;
    model.catalog = null;
    model.items = [];
    void load({ returnToSessionPicker: true });
  }

  function changePositionFocusSlot(control) {
    if (!canWrite() || model.draft || model.saving || model.loading) return;
    const selection = getPositionFocusSelection(model);
    if (!selection) return;
    const index = Number(control.dataset.gmFocusSlot);
    if (![0, 1].includes(index)) return;
    const id = control.value;
    if (id && (!selection.candidates.some((item) => item.id === id) || selection.slots[1 - index]?.id === id)) return;
    const focus = model.focusByMode[model.focusMode];
    focus.draft = selection.slots.map((item) => item?.id || "");
    focus.draft[index] = id;
    focus.status = "";
    if (!focus.conflict) focus.error = "";
    paint(`[data-gm-focus-slot="${index}"]`);
  }

  async function submitPositionFocus(event) {
    event.preventDefault();
    const focus = model.focusByMode[model.focusMode];
    if (!canWrite() || model.draft || model.saving || model.loading || focus.conflict) return;
    if (positionFocusOnly && !model.catalog?.focusSchedule?.activityId) return;
    const selection = getPositionFocusSelection(model);
    if (!selection?.changed) return;
    const current = generation;
    const { teamId } = model.catalog;
    const { position, saved, selected } = selection;
    model.saving = true;
    focus.error = "";
    focus.status = "";
    paint();
    try {
      const response = await savePositionFocus({
        positionId: position.id,
        revision: saved.revision,
        items: selected.map(({ id, revision }) => ({ id, revision })),
      }, teamId, model.catalog.focusSchedule?.activityId);
      if (current !== generation) return;
      const publication = requireResult(response, "positionFocus", "Game Model could not publish these actions.");
      if (publication.positionId !== position.id) throw new Error("Game Model returned a different position.");
      const positionFocuses = model.catalog.positionFocuses.filter(({ positionId }) => positionId !== position.id).concat(publication);
      model.catalog = { ...model.catalog, positionFocuses };
      resetPositionFocus(focus);
      focus.status = selected.length ? "Published to the player app." : "Focus removed from the player app.";
    } catch (error) {
      if (current !== generation) return;
      focus.conflict = isConflict(error);
      focus.error = focus.conflict
        ? "This selection changed. Reload the latest version before publishing."
        : writeErrorMessage(error, "The selection could not be published. Try again.");
    } finally {
      if (current === generation) {
        model.saving = false;
        paint(model.focusByMode[model.focusMode] === focus ? "[data-gm-focus-feedback]" : "");
      }
    }
  }

  async function persist(item, operation) {
    if (!canWrite() || model.saving || model.loading) return;
    const isSkill = model.draft?.kind === "technical-skill";
    const teamId = model.catalog.teamId;
    const current = generation;
    model.saving = true;
    model.reloadAfterError = false;
    model.error = "";
    model.draftError = "";
    model.status = "";
    paint();
    let succeeded = false;
    try {
      const response = await (isSkill ? saveSkill : saveItem)(item, teamId);
      if (current !== generation) return;
      const saved = requireResult(response, isSkill ? "skill" : "item", "Game Model could not save this item.");
      if (saved.id !== item.id) throw new Error("Game Model returned a different item.");
      if (isSkill) storeSkill(model, saved);
      else {
        const exists = model.items.some((entry) => entry.id === saved.id);
        model.items = exists ? model.items.map((entry) => entry.id === saved.id ? saved : entry) : [...model.items, saved];
      }
      refreshSkillIndex(model);
      model.draft = null;
      model.conflict = null;
      if (model.positionId && saved.kind === "individual-action" && !saved.positionIds?.includes(model.positionId)) {
        model.positionId = "";
      }
      const noun = isSkill ? "Skill" : item.kind === "individual-action" ? "Action" : "Principle";
      model.status = `${noun} ${operation === "archive" ? "archived" : operation === "restore" ? "restored" : "saved"}.`;
      succeeded = true;
    } catch (error) {
      if (current !== generation) return;
      if (model.draft && isConflict(error)) {
        model.conflict = { mode: "reload" };
        model.draftError = "This item changed while you were editing. Reload the latest version to compare it with your edits.";
      } else if (model.draft) {
        model.draftError = writeErrorMessage(error, "Your changes could not be saved. Try again.");
      } else {
        model.reloadAfterError = isConflict(error);
        model.error = model.reloadAfterError
          ? "This item changed. Reload the latest version and try again."
          : writeErrorMessage(error, "The item could not be updated. Try again.");
      }
    } finally {
      if (current === generation) {
        model.saving = false;
        paint();
        if (succeeded && isSkill) focusSkill(root, item.id);
        else if (succeeded && item.archived) focus("[data-gm-toggle-archived]");
        else if (succeeded) focusItem(item.id, "[data-gm-edit]");
        else if (model.draft) focus("[data-gm-draft-feedback]");
        else if (model.reloadAfterError) focus("[data-gm-reload]");
        else focusItem(item.id, "[data-gm-item-menu-trigger], [data-gm-archive]");
      }
    }
  }

  function submitDraft(event) {
    if (!event.target.matches("[data-gm-editor]")) return;
    event.preventDefault();
    if (!model.draft || !canWrite() || model.saving || model.loading || model.conflict) return;
    model.draft = captureDraft(model.draft, event.target);
    const validationError = validateDraft(model.draft);
    if (validationError) {
      model.draftError = validationError;
      paint("[data-gm-draft-feedback]");
      return;
    }
    void persist(draftPayload(model.draft), "save");
  }

  async function setArchive(item) {
    if (!canWrite() || model.draft || model.saving || model.loading) return;
    const current = generation;
    if (!item.archived) {
      const confirmed = await confirmPlatformAction({
        title: "Archive this item?",
        message: "This item will be hidden from new selections. Existing player focuses keep the linked action.",
        confirmLabel: "Archive",
        win: root.ownerDocument.defaultView,
      });
      if (!confirmed || current !== generation || model.draft) return;
    }
    await persist({ ...item, archived: !item.archived }, item.archived ? "restore" : "archive");
  }

  function selectSubPhase(id, mobile = false) {
    if (!gameModelSubPhases.some((entry) => entry.id === id) || model.draft || model.saving || model.loading) return;
    model.subPhaseId = id;
    model.showArchived = false;
    model.status = "";
    paint(mobile ? "[data-gm-subphase-select]" : "[data-gm-subphase][aria-current]");
  }

  root.addEventListener("click", (event) => {
    const openMenu = root.querySelector(".gm-item-menu[open]");
    if (openMenu && !openMenu.contains(event.target)) openMenu.open = false;
    const control = event.target.closest?.("button");
    if (!control || !root.contains(control) || model.saving) return;
    if (positionFocusOnly && control.hasAttribute("data-focus-open")) return teamFocus.open();
    if (control.hasAttribute("data-gm-reload") || control.hasAttribute("data-gm-focus-reload")) {
      void load({ moveFocus: true });
      return;
    }
    if (control.hasAttribute("data-gm-cancel")) {
      closeDraft();
      return;
    }
    if (control.hasAttribute("data-gm-accept-latest") && canWrite() && model.conflict?.latest && model.draft) {
      model.draft.revision = model.conflict.latest.revision;
      model.draft.isNew = false;
      model.conflict = null;
      model.draftError = "";
      paint('[name="title"]');
      return;
    }
    if (skills && skills.click(control)) return;
    if (model.draft || model.loading) return;
    if (control.dataset.gmView) {
      model.view = control.dataset.gmView;
      model.status = "";
      paint(model.view === "technical-skills" ? "[data-gm-heading]" : "[data-gm-view]");
      return;
    }
    const row = control.closest("[data-gm-item-id]");
    const item = row && model.items.find((entry) => entry.id === row.dataset.gmItemId);
    if (control.dataset.gmSubphase) selectSubPhase(control.dataset.gmSubphase);
    else if (sections.some((section) => section.id === control.dataset.gmSection)) {
      model.kind = control.dataset.gmSection;
      model.showArchived = false;
      model.status = "";
      paint('[data-gm-section][aria-pressed="true"]');
    } else if (control.hasAttribute("data-gm-add")) startDraft();
    else if (item && !item.archived && control.hasAttribute("data-gm-edit")) startDraft(item);
    else if (item && control.hasAttribute("data-gm-archive")) {
      if (openMenu?.contains(control)) dismissItemMenu(openMenu);
      void setArchive(item);
    } else if (control.hasAttribute("data-gm-toggle-archived")) {
      model.showArchived = !model.showArchived;
      paint("[data-gm-toggle-archived]");
    }
  });

  root.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const menu = event.target.closest?.(".gm-item-menu[open]");
    if (!menu) return;
    event.preventDefault();
    dismissItemMenu(menu);
  });

  function captureDraftFields(event) {
    const form = event.target.closest?.("[data-gm-editor]");
    if (form && model.draft && !model.saving) model.draft = captureDraft(model.draft, form);
    return skills && skills.filter(event.target);
  }

  root.addEventListener("input", captureDraftFields);

  root.addEventListener("change", (event) => {
    if (captureDraftFields(event)) return;
    if (event.target.matches("[data-gm-subphase-select]")) {
      selectSubPhase(event.target.value, true);
    } else if (event.target.matches("[data-gm-focus-activity]")) {
      selectFocusActivity(event.target.value);
    } else if (event.target.matches("[data-gm-focus-slot]")) {
      changePositionFocusSlot(event.target);
    } else if (event.target.matches("[data-gm-position-filter]") && model.focusMode !== "gk" && !model.draft && !model.saving && !model.loading) {
      const id = event.target.value;
      const positionId = gameModelPositions.some((entry) => entry.id === id) ? id : "";
      model.positionId = positionId;
      model.showArchived = false;
      resetPositionFocus(model.focusByMode.team);
      paint("[data-gm-position-filter]");
    }
  });

  root.addEventListener("submit", (event) => {
    if (event.target.matches("[data-gm-position-focus]")) void submitPositionFocus(event);
    else submitDraft(event);
  });
  return { render, reset };
}
