import { goalkeeperPlanLimits, normalizeGoalkeeperPlan } from "./session-goalkeeper-plan.mjs";
import { refreshGoalkeeperEditorOverview } from "./session-goalkeeper-plan-renderer.mjs";

const defaultTitle = "New GK exercise";
const titleSelector = '[data-session-gk-field="title"]';
const drillFields = ["title", "minutes", "objective", "setup", "equipment"];

export function bindSessionGoalkeeperPlan({
  workspace,
  getSession,
  ensureSession,
  canEdit,
  write,
  render,
  confirm,
  createId,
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
    if (JSON.stringify(normalizeGoalkeeperPlan(view.goalkeeperPlan)) === JSON.stringify(plan)) return true;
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

  function addDrill() {
    if (!canEdit()) return;
    const session = getSession();
    const plan = normalizeGoalkeeperPlan(session.goalkeeperPlan);
    if (plan.blocks.length >= goalkeeperPlanLimits.blocks) {
      showToast("This GK plan has reached its exercise limit.", "warning");
      return;
    }
    const drill = { id: createId(), title: defaultTitle, minutes: 10, setup: "", equipment: "" };
    if (!savePlan({ ...plan, blocks: [...plan.blocks, drill] })) return;
    selection = { date: session.date, id: drill.id };
    renderAndFocus(titleSelector);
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
        if (field === "objective" && !input.value && !Object.hasOwn(drill, field)) continue;
        next[field] = input.value.slice(0, goalkeeperPlanLimits.text);
      }
    }
    return savePlan({ ...plan, blocks: plan.blocks.map((block) => block.id === id ? next : block) });
  }

  function handleClick(event) {
    const modeButton = event.target.closest?.("[data-session-training-mode]");
    if (modeButton) {
      switchMode(modeButton.dataset.sessionTrainingMode);
      return;
    }
    if (mode !== "gk") return;
    if (event.target.closest?.("[data-session-gk-add]")) {
      addDrill();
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
    if (event.target.matches?.(titleSelector)) resizeTextarea(event.target);
  }

  function handleKeydown(event) {
    if (event.key !== "Enter" || event.isComposing || !event.target.matches?.(titleSelector)) return;
    event.preventDefault();
    event.target.form?.requestSubmit();
  }

  function handleChange(event) {
    if (mode !== "gk") return;
    const input = event.target;
    if (input.matches?.("[data-session-gk-join]")) {
      const session = getSession();
      if (!editedSession(input.dataset.sessionGkDate) ||
          (input.value && !session.blocks.some((block) => block.id === input.value))) return;
      const plan = normalizeGoalkeeperPlan(session.goalkeeperPlan);
      if (!savePlan({ ...plan, joinBlockId: input.value })) input.value = plan.joinBlockId;
      refreshGoalkeeperEditorOverview(workspace, getSession());
      return;
    }
    if (!input.matches?.("[data-session-gk-field]")) return;
    const form = input.closest("[data-session-gk-form]");
    if (form && saveDrillFields(form, [input])) refreshGoalkeeperEditorOverview(workspace, getSession());
  }

  function handleSubmit(event) {
    const form = event.target;
    if (!form.matches?.("[data-session-gk-form]")) return;
    event.preventDefault();
    if (saveDrillFields(form, form.querySelectorAll("[data-session-gk-field]"))) {
      refreshGoalkeeperEditorOverview(workspace, getSession());
    }
  }

  workspace?.addEventListener("click", handleClick);
  workspace?.addEventListener("input", handleInput);
  workspace?.addEventListener("keydown", handleKeydown);
  workspace?.addEventListener("change", handleChange);
  workspace?.addEventListener("submit", handleSubmit);
  return { getMode: () => mode, selectedBlockId };
}
