import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { incidentSources, incidentDiagnoses, incidentAdvice, incidentRecoveries } from "../../core/staff-incident-contract.mjs";
import { requestIncidents, requestPrioritizedIncidents, testIncidentAlert } from "../../core/staff-incidents.mjs";
import { showAdminSection } from "./admin-workspace-view.mjs";

const filters = [
  ["attention", "Needs action", "No incidents need action."],
  ["recovered", "Auto-resolved", "No automatic recoveries recorded."],
  ["closed", "Handled", "No incidents marked handled."],
];
const pageSize = 25;
const refreshMs = 60000;
const priorities = { critical: "Critical", high: "High", normal: "Normal", low: "Low" };
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

function caseReference(row) {
  return "#" + esc(row.id.slice(0, 8).toUpperCase());
}

function isLibraryConflict(row) {
  return row.source === "exercise-library" && row.diagnosis === "conflict";
}

function caseLabel(row) {
  if (!isLibraryConflict(row) || row.status !== "attention") return caseReference(row);
  return caseReference(row) + (row.libraryRejected ? " · Write conflict" : " · Version review");
}

function handleButton(row) {
  return `<button type="button" data-incident-handle="${esc(row.id)}"
    title="Mark ${caseReference(row)} as handled" aria-label="Mark handled ${caseReference(row)}">Mark handled</button>`;
}

// Match the bell's source/diagnosis grouping. The priority-sorted first
// report carries the highest severity. All actions still address one ID.
function groupCases(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.status === "attention" ? [row.source, row.diagnosis].join("/") : row.id;
    if (!groups.has(key)) groups.set(key, { key, first: row, others: [], peak: 0, rejected: 0 });
    const group = groups.get(key);
    if (group.first !== row) group.others.push(row);
    if (row.libraryRejected) group.rejected++;
    if (!isLibraryConflict(row) || row.libraryRejected) group.peak = Math.max(group.peak, row.occurrences);
  }
  return Array.from(groups.values());
}

function relatedCases({ key, others }, expanded, limit = pageSize) {
  if (!others.length) return "";
  const cases = others.slice(0, limit).map(row => `
    <div data-incident-case="${esc(row.id)}">
      <time datetime="${esc(row.updatedAt)}">${esc(dateFormat.format(new Date(row.updatedAt)))}</time>
      <span>${caseLabel(row)} · ${priorities[row.priority]}</span>
      ${handleButton(row)}
    </div>`).join("");
  return `<details data-incident-related="${esc(key)}"${expanded ? " open" : ""}>
    <summary>${others.length} other open ${others.length === 1 ? "report" : "reports"}</summary>
    ${cases}
    ${others.length > limit ? `<button type="button" data-more-cases="${esc(key)}">Show more cases</button>` : ""}
  </details>`;
}

function caseDetail(row, reviews) {
  if (row.status === "closed") {
    return isLibraryConflict(row)
      ? "Review completed or marked handled." : "Marked handled by an administrator.";
  }
  if (reviews) return "Review reports can repeat the same edit. Compare the local and team versions on the original device.";
  return row.status === "recovered" ? incidentRecoveries[row.recovery] : incidentAdvice[row.diagnosis];
}

function rowMarkup(group, expanded, limit) {
  const row = group.first;
  const open = row.status === "attention" ? group.others.length + 1 : 0;
  const library = open > 0 && isLibraryConflict(row);
  const reviews = library ? open - group.rejected : 0;
  const title = library && !group.rejected ? "Review saved versions" : incidentDiagnoses[row.diagnosis];
  return `<article data-incident-row="${esc(row.id)}" data-priority="${esc(row.priority)}" data-technical="${row.technical}">
    <div class="incident-meta">
      <strong>${esc(incidentSources[row.source])}</strong>
      <time datetime="${esc(row.updatedAt)}">${esc(dateFormat.format(new Date(row.updatedAt)))}</time>
      <span>${caseLabel(row)}</span>
    </div>
    <div class="incident-detail">
      <div class="incident-priority">
        <strong>${priorities[row.priority]}</strong>
        ${row.technical ? "<span>Technical action required</span>" : ""}
      </div>
      <h3>${esc(title)}</h3>
      ${open || group.peak > 1 ? `<div class="incident-counts">
        ${open ? `<span>${open} open ${open === 1 ? "report" : "reports"}</span>` : ""}
        ${library ? `<span>${group.rejected} reported write ${group.rejected === 1 ? "conflict" : "conflicts"}</span>
          <span>${reviews} review ${reviews === 1 ? "report" : "reports"}</span>` : ""}
        ${group.peak > 1 ? `<span data-incident-occurrences>Peak of ${group.peak} ${library ? "write conflicts" : "cases"} within 1h</span>` : ""}
      </div>` : ""}
      <p>${esc(caseDetail(row, reviews))}</p>
    </div>
    ${row.status === "attention" ? handleButton(row) : ""}
    ${relatedCases(group, expanded, limit)}
  </article>`;
}

function renderList(state) {
  const { root, rows, filter } = state;
  const active = root.querySelector('[data-incident-filter="' + filter + '"]');
  for (const button of root.querySelectorAll("[data-incident-filter]")) {
    button.setAttribute("aria-pressed", String(button === active));
    button.querySelector("span").textContent = rows
      ? rows.filter(row => row.status === button.dataset.incidentFilter).length : "–";
  }
  const visible = groupCases(rows?.filter(row => row.status === filter) || []);
  const list = root.querySelector("[data-incident-list]");
  const expanded = new Set(Array.from(list.querySelectorAll("details[open]"), item => item.dataset.incidentRelated));
  const more = root.querySelector("[data-incident-more]");
  const focus = root.ownerDocument.activeElement;
  const focusedGroup = focus?.closest("[data-incident-related]")?.dataset.incidentRelated;
  const handle = focus?.dataset?.incidentHandle;
  const title = filters.find(([id]) => id === filter);
  list.setAttribute("aria-label", title[1]);
  list.innerHTML = visible.length ? visible.slice(0, state.limit).map(group =>
    rowMarkup(group, expanded.has(group.key), state.caseLimits.get(group.key))).join("")
    : rows ? `<p class="incident-empty">${title[2]}</p>` : "";
  more.hidden = visible.length <= state.limit;
  if ((handle || focusedGroup) && !focus.isConnected) {
    const group = Array.from(list.querySelectorAll("details")).find(item => item.dataset.incidentRelated === focusedGroup);
    const button = handle && Array.from(list.querySelectorAll("[data-incident-handle]")).find(item =>
      item.dataset.incidentHandle === handle);
    if (button?.closest("details")) button.closest("details").open = true;
    const next = button || (focus.dataset.moreCases && group?.querySelector("[data-more-cases]"));
    (next || group?.querySelector("summary") || active).focus({ preventScroll: true });
  }
  if (focus === more && more.hidden) active.focus({ preventScroll: true });
}

async function refresh(state, id) {
  if (state.busy || !state.current() || state.root.ownerDocument.hidden) return;
  const { root } = state;
  state.busy = true;
  state.pending = false;
  root.setAttribute("aria-busy", "true");
  const status = root.querySelector("[role=status]");
  status.textContent = id ? "Updating…" : "Checking incidents…";
  let marked = false;
  try {
    if (id) {
      marked = await requestIncidents(state.win, state.current, id);
      if (!state.current()) return;
      if (!marked) throw new Error();
      state.win.dispatchEvent(new state.win.CustomEvent("staff:incident-update"));
    }
    const rows = await requestPrioritizedIncidents(state.win, state.current);
    if (!state.current()) return;
    if (JSON.stringify(rows) !== JSON.stringify(state.rows)) {
      state.rows = rows;
      renderList(state);
    }
    const handled = id && rows.some(row => row.id === id && row.status === "closed");
    state.lastCheck = Date.now();
    const time = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    status.textContent = (handled ? "Marked handled. " : "") + "Updated " + time;
  } catch {
    if (!state.current()) return;
    // Avoid displaying outdated counts as current or retaining details on a denied read.
    state.rows = null;
    renderList(state);
    status.textContent = id && !marked ? "Update not confirmed. Refresh before trying again."
      : "Incidents unavailable. Check your connection and refresh.";
  } finally {
    state.busy = false;
    root.removeAttribute("aria-busy");
    root.querySelector(".incident-alerts").hidden = !state.rows;
    if (state.pending && state.current()) void refresh(state);
  }
}

async function sendTest(state, button) {
  if (button.disabled || !state.rows || !state.current()) return;
  const result = state.root.querySelector("[data-incident-test-result]");
  button.disabled = true;
  result.textContent = "Sending to your support Mac…";
  try {
    const reply = await testIncidentAlert(state.win, state.current);
    if (!state.current()) return;
    result.textContent = {
      accepted: "Apple accepted the test. Check Notification Center on your Mac.",
      disabled: "Enable Mac notifications under Support reports in the Staff app.",
      "already-received": "A test was already requested. Check Notification Center on your Mac.",
    }[reply] || "Mac notification not confirmed.";
  } catch {
    if (state.current()) result.textContent = "Could not confirm the test alert.";
  } finally {
    button.disabled = false;
  }
}

function createView(win, current) {
  const root = win.document.createElement("div");
  const state = { win, root, current, filter: "attention", limit: pageSize, caseLimits: new Map() };
  root.className = "staff-incident-center";
  root.innerHTML = `
    <header class="admin-section-heading">
      <h2>Incidents</h2>
      <span role="status" aria-live="polite"></span>
      <button type="button" data-incident-refresh>Refresh</button>
    </header>
    <div class="incident-filters" role="group" aria-label="Filter by status">
      ${filters.map(([id, label]) => `<button type="button" data-incident-filter="${id}">
        ${label}<span>–</span></button>`).join("")}
    </div>
    <section data-incident-list></section>
    <button type="button" data-incident-more hidden>Show more</button>
    <footer class="incident-alerts" hidden>
      <span aria-live="polite" data-incident-test-result>Technical alerts go to the Mac set up for support.</span>
      <button type="button" data-incident-test>Send test alert</button>
    </footer>`;
  root.addEventListener("click", event => {
    if (!current()) return;
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-incident-filter")) {
      state.filter = button.dataset.incidentFilter;
      state.limit = pageSize;
      state.caseLimits.clear();
      renderList(state);
    } else if (button.hasAttribute("data-incident-test")) {
      void sendTest(state, button);
    } else if (button.dataset.moreCases) {
      const group = button.dataset.moreCases;
      state.caseLimits.set(group, (state.caseLimits.get(group) || pageSize) + pageSize);
      renderList(state);
    } else if (button.hasAttribute("data-incident-more")) {
      state.limit += pageSize;
      renderList(state);
    } else if (button.hasAttribute("data-incident-refresh") || button.dataset.incidentHandle) {
      void refresh(state, button.dataset.incidentHandle);
    }
  });
  renderList(state);
  return state;
}

// Keep the private list only in this open Admin section. A redraw may reattach it
// for the same owner. Neither manual reports nor cached team state feed this list.
export function createAdminIncidents({ win = globalThis, ui = {} }) {
  const workspace = ui.adminWorkspace;
  let state, panel, observer, timer;
  const scope = () => {
    const store = win.platformAuthStore;
    const user = store?.getCurrentUser?.();
    if (!user?.id || user.role !== "admin" || user.status !== "active" || user.playerOnly || store.isDevMode?.() ||
        store.canPreviewWorkspaces?.(user) !== true) return "";
    const readScope = win.footballScienceCentralState?.getReadScope?.();
    return readScope ? JSON.stringify([user.id, readScope]) : "";
  };
  const visible = () => panel?.isConnected && !panel.hidden && win.document.body.dataset.activeWorkspace === "admin";

  function clear() {
    if (timer) win.clearInterval(timer);
    timer = null;
    state?.root.remove();
    state = null;
  }

  function unmount() {
    observer?.disconnect();
    panel = null;
    clear();
  }

  function update() {
    const owner = scope();
    if (!owner && panel) {
      if (!panel.hidden) showAdminSection(workspace, "users");
      workspace.querySelector("#admin-nav-incidents")?.remove();
      panel.remove();
      unmount();
      return;
    }
    if (state && (state.owner !== owner || !visible())) clear();
    if (!owner || !visible()) return;
    if (!state) {
      const view = createView(win, () => state === view && visible() && owner === scope());
      view.owner = owner;
      state = view;
    }
    if (state.root.parentNode !== panel) panel.replaceChildren(state.root);
    if (win.document.hidden) {
      if (timer) win.clearInterval(timer);
      timer = null;
    } else if (!timer) {
      timer = win.setInterval(() => {
        if (!state?.current()) return update();
        void refresh(state);
      }, refreshMs);
      if (state.pending || !state.lastCheck || Date.now() - state.lastCheck >= refreshMs) void refresh(state);
    }
  }

  function prepare(isPlatformAdmin) {
    const allowed = Boolean(isPlatformAdmin && scope());
    if (!allowed) return { allowed };
    const focused = win.document.activeElement;
    const focus = state?.root.contains(focused) ? focused : null;
    const url = new URL(win.location.href);
    if (url.searchParams.get("workspace") === "admin" && url.searchParams.get("incidents") === "1") {
      url.searchParams.delete("incidents");
      win.history.replaceState(win.history.state, "", url.href);
      return { allowed, focus, section: "incidents" };
    }
    return { allowed, focus };
  }

  function mount({ allowed, focus }) {
    observer?.disconnect();
    panel = allowed && workspace.querySelector("#admin-section-incidents");
    if (!panel) return unmount();
    observer ??= new win.MutationObserver(update);
    observer.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
    observer.observe(win.document.body, { attributes: true, attributeFilter: ["data-active-workspace"] });
    update();
    if (visible() && focus?.isConnected) focus.focus({ preventScroll: true });
  }

  win.navigator?.serviceWorker?.addEventListener?.("message", event => {
    if (!state?.current() || !event.source || event.source !== win.navigator.serviceWorker.controller ||
        event.data?.type !== "staff-incidents-changed") return;
    state.pending = true;
    void refresh(state);
  });
  win.addEventListener?.("platform:user-change", update);
  win.addEventListener?.("pagehide", clear);
  win.addEventListener?.("pageshow", update);
  win.document?.addEventListener?.("visibilitychange", update);
  return { prepare, mount, unmount };
}
