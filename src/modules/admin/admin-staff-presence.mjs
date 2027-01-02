import { filterAdminUsers } from "./admin-workspace-view.mjs";
import { activeWindowMs, isRecent, staffView } from "../../core/staff-presence.mjs";

const refreshMs = 30_000;
const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
});
const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const stamp = ms => Number.isSafeInteger(ms) && ms > 0 && ms <= 8640000000000000 ? time.format(ms) : "Unavailable";

function age(ms, now) {
  const minutes = Math.floor((now - ms) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + " min ago";
  if (minutes < 1440) return Math.floor(minutes / 60) + " h ago";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(ms);
}

export function activityFor(user, row, now) {
  const last = row?.lastActivityAt;
  const known = Number.isSafeInteger(last) && last > 0 && last <= now;
  const active = user.status === "active" && known && row.active === true && isRecent(last, now) &&
    row.activeUntil > now && row.activeUntil <= now + activeWindowMs;
  const view = staffView(row?.workspaceId, row?.tab);
  const login = Math.max(Date.parse(user.lastSignInAt) || 0, Number.isSafeInteger(row?.lastSignInAt) ? row.lastSignInAt : 0);
  const recent = known ? "Last active " + age(last, now) :
    login > 0 && login <= now ? "Last sign-in " + age(login, now) : "No activity recorded";
  return {
    active: Boolean(active),
    label: active ? "Active now" : recent,
    view: active ? [view.label, view.tab].filter(Boolean).join(" · ") : "",
    last: known ? stamp(last) : "Unavailable",
    login: stamp(login),
  };
}

function buildRow(row, user, index) {
  const doc = row.ownerDocument;
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "staff-presence-toggle";
  button.innerHTML = '<span><span data-activity></span><span data-view></span></span><svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const detail = doc.createElement("dl");
  detail.className = "staff-presence-times";
  detail.hidden = true;
  detail.id = "staff-presence-times-" + index;
  detail.innerHTML = "<div><dt>Last active</dt><dd></dd></div><div><dt>Last sign in</dt><dd></dd></div>";
  button.setAttribute("aria-controls", detail.id);
  row.querySelector(".admin-edit-user-button").before(button);
  row.append(detail);
  const [last, login] = detail.querySelectorAll("dd");
  return { row, user, button, detail, last, login, label: button.querySelector("[data-activity]"),
    view: button.querySelector("[data-view]"), name: row.querySelector(".admin-directory-name strong").textContent };
}

function setText(el, value) {
  if (el.textContent !== value) el.textContent = value;
}

// The snapshot belongs to a single, visible, verified owner's Staff accounts
// panel. Never store it in the hub, Auth directory, local storage or cache.
export function createStaffPresence({ win = globalThis, ui = {} }) {
  const doc = win.document;
  const host = ui.adminWorkspace;
  let dir, panel, bar, owner, watcher, timer, inFlight, snapshot, lastCheck;
  let rows = [];
  let filter = "all", expanded = "";
  function scope() {
    const store = win.platformAuthStore;
    const user = store?.getCurrentUser?.();
    if (!user?.id || user.role !== "admin" || user.playerOnly || user.status !== "active" ||
        store.isDevMode?.() || store.canPreviewWorkspaces?.(user) !== true) return "";
    return user.id;
  }
  const visible = () => panel?.isConnected && !panel.hidden && doc.body.dataset.activeWorkspace === "admin" &&
    doc.visibilityState === "visible";
  const allowed = user => Boolean(user?.id && scope() === user.id);
  const applyFilter = () => {
    if (dir?.isConnected) filterAdminUsers(host, dir.querySelector("[data-admin-user-search-input]")?.value || "");
  };

  function paint() {
    if (!bar) return;
    const ready = Boolean(snapshot);
    const now = ready ? snapshot.now + Math.max(0, Date.now() - snapshot.received) : 0;
    let total = 0;
    if (!ready) filter = "all";
    for (const item of rows) {
      const { user, row, button, detail } = item;
      const info = activityFor(user, snapshot?.entries.get(user.id), now);
      if (info.active) total++;
      const label = ready ? info.label : lastCheck ? "Unavailable" : "Checking…";
      row.dataset.presenceActive = String(info.active);
      setText(item.label, label);
      setText(item.view, info.view);
      button.setAttribute("aria-label", [item.name, label, info.view, "Activity details"].filter(Boolean).join(", "));
      button.disabled = !ready;
      detail.hidden = !ready || expanded !== user.id;
      button.setAttribute("aria-expanded", String(!detail.hidden));
      setText(item.last, detail.hidden ? "" : info.last);
      setText(item.login, detail.hidden ? "" : info.login);
    }
    dir.dataset.presenceFilter = filter;
    for (const button of bar.querySelectorAll("[data-presence-filter]")) {
      button.setAttribute("aria-pressed", String(button.dataset.presenceFilter === filter));
      if (button.dataset.presenceFilter === "active") {
        button.disabled = !ready;
        setText(button.querySelector("span"), ready ? String(total) : "—");
      }
    }
    setText(bar.querySelector("[data-presence-as-of]"), ready ? "Updated " + clock.format(snapshot.now) :
      lastCheck ? "Activity unavailable" : "Checking activity…");
    applyFilter();
  }

  function clear() {
    if (timer) win.clearInterval(timer);
    timer = inFlight = snapshot = lastCheck = null;
    filter = "all";
    expanded = "";
    paint();
  }

  function unmount() {
    watcher?.disconnect();
    clear();
    if (owner) host?.querySelector?.("[data-admin-presence-signin]")?.remove();
    bar?.remove();
    for (const item of rows) {
      item.button.remove();
      item.detail.remove();
      delete item.row.dataset.presenceActive;
    }
    rows = [];
    owner = dir = panel = bar = null;
  }

  async function refresh() {
    if (inFlight || !visible() || !owner || owner !== scope()) return;
    const request = {};
    inFlight = request;
    const current = () => inFlight === request && visible() && owner === scope();
    const start = Date.now();
    try {
      const token = await win.platformAuthStore.getAccessToken();
      if (!current()) return;
      if (!token || win.navigator.onLine === false) throw new Error();
      const response = await win.fetch("/api/presence?directory=1", {
        headers: { Authorization: "Bearer " + token }, referrerPolicy: "no-referrer",
        credentials: "omit", cache: "no-store", redirect: "error", signal: win.AbortSignal.timeout(8000),
      });
      if (!current()) return;
      if (response.status === 403 || response.status === 401) return unmount();
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!current()) return;
      if (data?.ok !== true || data.ownerId !== owner || !Array.isArray(data.entries) ||
          !Number.isSafeInteger(data.now) || Math.abs(data.now - Date.now()) > 86400000) throw new Error();
      snapshot = { now: data.now, received: start, entries: new Map(data.entries.map(item => [item.userId, item])) };
    } catch {
      if (current()) snapshot = null;
    } finally {
      if (inFlight === request) {
        inFlight = null;
        lastCheck = Date.now();
        if (owner !== scope()) unmount();
        else if (visible()) paint();
      }
    }
  }

  function update() {
    if (!owner) return;
    if (owner !== scope()) return unmount();
    if (!visible()) return clear();
    if (!timer) timer = win.setInterval(update, 5000);
    if (win.navigator.onLine === false || (snapshot && Date.now() - snapshot.received > 2 * refreshMs)) snapshot = null;
    if (win.navigator.onLine === false) lastCheck = Date.now();
    if (!lastCheck || Date.now() - lastCheck >= refreshMs) void refresh();
    paint();
  }

  function mount(users) {
    const next = scope();
    if (!next || next !== owner) unmount();
    watcher?.disconnect();
    panel = host?.querySelector?.("#admin-section-users");
    dir = panel?.querySelector("[data-admin-user-directory]");
    bar = dir?.querySelector("[data-presence-bar]");
    if (!next || !bar) return unmount();
    owner = next;
    const accounts = new Map(users.map(user => [user.id, user]));
    rows = [...dir.querySelectorAll("[data-admin-user-search]")].flatMap((row, index) => {
      const user = accounts.get(row.querySelector("[data-admin-select-user]")?.dataset.adminSelectUser);
      if (!user) return [];
      const item = buildRow(row, user, index);
      item.button.addEventListener("click", () => {
        if (owner !== scope()) return unmount();
        expanded = expanded === user.id ? "" : user.id;
        paint();
      });
      return [item];
    });
    bar.addEventListener("click", event => {
      const button = event.target.closest("[data-presence-filter]");
      if (!button || button.disabled) return;
      filter = button.dataset.presenceFilter;
      paint();
    });
    watcher ??= new win.MutationObserver(update);
    watcher.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
    watcher.observe(doc.body, { attributes: true, attributeFilter: ["data-active-workspace"] });
    update();
  }

  win.addEventListener?.("platform:user-change", update);
  win.addEventListener?.("offline", update);
  win.addEventListener?.("online", () => { lastCheck = 0; update(); });
  win.addEventListener?.("pagehide", clear);
  win.addEventListener?.("pageshow", update);
  doc?.addEventListener?.("visibilitychange", update);
  return { mount, unmount, allowed };
}
