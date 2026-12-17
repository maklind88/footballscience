import { previousPlans } from "./periodization-reuse.mjs";

const key = "football-periodization-v2";
const dateLabel = (date, year = false) => new Date(date + "T12:00:00")
  .toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
const labels = { matchPhases: "Match Phases", subPhases: "Sub Phases", teamPrinciples: "Team Principles",
  miniGamePrinciples: "Mini-Game Principles" };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cancelButton = '<button type="button" data-reuse-cancel>Cancel</button>';

function picker(view, escape) {
  const { date, target, plans, index } = view;
  if (!plans.length) return '<p role="status">No previous training plans fit the empty fields on this day.</p>' + cancelButton;
  const sources = plans.map(({ from, source }, i) => {
    const summary = source.subPhases?.[0] || source.matchPhases?.[0] || source.gkFocus || source.pitchSize;
    const title = [dateLabel(from, true), source.matchDay?.replace("Match Day ", "MD"), summary].filter(Boolean).join(" / ");
    return `<option value="${i}"${i === index ? " selected" : ""}>${escape(title)}</option>`;
  });
  const rows = plans[index].options.map(({ id, label, fields }) => {
    const details = Object.entries(fields).map(([field, value]) => {
      const text = Array.isArray(value) ? labels[field] + ": " + value.join(", ") : value;
      return `<small>${escape(text)}</small>`;
    }).join("");
    return `<label class="pr-choice"><input type="checkbox" value="${id}"${id === "focus" ? " checked" : ""}>
      <span><strong>${label}</strong>${details}</span></label>`;
  });
  const protectedValues = [["Physical Load", target.physicalLoad], ["Pitch Size", target.pitchSize],
    ["Nutrition Plan", target.nutritionPlan]].filter(([, v]) => v).map(([k, v]) => escape(k + ": " + v));
  return `<h3>Reuse plan${target.matchDay ? " / " + escape(target.matchDay) : ""}</h3><label>Previous training
    <select data-reuse-source>${sources.join("")}</select></label>
    ${rows.join("")}
    <div class="pr-keep"><strong>Keep all existing values</strong>
      ${protectedValues.length ? "<small>" + protectedValues.join(" &middot; ") + "</small>" : ""}</div>
    <div class="pr-actions"><small role="status"></small>${cancelButton}
      <button type="button" data-reuse-apply>Apply to ${dateLabel(date)}</button></div>`;
}

async function submit(date, token, body) {
  const response = await fetch("/api/app-state?periodizationReuse=" + encodeURIComponent(date), {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(18000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok || result.date !== date || result.savedRevision !== body.revision + 1 ||
      !result.fields || !Object.keys(result.fields).length) throw Object.assign(new Error(), { status: response.status });
  return result;
}

export function bindPlanReuse(board, options) {
  const { win, getState, getDay, getScope, getToken, canEdit, escape } = options;
  const bridge = () => win?.footballScienceCentralState;
  const revision = () => bridge()?.getStatus?.()?.metadata?.[key]?.revision;
  let active, busy = false;
  const current = view => view && view === active && view.panel.isConnected && view.scope === getScope() &&
    view.date === getState()?.selectedDate && canEdit();

  function cancel() {
    const view = active;
    if (busy || !view?.panel.isConnected) return false;
    active = null;
    view.panel.replaceChildren();
    view.panel.hidden = true;
    view.panel.classList.remove("pr-receipt");
    view.trigger.setAttribute("aria-expanded", "false");
    view.trigger.focus({ preventScroll: true });
    return true;
  }

  function present(view, html, focus) {
    view.panel.hidden = false;
    view.panel.innerHTML = html;
    view.panel.classList.toggle("pr-receipt", Boolean(view.receipt));
    view.trigger.setAttribute("aria-expanded", String(!view.receipt));
    if (focus) view.panel.querySelector(focus)?.focus({ preventScroll: true });
  }

  function notice(view, message) {
    view.receipt = null;
    present(view, '<p role="status">' + escape(message) + '</p><button type="button" data-reuse-cancel>Back to day</button>',
      "[data-reuse-cancel]");
  }

  function update(view) {
    const apply = view.panel.querySelector("[data-reuse-apply]");
    if (!apply) return;
    const boxes = [...view.panel.querySelectorAll('input[type="checkbox"]')];
    const selected = boxes.filter(input => input.checked).length;
    apply.disabled = !selected;
    view.panel.querySelector('[role="status"]').textContent = selected + " of " + boxes.length + " selected";
  }

  function choose(view, index = 0) {
    view.index = index;
    present(view, picker(view, escape), "[data-reuse-source], [data-reuse-cancel]");
    update(view);
  }

  function open(trigger) {
    if (busy || trigger.hidden || !canEdit() || trigger.dataset.periodizationReuse !== getState()?.selectedDate) return;
    if (active?.trigger === trigger && !active.receipt) return cancel();
    const date = getState().selectedDate;
    const view = active = { trigger, panel: board.querySelector("#periodizationReuse"), date, scope: getScope(),
      target: getDay(date), revision: revision(), plans: previousPlans(getState(), getDay) };
    choose(view);
  }

  function pending() {
    const state = options.getSaveState?.();
    return state?.localWritePrepared || state?.pendingCentralSync || !bridge()?.isHydrated?.();
  }

  function changed(view) {
    if (revision() !== view.revision || !equal(getDay(view.date), view.target)) return true;
    if (!view.receipt) {
      const { from, source } = view.plans[view.index];
      if (!equal(getDay(from), source)) return true;
    }
    const draft = options.textDraftStore.restore({ recordId: view.date, field: "gkFocus" }, view.target.gkFocus);
    return ["conflict", "restore"].includes(draft.status);
  }

  async function save(view, undo) {
    if (!current(view) || busy || Boolean(view.receipt) !== undo) return;
    const body = { revision: view.revision };
    if (undo) body.undo = true;
    else {
      const plan = view.plans[view.index];
      const selected = [...view.panel.querySelectorAll("input:checked")].map(input => input.value);
      body.from = plan.from;
      body.choices = plan.options.filter(o => selected.includes(o.id)).map(({ id, fields }) => ({ id, fields }));
      if (!body.choices.length) return;
    }
    const panel = view.panel.parentElement;
    busy = true;
    panel.inert = true;
    let saved = false;
    try {
      const token = await getToken();
      if (!current(view)) return;
      if (!token || !view.scope || pending() || !Number.isSafeInteger(view.revision)) {
        return notice(view, "Finish syncing your changes before reusing a plan.");
      }
      if (changed(view)) return notice(view, "The plan changed or a draft is open. Review the day first.");
      present(view, '<p role="status">Saving changes...</p>');
      const receipt = await submit(view.date, token, body);
      saved = true;
      if (getScope() !== view.scope) return;
      if (current(view)) options.onSaved();
      const hydrated = await bridge().hydrate({ fresh: true, keys: [key] });
      if (!current(view)) return;
      if (!hydrated || pending() || !(revision() >= receipt.savedRevision)) {
        return notice(view, "Saved centrally. Refresh the day before editing again.");
      }
      const state = options.readState();
      if (state?.selectedDate !== view.date ||
        !Object.entries(receipt.fields).every(([k, v]) => equal(state.days?.[view.date]?.[k], v))) {
        return notice(view, "Saved centrally. Refresh to review the latest plan.");
      }
      options.setState(state);
      options.render();
      view.trigger = board.querySelector("[data-periodization-reuse]");
      view.panel = board.querySelector("#periodizationReuse");
      if (!view.panel || !current(view)) return;
      view.target = getDay(view.date);
      view.revision = receipt.savedRevision;
      view.receipt = receipt;
      const text = undo ? "Plan reuse undone." : "Plan updated from " + dateLabel(body.from, true);
      const action = !undo && revision() === view.revision ? '<button type="button" data-reuse-undo>Undo</button>' : "";
      present(view, '<span role="status">' + text + '</span>' + action, "[data-reuse-undo]");
      if (!action) view.trigger.focus({ preventScroll: true });
    } catch (error) {
      if (current(view)) notice(view, saved ? "Saved centrally. Refresh to review the plan." :
        error.status === 409 ? "The plan changed. Refresh and check your selection." :
        error.status === 403 ? "Plan reuse access denied." : "Save not confirmed. Check Change History before trying again.");
    } finally {
      busy = false;
      panel.inert = false;
      if (current(view)) view.panel.querySelector("[data-reuse-cancel]")?.focus({ preventScroll: true });
    }
  }

  win?.addEventListener?.("platform:user-change", () => {
    if (active && active.scope !== getScope()) {
      active.panel.replaceChildren();
      active.panel.hidden = true;
      active = null;
    }
  });
  return {
    cancel,
    dismissReceipt() {
      if (!active?.receipt) return;
      active.panel.hidden = true;
      active.panel.replaceChildren();
      active = null;
    },
    change({ target }) {
      if (!current(active) || busy) return;
      if (target.matches("[data-reuse-source]")) return choose(active, Number(target.value));
      update(active);
    },
    click({ target }) {
      const button = target.closest?.("button");
      if (!button || busy) return;
      if (button.matches("[data-periodization-reuse]")) return open(button);
      if (button.matches("[data-reuse-cancel]")) return cancel();
      if (button.matches("[data-reuse-apply], [data-reuse-undo]")) return save(active, button.matches("[data-reuse-undo]"));
    },
  };
}
