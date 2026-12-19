import { requestWeek } from "./periodization-week-request.mjs";
import { renderDelivery } from "./periodization-delivery-view.mjs";

const key = "football-periodization-v2";
const stale = "The plan, Schedule or review changed. Refresh and check the week.";
const saved = "Review saved centrally. Refresh to see the latest week.";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function bindDeliveryReview(options, win) {
  const views = new WeakMap();
  const bridge = () => win?.footballScienceCentralState;
  const revision = () => bridge()?.getStatus?.()?.metadata?.[key]?.revision;
  function ready() {
    const state = options.getSaveState?.();
    return bridge()?.isHydrated?.() && !state?.localWritePrepared && !state?.pendingCentralSync;
  }
  function current(view) {
    return view?.scope && view.scope === options.getDeliveryScope() && view.panel.isConnected &&
      views.get(view.root) === view && !view.panel.closest("[hidden]");
  }
  function notice(view, text) {
    view.panel.innerHTML = '<p class="pwr-status" role="status"></p>';
    view.panel.firstElementChild.textContent = text;
  }
  function draw(view, selector) {
    view.panel.innerHTML = renderDelivery(view, options.escape);
    if (!selector) return;
    const control = view.panel.querySelector(selector) || view.panel.querySelector("[aria-pressed=true]");
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function checkWeek(view, data, date) {
    if (!ready() || data.revision !== revision() || !Number.isSafeInteger(data.scheduleRevision) ||
        !Array.isArray(data.days)) return notice(view, stale);
    if (!data.days.length) return notice(view, "No team training to review this week.");
    const day = data.days.find(item => item.date === date) ||
      data.days.find(item => item.ready && !item.review) || data.days[0];
    Object.assign(view, { day, days: data.days, mode: "read", revision: data.revision, scheduleRevision: data.scheduleRevision });
    draw(view, date ? "[aria-pressed=true]" : "");
  }
  async function toggle(root, trigger) {
    const panel = trigger.nextElementSibling;
    const open = panel.hidden;
    panel.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    views.delete(root);
    panel.replaceChildren();
    if (!open) return;
    const scope = options.getDeliveryScope();
    if (!scope) return root.remove();
    const start = root.closest("[data-week-focus]").dataset.weekFocus;
    const view = { scope, start, root, panel };
    views.set(root, view);
    notice(view, "Loading tactical review...");
    try {
      const token = await options.getToken();
      if (!current(view)) return;
      if (!token || !ready()) return notice(view, "Finish syncing before reviewing delivery.");
      const data = await requestWeek("periodizationDelivery", start, token);
      if (current(view)) checkWeek(view, data);
    } catch (err) {
      if (current(view)) notice(view, err.status === 403 ? "Review access denied." : "Tactical review unavailable.");
    }
  }
  async function save(view, action) {
    const { day, panel, start, scheduleRevision } = view;
    const command = { date: day.date, revision: view.revision, scheduleRevision,
      action: action === "confirmCancel" ? "cancel" : action === "undo" ? "undo" : "confirm" };
    if (command.action === "confirm") command.delivered = action === "same" ? day.plan : view.draft;
    let confirmed = false;
    view.busy = true;
    panel.inert = true;
    panel.setAttribute("aria-busy", "true");
    try {
      const token = await options.getToken();
      if (!current(view)) return;
      if (!token || !ready() || revision() !== view.revision) return notice(view, stale);
      const receipt = await requestWeek("periodizationDelivery", start, token, command);
      if (!current(view)) return;
      if (receipt.date !== day.date || !receipt.review?.at ||
        (command.action === "confirm" && !same(receipt.review.result?.delivered, command.delivered)) ||
        (command.action === "cancel" && receipt.review.result?.status !== "cancelled") ||
        (command.action === "undo" && !receipt.review.undo)) throw new Error("Invalid receipt.");
      confirmed = true;
      // The shared plan is unchanged, but its revision advanced with the private review.
      if (!ready()) return notice(view, saved);
      const hydrated = await bridge().hydrate({ fresh: true, keys: [key] });
      if (!current(view)) return;
      if (!hydrated || !ready() || revision() !== receipt.savedRevision) return notice(view, saved);
      const data = await requestWeek("periodizationDelivery", start, token);
      if (!current(view)) return;
      const latest = data.days?.find(d => d.date === day.date);
      if (data.revision !== receipt.savedRevision || latest?.history[0]?.at !== receipt.review.at ||
          !same(latest?.review?.result ?? null, receipt.review.result)) return notice(view, saved);
      panel.inert = false;
      checkWeek(view, data, day.date);
    } catch (err) {
      if (current(view)) notice(view, confirmed ? saved : err.status === 409 ? stale :
        err.status === 403 ? "Review access denied." : "Save not confirmed. Reopen and check review history.");
    } finally {
      view.busy = false;
      panel.inert = false;
      panel.removeAttribute("aria-busy");
    }
  }
  return {
    belongsToCurrentCoach(root) {
      const scope = views.get(root)?.scope;
      return Boolean(scope && scope === options.getDeliveryScope());
    },
    mount(review, start) {
      const id = "delivery-" + options.escape(start);
      review.insertAdjacentHTML("afterbegin", `<div data-delivery>
        <button type="button" data-delivery-toggle aria-expanded="false" aria-controls="${id}">
          Planned vs Delivered<i aria-hidden="true"></i>
        </button>
        <div id="${id}" data-delivery-panel hidden></div>
      </div>`);
    },
    click(target) {
      const root = target.closest("[data-delivery]");
      const button = target.closest("button");
      const view = views.get(root);
      if (!button || view?.busy) return;
      if (button.hasAttribute("data-delivery-toggle")) return toggle(root, button);
      if (!current(view)) return;
      const { deliveryDay: date, deliveryAction: action } = button.dataset;
      if (date) {
        view.day = view.days.find(d => d.date === date);
        view.mode = "read";
        return draw(view, "[aria-pressed=true]");
      }
      if (!view.day.ready) return;
      if (action === "edit") {
        const result = view.day.review?.result;
        view.draft = (result && result.status !== "cancelled" ? result.delivered : view.day.plan).slice();
        view.mode = "edit";
        return draw(view, "input, select");
      }
      if (action === "cancel" || action === "back") {
        view.mode = action === "cancel" ? "cancel" : "read";
        return draw(view, "[data-delivery-action]");
      }
      if (["same", "confirm", "confirmCancel", "undo"].includes(action)) return save(view, action);
    },
    change(field) {
      const view = views.get(field.closest("[data-delivery]"));
      if (!current(view) || view.busy || view.mode !== "edit" || !field.value) return;
      const value = field.value;
      if (field.matches("input") && !field.checked) view.draft = view.draft.filter(label => label !== value);
      else if (!view.draft.includes(value)) view.draft.push(value);
      const index = [...new Set([...view.day.plan, ...view.draft])].indexOf(value);
      draw(view, index < 0 ? "select" : `[data-delivery-choice="${index}"]`);
    },
  };
}
