import { reportReference, requestSupport, supportIssues } from "../../core/staff-support.mjs";

// Never mix support with team notices, dashboard search, reminder receipts or local storage.
export function createSupportInbox({ dialog, scope, onChange }) {
  const doc = dialog.ownerDocument;
  const win = doc.defaultView;
  const inbox = doc.createElement("details");
  inbox.className = "support-inbox";
  const summary = doc.createElement("summary");
  const list = doc.createElement("div");
  const status = doc.createElement("div");
  status.setAttribute("aria-live", "polite");
  inbox.append(summary, status, list);
  const identity = () => {
    const store = win.platformAuthStore;
    const user = store?.getCurrentUser?.();
    return user?.role === "admin" && user.status === "active" && !store.isDevMode?.()
      && store.canPreviewWorkspaces?.(user) === true ? scope() : "";
  };
  let state;
  let timer;
  function clear() {
    win.clearInterval(timer);
    state = null;
    inbox.remove();
    inbox.open = false;
    list.replaceChildren();
    status.replaceChildren();
    summary.textContent = "";
  }

  function draw(rows) {
    const unread = rows.filter(row => !row.read);
    summary.textContent = "Support reports" + (unread.length ? " · " + unread.length + " new" : "");
    const focus = list.contains(doc.activeElement) && doc.activeElement.dataset.report;
    list.replaceChildren();
    if (!rows.length) list.textContent = "No reports yet.";
    for (const row of [...unread, ...rows.filter(row => row.read).slice(0, 20)]) {
      const item = doc.createElement("article");
      const title = doc.createElement("strong");
      title.textContent = row.issues.map(issue => supportIssues[issue]).join(" · ");
      const meta = doc.createElement("small");
      meta.textContent = reportReference(row.id) + " · " +
        new Date(row.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      item.append(title, meta);
      if (!row.read) {
        const read = doc.createElement("button");
        read.type = "button";
        read.textContent = "Mark as read";
        read.dataset.report = row.id;
        read.setAttribute("aria-label", "Mark as read " + reportReference(row.id));
        read.onclick = () => refresh(true, row.id);
        item.append(read);
      }
      list.append(item);
    }
    if (focus) (list.querySelector('[data-report="' + focus + '"]') || summary).focus({ preventScroll: true });
  }

  async function refresh(force = false, id = "") {
    const key = identity();
    if (key !== state?.key) {
      clear();
      if (!key) return;
      state = { key, next: 0, rows: null };
      timer = win.setInterval(check, 60000);
      summary.textContent = "Support reports";
      status.textContent = "Checking reports…";
      dialog.querySelector("header").after(inbox);
    }
    const active = state;
    if (active.busy || (!force && Date.now() < active.next) || doc.hidden) return;
    const current = () => active === state && identity() === key;
    active.busy = true;
    active.next = Date.now() + 60000;
    inbox.setAttribute("aria-busy", "true");
    inbox.querySelectorAll("button").forEach(button => { button.disabled = true; });
    try {
      let rows;
      if (id) {
        const report = await requestSupport(win, current, "PATCH", { id });
        rows = active.rows.map(row => row.id === id ? report : row);
      } else {
        rows = await requestSupport(win, current, "GET");
      }
      if (!current()) return;
      status.replaceChildren();
      if (JSON.stringify(active.rows) !== JSON.stringify(rows)) draw(rows);
      active.rows = rows;
    } catch {
      if (!current()) return;
      active.rows = null;
      list.replaceChildren();
      summary.textContent = "Support reports · Unavailable";
      const retry = doc.createElement("button");
      retry.type = "button";
      retry.textContent = "Try again";
      retry.onclick = () => refresh(true);
      status.replaceChildren("Could not confirm reports. ", retry);
    } finally {
      active.busy = false;
      if (current()) {
        inbox.removeAttribute("aria-busy");
        inbox.querySelectorAll("button").forEach(button => { button.disabled = false; });
        onChange();
      } else if (active === state) clear();
    }
  }

  const observe = () => {
    if (identity() !== (state?.key || "")) void refresh();
    return Boolean(state?.rows?.some(row => !row.read));
  };
  const check = () => { if (state && !doc.hidden) void refresh(); };
  win.addEventListener("platform:user-change", () => { clear(); queueMicrotask(onChange); });
  win.addEventListener("pagehide", clear);
  win.addEventListener("pageshow", () => onChange());
  win.addEventListener("online", () => { if (state) void refresh(true); });
  doc.addEventListener("visibilitychange", check);
  return { observe, onOpen: () => refresh(true), contains: node => inbox.contains(node) };
}
