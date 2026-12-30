import { goalkeeperPlanLimits, normalizeGoalkeeperPlan } from "./session-goalkeeper-plan.mjs";
import { refreshGoalkeeperEditorOverview } from "./session-goalkeeper-plan-renderer.mjs";
import { openGoalkeeperDesign } from "./session-goalkeeper-design.mjs";
import { sameSessionValue } from "./session-save-protocol.mjs";
import { goalkeeperExerciseFields, previousGoalkeeperFocus, updateGoalkeeperChoices } from "./session-goalkeeper-exercise-fields.mjs";

const defaultTitle = "New GK exercise";
const titleSelector = '[data-session-gk-field="title"]';
const drillFields = ["title", "minutes", ...goalkeeperExerciseFields.filter((field) => field.rows).map(({ key }) => key)];
const choiceSelector = "[data-session-gk-multiselect]";

function replacementDrill(original, template) {
  const [next] = normalizeGoalkeeperPlan({ blocks: [{ ...template, id: original.id }] }).blocks;
  // The journal preserves omitted keys from older editors. Clear fields absent in this template explicitly.
  for (const { key, choices } of goalkeeperExerciseFields) {
    if (Object.hasOwn(original, key) && !Object.hasOwn(next, key)) next[key] = choices ? [] : "";
  }
  if (original.diagram && !next.diagram) next.diagram = { pitch: "box", marks: [] };
  return next;
}

export function bindSessionGoalkeeperPlan({
  workspace,
  getSession,
  getGoalkeeperAvailability,
  ensureSession,
  canEdit,
  write,
  render,
  confirm,
  createId,
  library,
  showToast,
  closeTeamMenus,
  resizeTextarea = () => {},
}) {
  let mode = "team";
  let selection = null;

  const selectedBlockId = (session) => selection?.date === session.date ? selection.id : "";
  const editedSession = (date) => mode === "gk" && canEdit() && getSession().date === date;

  function savePlan(plan) {
    const view = getSession();
    if (sameSessionValue(normalizeGoalkeeperPlan(view.goalkeeperPlan), plan)) return true;
    const session = ensureSession();
    const previousPlan = session.goalkeeperPlan;
    session.goalkeeperPlan = plan;
    if (write()) return true;
    const current = getSession();
    if (current.date === session.date) {
      if (previousPlan) current.goalkeeperPlan = previousPlan;
      else delete current.goalkeeperPlan;
    }
    showToast("GK plan could not be saved. Keep this page open and try again.", "warning");
    return false;
  }

  function renderAndFocus(selector) {
    render();
    workspace.querySelector(selector)?.focus({ preventScroll: true });
  }

  function switchMode(nextMode) {
    if (nextMode === mode || !["team", "gk"].includes(nextMode)) return;
    mode = nextMode;
    closeTeamMenus();
    renderAndFocus(`[data-session-training-mode="${mode}"]`);
  }

  function addDrill(template) {
    if (mode !== "gk" || !canEdit()) return false;
    const session = getSession();
    const plan = normalizeGoalkeeperPlan(session.goalkeeperPlan);
    if (plan.blocks.length >= goalkeeperPlanLimits.blocks) {
      showToast("This GK plan has reached its exercise limit.", "warning");
      return false;
    }
    const [drill] = normalizeGoalkeeperPlan({
      blocks: [{ ...(template || { title: defaultTitle, minutes: 10 }), id: createId() }],
    }).blocks;
    if (!drill || !savePlan({ ...plan, blocks: [...plan.blocks, drill] })) return false;
    closeTeamMenus();
    selection = { date: session.date, id: drill.id };
    renderAndFocus(titleSelector);
    return true;
  }

  function openLibrary() {
    const { date } = getSession();
    if (!editedSession(date)) return;
    closeTeamMenus();
    renderAndFocus("[data-session-gk-add]");
    library.open((template) => editedSession(date) && addDrill(template));
  }

  function loadIntoDrill(form) {
    const { sessionGkDate: date, sessionGkId: id } = form.dataset;
    if (!editedSession(date)) return;
    const original = normalizeGoalkeeperPlan(getSession().goalkeeperPlan).blocks.find((block) => block.id === id);
    if (!original) return;
    const hasContent = original.title !== defaultTitle || original.minutes !== 10 || original.diagram ||
      goalkeeperExerciseFields.some(({ key }) => original[key]?.length);
    library.open((template) => {
      if (!editedSession(date) || workspace.querySelector("[data-session-gk-form]")?.dataset.sessionGkId !== id) return false;
      const latest = normalizeGoalkeeperPlan(getSession().goalkeeperPlan);
      const index = latest.blocks.findIndex((block) => block.id === id);
      if (index < 0 || !sameSessionValue(original, latest.blocks[index])) return false;
      latest.blocks[index] = replacementDrill(original, template);
      if (!savePlan(latest)) return false;
      selection = { date, id };
      renderAndFocus(titleSelector);
      return true;
    }, { replaceTitle: hasContent ? original.title || "GK exercise" : "" });
  }

  async function removeDrill(id) {
    const session = getSession();
    if (!editedSession(session.date)) return;
    const blocks = normalizeGoalkeeperPlan(session.goalkeeperPlan).blocks;
    const drill = blocks.find((block) => block.id === id);
    if (!drill || !await confirm({
      title: "Delete GK exercise?",
      message: `Remove "${drill.title}" from this GK plan?`,
      confirmLabel: "Delete",
      tone: "danger",
    })) return;
    if (!editedSession(session.date)) return;
    const latest = normalizeGoalkeeperPlan(getSession().goalkeeperPlan);
    if (!latest.blocks.some((block) => block.id === id)) return;
    const remaining = latest.blocks.filter((block) => block.id !== id);
    if (!savePlan({ ...latest, blocks: remaining })) return;
    if (selectedBlockId(session) === id) selection = null;
    renderAndFocus(remaining.length ? '[data-session-gk-block][aria-pressed="true"]' : "[data-session-gk-add]");
  }

  function moveDrill(id, direction) {
    if (!canEdit() || ![-1, 1].includes(direction)) return;
    const session = getSession();
    const plan = normalizeGoalkeeperPlan(session.goalkeeperPlan);
    const from = plan.blocks.findIndex((block) => block.id === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= plan.blocks.length) return;
    const blocks = [...plan.blocks];
    [blocks[from], blocks[to]] = [blocks[to], blocks[from]];
    if (!savePlan({ ...plan, blocks })) return;
    selection = { date: session.date, id };
    renderAndFocus('[data-session-gk-block][aria-pressed="true"]');
  }

  function saveDrillFields(form, inputs) {
    const { sessionGkDate: date, sessionGkId: id } = form.dataset;
    if (!editedSession(date)) return false;
    const plan = normalizeGoalkeeperPlan(getSession().goalkeeperPlan);
    const drill = plan.blocks.find((block) => block.id === id);
    if (!drill) return false;
    const next = { ...drill };
    for (const input of inputs) {
      const field = input.dataset.sessionGkField;
      if (!drillFields.includes(field) || input.validity?.valid === false) continue;
      if (field === "minutes") {
        const minutes = Number(input.value);
        if (Number.isInteger(minutes) && minutes >= 0 && minutes <= goalkeeperPlanLimits.minutes) next.minutes = minutes;
      } else if (field === "title") {
        next.title = input.value.trim().slice(0, goalkeeperPlanLimits.title) || defaultTitle;
      } else {
        if (!input.value && !Object.hasOwn(drill, field)) continue;
        next[field] = input.value.slice(0, goalkeeperPlanLimits.text);
      }
    }
    return savePlan({ ...plan, blocks: plan.blocks.map((block) => block.id === id ? next : block) });
  }

  function saveChoices(menu, clear = false) {
    const { sessionGkDate: date, sessionGkId: id } = menu.closest("[data-session-gk-form]").dataset;
    if (!editedSession(date)) return;
    const plan = normalizeGoalkeeperPlan(getSession().goalkeeperPlan);
    const drill = plan.blocks.find((block) => block.id === id);
    if (!drill) return;
    updateGoalkeeperChoices(menu, (key, values) => {
      const previous = drill[key] || [];
      if (sameSessionValue(previous, values)) return previous;
      drill[key] = values;
      return savePlan(plan) ? values : previous;
    }, clear);
  }

  function editDesign(button) {
    const { sessionGkDate: date, sessionGkDesign, sessionGkPreview } = button.dataset;
    const id = sessionGkPreview ?? sessionGkDesign;
    const session = getSession();
    if (session.date !== date) return;
    const block = normalizeGoalkeeperPlan(session.goalkeeperPlan).blocks.find((item) => item.id === id);
    if (!block) return;
    openGoalkeeperDesign({
      block,
      editable: sessionGkPreview === undefined && canEdit(),
      onSave(diagram) {
        if (!editedSession(date)) return "This session can no longer be edited.";
        const current = normalizeGoalkeeperPlan(getSession().goalkeeperPlan);
        const drill = current.blocks.find((item) => item.id === id);
        if (!drill || !sameSessionValue(drill.diagram, block.diagram)) {
          return "This exercise changed elsewhere. Reopen the diagram to see the latest version.";
        }
        drill.diagram = diagram;
        if (!savePlan(current)) return "Diagram could not be saved. Please try again.";
        renderAndFocus("[data-session-gk-design]");
        return "";
      },
    });
  }

  function applyPreviousFocus(form) {
    const { sessionGkDate: date, sessionGkId: id } = form.dataset;
    if (!editedSession(date)) return;
    const plan = normalizeGoalkeeperPlan(getSession().goalkeeperPlan);
    const drill = plan.blocks.find((block) => block.id === id);
    if (!drill) return;
    Object.assign(drill, previousGoalkeeperFocus(plan, drill));
    if (savePlan(plan)) renderAndFocus("[data-session-gk-multiselect] summary");
  }

  function saveSessionNotes(input) {
    if (!editedSession(input.dataset.sessionGkDate)) return;
    const plan = normalizeGoalkeeperPlan(getSession().goalkeeperPlan);
    if (input.value === (plan.postSessionNotes ?? "")) return;
    plan.postSessionNotes = input.value.slice(0, goalkeeperPlanLimits.text);
    if (!savePlan(plan)) {
      input.setAttribute("aria-invalid", "true");
      input.focus({ preventScroll: true });
      return;
    }
    input.removeAttribute("aria-invalid");
    workspace.querySelector("[data-session-gk-note-status]").textContent =
      input.value.trim() ? "View session reflections" : "Reflect on the goalkeeper session";
  }

  function handleClick(event) {
    const modeButton = event.target.closest?.("[data-session-training-mode]");
    if (modeButton) {
      switchMode(modeButton.dataset.sessionTrainingMode);
      return;
    }
    if (mode !== "gk") return;
    const previous = event.target.closest?.("[data-session-gk-use-previous]");
    if (previous) {
      applyPreviousFocus(previous.form);
      return;
    }
    const load = event.target.closest?.("[data-session-gk-load]");
    if (load) {
      loadIntoDrill(load.form);
      return;
    }
    const clear = event.target.closest?.("[data-session-gk-clear]");
    if (clear) {
      saveChoices(clear.closest(choiceSelector), true);
      return;
    }
    const design = event.target.closest?.("[data-session-gk-design], [data-session-gk-preview]");
    if (design) {
      editDesign(design);
      return;
    }
    if (event.target.closest?.("[data-session-gk-new]")) {
      addDrill();
      return;
    }
    if (event.target.closest?.("[data-session-gk-library]")) {
      openLibrary();
      return;
    }
    const move = event.target.closest?.("[data-session-gk-move]");
    if (move) {
      moveDrill(move.dataset.sessionGkMove, Number(move.dataset.sessionGkDirection));
      return;
    }
    const remove = event.target.closest?.("[data-session-gk-remove]");
    if (remove) {
      void removeDrill(remove.dataset.sessionGkRemove);
      return;
    }
    const select = event.target.closest?.("[data-session-gk-block]");
    if (!select) return;
    const session = getSession();
    const id = select.dataset.sessionGkBlock;
    if (!normalizeGoalkeeperPlan(session.goalkeeperPlan).blocks.some((block) => block.id === id)) return;
    selection = { date: session.date, id };
    renderAndFocus('[data-session-gk-block][aria-pressed="true"]');
  }

  function handleInput(event) {
    if (event.target.matches?.("textarea[data-session-gk-field]")) resizeTextarea(event.target);
  }

  function handleKeydown(event) {
    const menu = event.target.closest?.(choiceSelector);
    if (event.key === "Escape" && menu?.open) {
      event.preventDefault();
      menu.open = false;
      menu.querySelector("summary").focus();
      return;
    }
    if (event.key !== "Enter" || event.isComposing ||
        !event.target.matches?.(`${titleSelector}, [data-session-gk-field="minutes"]`)) return;
    event.preventDefault();
    event.target.form?.requestSubmit();
  }

  function refreshOverview() {
    const session = getSession();
    refreshGoalkeeperEditorOverview(workspace, session, getGoalkeeperAvailability(session));
  }

  function handleChange(event) {
    if (mode !== "gk") return;
    const input = event.target;
    const menu = input.closest?.(choiceSelector);
    if (menu) {
      saveChoices(menu);
      return;
    }
    if (input.matches?.('[data-session-gk-plan-field="postSessionNotes"]')) {
      saveSessionNotes(input);
      return;
    }
    if (!input.matches?.("[data-session-gk-field]")) return;
    const form = input.closest("[data-session-gk-form]");
    if (form && saveDrillFields(form, [input])) refreshOverview();
  }

  function handleSubmit(event) {
    const form = event.target;
    if (!form.matches?.("[data-session-gk-form]")) return;
    event.preventDefault();
    if (!saveDrillFields(form, form.querySelectorAll("[data-session-gk-field]"))) return;
    refreshOverview();
    // Enter confirms the fields in the plan. Only an explicit save creates a reusable template.
    if (!event.submitter) return;
    const drill = getSession().goalkeeperPlan?.blocks.find((item) => item.id === form.dataset.sessionGkId);
    if (drill) void library.save(drill, event.submitter);
  }

  function closeOutsideChoices(event) {
    if (mode !== "gk") return;
    const open = workspace.querySelector(`${choiceSelector}[open]`);
    if (open && !open.contains(event.target)) open.open = false;
  }
  workspace?.ownerDocument?.addEventListener("pointerdown", closeOutsideChoices);
  workspace?.ownerDocument?.addEventListener("focusin", closeOutsideChoices);
  workspace?.addEventListener("click", handleClick);
  workspace?.addEventListener("input", handleInput);
  workspace?.addEventListener("keydown", handleKeydown);
  workspace?.addEventListener("change", handleChange);
  workspace?.addEventListener("submit", handleSubmit);
  function restoreView(session, view) {
    if (view.mode !== "gk") return;
    mode = "gk";
    if (session?.goalkeeperPlan?.blocks?.some(block => block.id === view.gkId)) {
      selection = { date: session.date, id: view.gkId };
    }
  }
  return { getMode: () => mode, selectedBlockId, restoreView };
}
