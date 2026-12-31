import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { showAdminSection } from "./admin-workspace-view.mjs";

const filters = [
  ["attention", "Needs action", "No incidents need action."],
  ["recovered", "Auto-resolved", "No automatic recoveries recorded."],
  ["closed", "Handled", "No incidents marked handled."],
];
const pageSize = 25;
const refreshMs = 60000;
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

function rowMarkup(row, labels) {
  const { incidentSources, incidentDiagnoses, incidentAdvice, incidentRecoveries } = labels;
  const reference = "#" + esc(row.id.slice(0, 8).toUpperCase());
  const detail = row.status === "closed" ? "Marked handled by an administrator."
    : row.status === "recovered" ? incidentRecoveries[row.recovery] : incidentAdvice[row.diagnosis];
  return `<article data-incident-row="${esc(row.id)}">
    <div class="incident-meta">
      <strong>${esc(incidentSources[row.source])}</strong>
      <time datetime="${esc(row.updatedAt)}">${esc(dateFormat.format(new Date(row.updatedAt)))}</time>
      <span>${reference}</span>
    </div>
    <div class="incident-detail">
      <h3>${esc(incidentDiagnoses[row.diagnosis])}</h3>
      <p>${esc(detail)}</p>
    </div>
    ${row.status === "attention" ? `<button type="button" data-incident-handle="${esc(row.id)}"
      title="Mark ${reference} as handled">Mark handled</button>` : ""}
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
  const visible = rows?.filter(row => row.status === filter) || [];
  const list = root.querySelector("[data-incident-list]");
  const more = root.querySelector("[data-incident-more]");
  const focus = root.ownerDocument.activeElement;
  const handle = focus?.dataset?.incidentHandle;
  const title = filters.find(([id]) => id === filter);
  list.setAttribute("aria-label", title[1]);
  list.innerHTML = visible.length ? visible.slice(0, state.limit).map(row => rowMarkup(row, state.labels)).join("")
    : rows ? `<p class="incident-empty">${title[2]}</p>` : "";
  more.hidden = visible.length <= state.limit;
  if (handle && focus && !focus.isConnected) {
    (Array.from(list.querySelectorAll("[data-incident-handle]")).find(button =>
      button.dataset.incidentHandle === handle) || active).focus({ preventScroll: true });
  }
  if (focus === more && more.hidden) active.focus({ preventScroll: true });
}

async function refresh(state, id) {
  if (state.busy || !state.current() || state.root.ownerDocument.hidden) return;
  const { root } = state;
  state.busy = true;
  root.setAttribute("aria-busy", "true");
  const status = root.querySelector("[role=status]");
  status.textContent = id ? "Updating…" : "Checking incidents…";
  let marked = false;
  try {
    const [labels, { requestIncidents }] = await Promise.all([
      import("../../core/staff-incident-contract.mjs"), import("../../core/staff-incidents.mjs"),
    ]);
    if (!state.current()) return;
    if (id) {
      marked = await requestIncidents(state.win, state.current, id);
      if (!state.current()) return;
      if (!marked) throw new Error();
    }
    const rows = await requestIncidents(state.win, state.current);
    if (!state.current()) return;
    const sorted = rows.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (JSON.stringify(sorted) !== JSON.stringify(state.rows)) {
      state.labels = labels;
      state.rows = sorted;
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
  }
}

function createView(win, current) {
  const root = win.document.createElement("div");
  const state = { win, root, current, filter: "attention", limit: pageSize };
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
    <button type="button" data-incident-more hidden>Show more</button>`;
  root.addEventListener("click", event => {
    if (!current()) return;
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-incident-filter")) {
      state.filter = button.dataset.incidentFilter;
      state.limit = pageSize;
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
      if (!state.lastCheck || Date.now() - state.lastCheck >= refreshMs) void refresh(state);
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

  win.addEventListener?.("platform:user-change", update);
  win.addEventListener?.("pagehide", clear);
  win.addEventListener?.("pageshow", update);
  win.document?.addEventListener?.("visibilitychange", update);
  return { prepare, mount, unmount };
}
