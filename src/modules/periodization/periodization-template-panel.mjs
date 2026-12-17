import { captureSlots, templateGroups, templateFields, weekPatches } from "./periodization-templates.mjs";

const key = "football-periodization-v2";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const label = date => new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", day: "numeric" });
const cancel = '<button type="button" data-wt="cancel">Cancel</button>';
const applyButton = '<button type="button" data-wt="apply" disabled>Apply</button>';

function previewDay(day, fields, saving, escape) {
  const changed = Object.keys(fields).length > 0;
  const existing = saving || !day.eligible ? [] : Object.entries(day.fields).filter(([, value]) => value?.length);
  const details = ([field, value]) => '<div><small>' + templateFields[field] + '</small>' +
    escape(Array.isArray(value) ? value.join(", ") : value) + '</div>';
  const status = day.eligible ? (changed ? (saving ? "Included" : "Add") : "No changes") :
    day.activity === "Training" ? "Skipped" : "";
  return `<li><strong>${label(day.date)}</strong>
    <span>${escape(day.activity || "Not set")}${day.eligible ? " / MD" + day.md : ""}</span>
    ${changed ? '<div class="wt-add"><b>' + status + '</b>' + Object.entries(fields).map(details).join("") + '</div>' :
      status ? "<small>" + status + "</small>" : ""}
    ${existing.length ? '<div class="wt-keep"><b>Keep</b>' + existing.map(details).join("") + '</div>' : ""}
  </li>`;
}

function preview(view, escape) {
  const { panel, days, saving, templates, index } = view;
  const groups = [...panel.querySelectorAll("input:checked")].map(el => el.value);
  const slots = saving ? captureSlots(days) : templates[index].slots;
  const patches = saving ? {} : weekPatches(days, slots, groups);
  const count = Object.keys(saving ? slots : patches).length;
  panel.querySelector("ol").innerHTML = days.map(day =>
    previewDay(day, (saving ? slots[day.offset] : patches[day.date]) || {}, saving, escape)).join("");
  const action = panel.querySelector(".wt-actions button:last-child");
  action.disabled = !count || (saving && !panel.querySelector("input").value.trim());
  const total = count + (count === 1 ? " day" : " days");
  action.textContent = saving ? "Save template" : count ? "Apply to " + total : "Apply";
  panel.querySelector('[role="status"]').textContent = saving
    ? (count ? total + " in this template" : "No eligible training fields to save.")
    : count ? "Only empty fields will change." : "No matching empty fields.";
  view.selection = { groups, patches };
}

function picker(view, escape) {
  const { templates, index, saving } = view;
  const sources = templates.map((t, i) => `<option value="${i}"${i === index ? " selected" : ""}>${escape(t.name)}</option>`);
  const groups = Object.entries(templateGroups).map(([id, name]) =>
    `<label><input type="checkbox" value="${id}"${id === "focus" ? " checked" : ""}>${name}</label>`);
  return `<div class="wt-toolbar"><h3>Microcycle templates</h3>
    ${saving ? '<label>Template name<input type="text" maxlength="60" autocomplete="off"></label>' :
      `<label>My templates<select>${sources.join("")}</select></label>
      <button type="button" data-wt="new">Save as template</button>
      <button type="button" data-wt="remove">Delete</button>`}
    </div>
    ${saving ? "" : '<div class="wt-groups">' + groups.join("") + '</div>'}
    <ol aria-label="Week preview"></ol>
    <div class="wt-actions"><span role="status"></span>${cancel}
      ${saving ? '<button type="button" data-wt="save" disabled>Save template</button>' : applyButton}</div>`;
}

async function request(start, token, body) {
  const response = await fetch("/api/app-state?periodizationTemplates=" + start, {
    method: body ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(18000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok || data.start !== start || (body && data.savedRevision !== body.revision + 1)) {
    throw Object.assign(new Error(), { status: response.status, reason: data?.reason });
  }
  return data;
}

export function bindWeekTemplates(board, options) {
  const { win, getScope, canEdit, getToken, escape, getDay } = options;
  const bridge = () => win?.footballScienceCentralState;
  const revision = () => bridge()?.getStatus?.()?.metadata?.[key]?.revision;
  let active, busy = false;
  const current = view => view && view === active && view.panel.isConnected && view.scope === getScope() && canEdit();
  function pending() {
    const state = options.getSaveState?.();
    return state?.localWritePrepared || state?.pendingCentralSync || !bridge()?.isHydrated?.();
  }

  function close(focus = true) {
    if (!active) return;
    active.panel.hidden = true;
    active.panel.replaceChildren();
    active.trigger.setAttribute("aria-expanded", "false");
    if (focus) active.trigger.focus({ preventScroll: true });
    active = null;
  }

  function show(view, html, selector, isPicker = false) {
    view.panel.innerHTML = html;
    view.panel.hidden = false;
    view.panel.classList.toggle("wt-preview", isPicker);
    view.trigger.setAttribute("aria-expanded", "true");
    if (selector) view.panel.querySelector(selector)?.focus({ preventScroll: true });
  }

  function notice(view, text, undo = false) {
    show(view, '<div class="wt-actions"><span role="status">' + escape(text) + '</span>' +
      (undo ? '<button type="button" data-wt="undo">Undo</button>' : "") +
      '<button type="button" data-wt="cancel">Close</button></div>', "button");
  }

  function choose(view, saving) {
    view.saving = saving;
    show(view, picker(view, escape), "select, input", true);
    preview(view, escape);
  }

  function localConflict(view, action) {
    if (action === "delete") return false;
    if (action === "undo") return Object.entries(view.applied).some(([date, changes]) =>
      Object.entries(changes).some(([field, value]) => !same(getDay(date)[field], value)));
    return view.days.some(({ date, eligible, fields }) => {
      if (!eligible || (action === "apply" && !view.selection.patches[date])) return false;
      const currentDay = getDay(date);
      return Object.entries(fields).some(([field, value]) => !same(currentDay[field], value));
    });
  }

  async function open(trigger, week) {
    const start = week.dataset.periodizationWeekStart;
    const view = active = { trigger, start, scope: getScope(), panel: week.querySelector(".periodization-templates"), index: 0 };
    show(view, '<span role="status">Loading templates...</span>');
    try {
      const token = await getToken();
      if (!current(view)) return;
      if (!token || !view.scope || pending()) return notice(view, "Finish syncing before opening templates.");
      const data = await request(start, token);
      if (!current(view)) return;
      if (data.reason) return notice(view, data.reason);
      if (data.revision !== revision() || pending()) return notice(view, "Refresh to load the current plan.");
      Object.assign(view, data);
      choose(view, !view.templates.length);
    } catch (err) {
      if (current(view)) notice(view, err.status === 403 ? "Template access denied." : "Templates unavailable. Refresh and try again.");
    }
  }

  async function save(view, action) {
    const { start, panel, selection, templates, index } = view;
    const body = { action, revision: view.revision, scheduleRevision: view.scheduleRevision };
    if (action === "save") body.name = panel.querySelector("input").value.trim();
    if (action === "apply" || action === "delete") body.id = templates[index].id;
    if (action === "apply") body.groups = selection.groups;
    let saved = false;
    busy = true;
    const week = view.trigger.closest("[data-periodization-week-start]");
    week.inert = true;
    try {
      const token = await getToken();
      if (!current(view)) return;
      if (!token || !view.scope || pending() || view.revision !== revision() || localConflict(view, action)) {
        return notice(view, "Refresh and review the week before saving.");
      }
      const receipt = await request(start, token, body);
      saved = true;
      if (view.scope !== getScope()) return;
      options.onSaved();
      const synced = await bridge().hydrate({ fresh: true, keys: [key] });
      if (!current(view)) return;
      const state = options.readState();
      if (!synced || pending() || revision() !== receipt.savedRevision ||
          (action === "apply" && !same(selection.patches, receipt.patches)) ||
          !Object.entries(receipt.patches || {}).every(([date, fields]) =>
            Object.entries(fields).every(([field, value]) => same(state?.days?.[date]?.[field], value)))) {
        return notice(view, "Saved centrally. Refresh to review the latest plan.");
      }
      options.setState(state);
      options.render();
      view.panel = board.querySelector("#periodization-templates-" + start);
      if (!view.panel || !current(view)) return;
      view.trigger = view.panel.closest("[data-periodization-week-start]").querySelector("[data-week-templates]");
      view.revision = receipt.savedRevision;
      view.applied = receipt.patches;
      const messages = { apply: "Week template applied.", undo: "Week template undone.",
        save: "Template saved to My templates.", delete: "Template deleted." };
      notice(view, messages[action], action === "apply");
    } catch (err) {
      if (!current(view)) return;
      if (err.status === 400 && action === "save" && err.reason) {
        panel.querySelector('[role="status"]').textContent = err.reason;
        return;
      }
      notice(view, saved ? "Saved centrally. Refresh to review the week." :
        err.status === 409 ? "The plan or Schedule changed. Refresh and review the week." :
        err.status === 403 ? "Template access denied." : "Save not confirmed. Refresh before trying again.");
    } finally {
      busy = false;
      week.inert = false;
      if (current(view) && week.isConnected) panel.querySelector("input, button")?.focus({ preventScroll: true });
    }
  }

  win?.addEventListener?.("platform:user-change", () => {
    if (active && active.scope !== getScope()) close(false);
  });
  return {
    isBusy: () => busy,
    toggle(trigger, week, expanded) {
      const own = trigger.hasAttribute("data-week-templates");
      if (active && (own || week.contains(active.panel))) close(false);
      if (own && expanded && canEdit()) return open(trigger, week);
    },
    cancel() { if (!busy) close(); },
    change(target) {
      if (!current(active) || busy) return;
      if (target.matches("select")) {
        active.index = Number(target.value);
        return choose(active, false);
      }
      preview(active, escape);
    },
    click(target) {
      const action = target.closest?.("[data-wt]")?.dataset.wt;
      if (!action || !current(active) || busy) return;
      if (action === "cancel") return close();
      if (action === "new") return choose(active, true);
      if (action === "back") return choose(active, false);
      if (action === "remove") return show(active, '<div class="wt-actions"><span>Delete ' +
        escape(active.templates[active.index].name) + '?</span><button type="button" data-wt="back">Cancel</button>' +
        '<button type="button" data-wt="delete">Delete template</button></div>', "button");
      return save(active, action);
    },
  };
}
