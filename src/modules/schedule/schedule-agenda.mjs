const allowedAudiences = new Set(["TEAM", "STAFF", "ORG"]);
const refreshMs = 5 * 60 * 1000;

// Home and Week opt in only when they can show the age and enforce the hard expiry.
export const agendaDisplayHeaders = { "X-Agenda-Display": "delayed-v1" };

export function watchAgendaAge(win, result, started, onDelayed, onExpired) {
  const { remainingMs, freshForMs, capturedMs, timeZone } = result;
  if (remainingMs === undefined && freshForMs === undefined) return {};
  const elapsed = Math.max(0, Date.now() - started);
  if (!Number.isSafeInteger(remainingMs) || remainingMs <= elapsed || remainingMs > 86410000) {
    throw new Error("Expired day agenda");
  }
  let warning, delayed;
  if (freshForMs !== undefined) {
    if (!Number.isSafeInteger(freshForMs) || freshForMs < 0 || freshForMs > remainingMs ||
      !Number.isSafeInteger(capturedMs) || !timeZone) throw new Error("Invalid sync time");
    const stamp = new Intl.DateTimeFormat("en-US", {
      timeZone, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
      hourCycle: "h23", timeZoneName: "short",
    }).format(capturedMs);
    const message = "Sync delayed · Last updated " + stamp;
    if (freshForMs <= elapsed) warning = message;
    else delayed = win.setTimeout(() => onDelayed(message), freshForMs - elapsed);
  }
  const expiry = win.setTimeout(onExpired, remainingMs - elapsed);
  return { warning, cancel() { win.clearTimeout(delayed); win.clearTimeout(expiry); } };
}

function renderAgenda(slot, { entries }, warning) {
  const doc = slot.ownerDocument;
  const element = (tag, text) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const list = doc.createElement("ol");
  for (const entry of entries) {
    if (!allowedAudiences.has(entry.audience) || !entry.title) continue;
    const row = doc.createElement("li");
    const hours = entry.start === null ? "All day" : entry.start + "\u2013" + entry.end;
    row.append(element("span", hours), element("strong", entry.title));
    list.append(row);
  }
  const nodes = [];
  if (warning) {
    const status = element("p", warning);
    status.setAttribute("role", "status");
    nodes.push(status);
  }
  if (list.childElementCount) nodes.push(list);
  slot.replaceChildren(...nodes);
  slot.hidden = !nodes.length;
}

export function bindScheduleAgenda(root, { getAuthToken, isActive, getCurrentUser }) {
  if (!root || !getAuthToken) return;
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  let timer;
  let age;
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
    age?.cancel?.();
    age = null;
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
        headers: { Authorization: "Bearer " + token, ...agendaDisplayHeaders }, cache: "no-store", redirect: "error",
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
      age?.cancel?.();
      age = watchAgendaAge(win, result, started, message => {
        if (slot === current && owner === session()) renderAgenda(slot, result, message);
      }, () => {
        if (slot !== current) return;
        slot.textContent = "Team agenda unavailable.";
        slot.hidden = false;
      });
      renderAgenda(slot, result, age.warning);
    } catch {
      if (!valid()) return;
      age?.cancel?.();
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
