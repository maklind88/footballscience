const labels = { TEAM: "Team", STAFF: "Staff", ORG: "Club" };
const refreshMs = 5 * 60 * 1000;

function renderAgenda(slot, { entries, teamName, timeZone }) {
  const doc = slot.ownerDocument;
  const element = (tag, text) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const list = doc.createElement("ol");
  for (const entry of entries) {
    if (!Object.hasOwn(labels, entry.audience) || !entry.title) continue;
    const row = doc.createElement("li");
    const hours = entry.start === null ? "All day" : entry.start + "\u2013" + entry.end;
    row.append(element("span", hours), element("strong", entry.title), element("small", labels[entry.audience]));
    list.append(row);
  }
  const zone = timeZone.split("/").pop().replaceAll("_", " ");
  if (list.childElementCount) slot.replaceChildren(element("h4", (teamName || "Team") + " \u00b7 " + zone), list);
  else slot.replaceChildren();
  slot.hidden = !list.childElementCount;
}

export function bindScheduleAgenda(root, { getAuthToken, isActive, getCurrentUser }) {
  if (!root || !getAuthToken) return;
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  let timer;
  let expiry;
  let request;
  let current;
  let owner;
  let disabled = false;

  // The server resolves membership. This key only invalidates stale UI.
  function session() {
    const user = getCurrentUser?.();
    return JSON.stringify([user?.id, user?.teamId, user?.organizationId]);
  }

  function activeSlot() {
    if (disabled || doc.hidden || root.hidden || !isActive?.()) return null;
    return root.querySelector("[data-schedule-agenda]");
  }

  function clear() {
    win.clearTimeout(timer);
    win.clearTimeout(expiry);
    request?.abort();
    request = null;
    if (current) {
      current.hidden = true;
      current.replaceChildren();
      current = null;
    }
  }

  async function refresh() {
    if (owner !== session()) return sync();
    const slot = activeSlot();
    if (!slot) return clear();
    const date = slot.dataset.scheduleAgenda;
    const started = Date.now();
    const controller = new AbortController();
    request = controller;
    const valid = () => request === controller && owner === session() && slot === activeSlot();
    try {
      const token = await getAuthToken();
      if (!valid()) return;
      if (!token) return clear();
      const response = await win.fetch("/api/schedule-agenda?date=" + encodeURIComponent(date), {
        headers: { Authorization: "Bearer " + token }, cache: "no-store", redirect: "error",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      if (!valid()) return;
      if (response.status === 401 || response.status === 403) return clear();
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!valid()) return;
      if (result.ok && result.enabled === false) {
        disabled = true;
        return clear();
      }
      if (!result.ok || result.enabled !== true || result.date !== date || !Array.isArray(result.entries)) throw new Error();
      win.clearTimeout(expiry);
      if (result.remainingMs !== undefined) {
        const remaining = result.remainingMs - (Date.now() - started);
        if (!(remaining > 0)) throw new Error();
        expiry = win.setTimeout(() => {
          if (slot === current) {
            slot.textContent = "Team agenda unavailable.";
            slot.hidden = false;
          }
        }, remaining);
      }
      renderAgenda(slot, result);
    } catch {
      if (!valid()) return;
      slot.textContent = "Team agenda unavailable.";
      slot.hidden = false;
    } finally {
      if (valid()) timer = win.setTimeout(refresh, refreshMs);
    }
  }

  function sync() {
    const next = session();
    if (next !== owner) {
      clear();
      owner = next;
      disabled = false;
    }
    const slot = activeSlot();
    if (slot === current) return;
    // A layout-only render can replace the detail while the same request is in flight.
    if (slot && current && slot.dataset.scheduleAgenda === current.dataset.scheduleAgenda) {
      slot.replaceWith(current);
      return;
    }
    clear();
    current = slot;
    if (slot) void refresh();
  }

  // The Week renderer replaces its children on date changes. Observe the root,
  // not the list, so a completed fetch cannot trigger another fetch.
  const observer = new win.MutationObserver(sync);
  observer.observe(root, { childList: true, attributeFilter: ["hidden"] });
  const workspace = root.closest("[data-workspace-view]");
  if (workspace) observer.observe(workspace, { attributeFilter: ["class", "hidden"] });
  doc.addEventListener("visibilitychange", sync);
  win.addEventListener("pagehide", clear);
  win.addEventListener("pageshow", sync);
  win.addEventListener("platform:user-change", () => {
    clear();
    disabled = false;
    win.queueMicrotask(sync);
  });
  sync();
}
