import { periodizationTrackedFields } from "./periodization-state.mjs";

const key = "football-periodization-v2";
const labels = {
  preTrainingVideo: "Pre-Training Video", preTrainingNotes: "Video Notes", gkFocus: "GK Focus",
  miniGamePrinciples: "Mini-Game Principles", sessionGpsReportLink: "Session GPS Report Link",
  block1: "Block 1", block2: "Block 2", block3: "Block 3", block4: "Block 4",
};
const formatLabel = field => labels[field] || field.replace(/[A-Z]/g, letter => " " + letter)
  .replace(/^./, first => first.toUpperCase());
const display = value => (Array.isArray(value) ? value.join(", ") : value) || "Empty";
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const stamp = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function timeline(data, editable, escape) {
  if (!data.items.length) return '<p role="status">No recent changes recorded for this day.</p>';
  return '<ol>' + data.items.map(({ name, role, at, changes, restored, reusedFrom, undidReuse, weekAction }, index) => {
    const initials = name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
    const rows = changes.filter(c => periodizationTrackedFields.has(c.field)).map(({ field, before, after }) => {
      const enabled = editable && data.canRestore && data.current[field]?.version && !equal(before, data.current[field].value);
      return `<div class="ph-row">
        <strong>${escape(formatLabel(field))}</strong>
        <div class="ph-diff"><span>${escape(display(before))}</span><span aria-hidden="true">&rarr;</span><b>${escape(display(after))}</b></div>
        ${enabled ? `<button type="button" data-ph-preview="${index}" data-ph-field="${field}"
          aria-label="Preview restore of ${escape(formatLabel(field))}">Restore</button>` : ""}
      </div>`;
    }).join("");
    return `<li><span class="ph-avatar${role === "performance" ? " is-performance" : ""}" aria-hidden="true">${escape(initials)}</span>
      <div><div class="ph-byline"><strong>${escape(name)}</strong><span>${escape(role)}</span>
        ${restored ? "<b>Restored field</b>" : ""}
        ${reusedFrom ? "<b>Reused from " + escape(reusedFrom) + "</b>" : undidReuse ? "<b>Undid reuse</b>" : ""}
        ${weekAction === "apply" ? "<b>Applied week template</b>" : weekAction === "undo" ? "<b>Undid week template</b>" : ""}
        ${weekAction === "focus" ? "<b>Added tactical focus</b>" : weekAction === "undoFocus" ? "<b>Undid tactical focus</b>" : ""}
        <time datetime="${escape(at)}">${stamp.format(new Date(at))}</time></div>
        <div class="ph-changes">${rows}</div></div></li>`;
  }).join("") + "</ol>";
}

function preview(data, index, field, escape) {
  const event = data.items[index];
  const selected = event.changes.find(change => change.field === field);
  return `<div class="ph-preview"><h4>Restore ${escape(formatLabel(field))}?</h4>
    <p>Value before the change by ${escape(event.name)} on ${stamp.format(new Date(event.at))}</p>
    <dl><div><dt>Current</dt><dd>${escape(display(data.current[field].value))}</dd></div>
      <div><dt>Restore to</dt><dd>${escape(display(selected.before))}</dd></div></dl>
    <p>All other fields stay unchanged.</p>
    <div class="ph-actions"><button type="button" data-ph-cancel>Cancel</button>
      <button type="button" data-ph-confirm>Restore field</button></div></div>`;
}

async function request(date, token, command) {
  const response = await fetch("/api/app-state?periodizationHistory=" + encodeURIComponent(date), {
    method: command ? "POST" : "GET", cache: "no-store",
    headers: { Authorization: "Bearer " + token, ...(command ? { "Content-Type": "application/json" } : {}) },
    body: command ? JSON.stringify(command) : undefined,
    signal: AbortSignal.timeout(18000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok || data.date !== date || !Array.isArray(data.items) ||
      (command && !Number.isSafeInteger(data.savedRevision))) {
    throw Object.assign(new Error(), { status: response.status });
  }
  return data;
}

export function bindPeriodizationHistory(board, options) {
  const { win, getScope, getToken, escape, canEdit, selectedDate, textDraftStore } = options;
  let active;
  let restoring = false;
  const bridge = () => win?.footballScienceCentralState;
  const current = view => view === active && view.panel.isConnected && view.scope === getScope() &&
    view.date === selectedDate();
  const pending = () => {
    const save = options.getSaveState?.();
    return save?.localWritePrepared || save?.pendingCentralSync || !bridge()?.isHydrated?.();
  };

  function close() {
    if (!active) return;
    const { trigger, panel, scroll } = active;
    active = null;
    trigger.setAttribute("aria-expanded", "false");
    panel.hidden = true;
    panel.replaceChildren();
    if (panel.parentElement) panel.parentElement.scrollTop = scroll;
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }

  function show(view, content, focus) {
    view.panel.innerHTML = `<div class="ph-heading"><h3>Change History</h3>
      <button type="button" data-ph-back>Day view</button></div>${content}`;
    view.panel.parentElement.scrollTop = 0;
    if (focus) view.panel.querySelector(focus)?.focus({ preventScroll: true });
  }

  function message(view, text, retry = false) {
    show(view, `<p role="status">${escape(text)}</p>${retry ? '<button type="button" data-ph-retry>Refresh history</button>' : ""}`);
  }

  function list(view, notice = "") {
    view.command = null;
    show(view, (notice ? '<p role="status">' + escape(notice) + '</p>' : "") + timeline(view.data, canEdit(), escape));
  }

  async function open(trigger) {
    const panel = trigger.closest(".periodization-day-panel").querySelector("#periodizationHistory");
    const view = active = { trigger, panel, date: trigger.dataset.periodizationHistory, scope: getScope(),
      scroll: panel.parentElement.scrollTop };
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    message(view, "Loading recent changes...");
    try {
      const token = await getToken();
      if (!current(view)) return;
      if (!view.scope || !token) return message(view, "Sign in to see saved changes.", true);
      const data = await request(view.date, token);
      if (!current(view)) return;
      view.data = data;
      list(view);
    } catch (error) {
      if (current(view)) message(view, error.status === 403 ? "You do not have access to this history." :
        "Could not load change history.", error.status !== 403);
    }
  }

  async function restore(view) {
    const command = view.command;
    if (!command || restoring || !canEdit() || !view.data.canRestore) return;
    restoring = true;
    view.command = null;
    message(view, "Restoring field...");
    let saved = false;
    try {
      const token = await getToken();
      if (!current(view)) return;
      if (!token || !view.scope || !canEdit()) return message(view, "Restore access unavailable.", true);
      const draft = textDraftStore.restore({ recordId: view.date, field: command.field }, view.data.current[command.field].value);
      if (pending() || ["conflict", "restore"].includes(draft.status)) {
        return message(view, "Finish syncing your local changes before restoring.", true);
      }
      const receipt = await request(view.date, token, command);
      saved = true;
      if (view.scope !== getScope()) return;
      if (current(view)) options.onRestored();
      const hydrated = await bridge().hydrate({ fresh: true, keys: [key] });
      if (!current(view)) return;
      if (!hydrated || pending() || !(bridge().getStatus()?.metadata?.[key]?.revision >= receipt.savedRevision)) {
        return message(view, "Saved centrally. Refresh the day before editing again.", true);
      }
      // The shared reload waits for overlays to close. Refresh this plan only.
      const state = options.readState();
      if (state?.selectedDate !== view.date || !equal(state.days?.[view.date]?.[command.field], receipt.current[command.field].value)) {
        return message(view, "Saved centrally. The day changed again. Refresh to review it.", true);
      }
      options.setState(state);
      options.render();
      const trigger = board.querySelector("[data-periodization-history]");
      if (!trigger || trigger.dataset.periodizationHistory !== view.date) return;
      view.trigger = trigger;
      view.panel = board.querySelector("#periodizationHistory");
      view.panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      view.data = receipt;
      list(view, formatLabel(command.field) + " restored.");
      trigger.focus({ preventScroll: true });
    } catch (error) {
      if (!current(view)) return;
      message(view, saved ? "Saved centrally. Refresh the day before editing again." :
        error.status === 409 ? "The plan changed. Refresh history and review it before restoring." :
        error.status === 403 ? "Restore access denied." : "Restore not confirmed. Check history before trying again.", true);
    } finally {
      restoring = false;
    }
  }

  win?.addEventListener?.("platform:user-change", () => {
    if (active && active.scope !== getScope?.()) close();
  });

  return function handleHistoryClick({ target }) {
    if (active && !active.panel.isConnected) active = null;
    const button = target.closest?.("button");
    if (!button) return;
    if (button.matches("[data-periodization-history]")) return active?.trigger === button ? close() : open(button);
    const view = active;
    if (!view || !current(view) || !view.panel.contains(button)) return;
    if (button.matches("[data-ph-back]")) return close();
    if (button.matches("[data-ph-retry]")) return open(view.trigger);
    if (button.matches("[data-ph-cancel]")) {
      list(view);
      view.panel.querySelector(view.origin)?.focus();
    }
    if (button.matches("[data-ph-confirm]")) return restore(view);
    if (button.matches("[data-ph-preview]") && view.data.canRestore && canEdit()) {
      if (restoring) return message(view, "Another restore is in progress.", true);
      const { phField: field, phPreview: index } = button.dataset;
      view.origin = `[data-ph-preview="${index}"][data-ph-field="${field}"]`;
      view.command = { revision: view.data.items[index].revision, field, expected: view.data.current[field].version };
      show(view, preview(view.data, index, field, escape), "[data-ph-cancel]");
    }
  };
}
