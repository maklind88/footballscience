import { isSupportDiagnosis, reportReference, requestSupport, supportDiagnoses, supportIssues } from "../../core/staff-support.mjs";
import { macAlertControls } from "./support-mac-alerts.mjs";
import { requestIncidentSummary } from "../../core/staff-incidents.mjs";

// Never mix support with team notices, dashboard search, reminder receipts or local storage.
export function createSupportInbox({ dialog, scope, onChange, openNotifications }) {
  const doc = dialog.ownerDocument;
  const win = doc.defaultView;
  const inbox = doc.createElement("details");
  inbox.className = "support-inbox";
  const summary = doc.createElement("summary");
  const list = doc.createElement("div");
  const status = doc.createElement("div");
  status.setAttribute("aria-live", "polite");
  const test = doc.createElement("button");
  test.type = "button";
  test.textContent = "Send test report";
  test.onclick = () => refresh(true, "", true);
  const incidents = doc.createElement("a");
  incidents.href = "/?workspace=admin&incidents=1";
  incidents.target = "_blank";
  incidents.rel = "noopener";
  incidents.textContent = "Incident center ↗";
  incidents.setAttribute("aria-label", "Incident center (opens in a new tab)");
  const alert = doc.createElement("a");
  alert.className = "staff-incident-alert";
  alert.href = incidents.getAttribute("href");
  alert.target = "_blank";
  alert.rel = "noopener";
  alert.hidden = true;
  inbox.append(summary, incidents, status, list, test);
  const identity = () => {
    const store = win.platformAuthStore;
    const user = store?.getCurrentUser?.();
    if (user?.role !== "admin" || user.status !== "active" || user.playerOnly || store.isDevMode?.() ||
        store.canPreviewWorkspaces?.(user) !== true) return "";
    const owner = scope();
    const readScope = win.footballScienceCentralState?.getReadScope?.();
    return owner && readScope ? JSON.stringify([user.id, owner, readScope]) : "";
  };
  let state;
  let timer;
  const launch = new URL(win.location.href);
  const reference = launch.searchParams.get("supportReport");
  const validTarget = value => typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
  let target = launch.searchParams.get("staffNotices") === "1" && validTarget(reference) ? reference : "";
  if (reference !== null) {
    launch.searchParams.delete("supportReport");
    win.history.replaceState(win.history.state, "", launch.href);
  }
  function showTarget() {
    if (!target || !state?.rows || identity() !== state.key || doc.hidden) return;
    if (!dialog.open) openNotifications();
    if (!dialog.open) return;
    inbox.open = true;
    const item = list.querySelector("[data-target]");
    if (item) item.scrollIntoView({ block: "nearest" });
    else status.textContent = "This report is no longer available.";
  }
  inbox.addEventListener("toggle", () => {
    const active = state;
    if (!inbox.open || !active || active.mac) return;
    active.mac = macAlertControls(doc, () => active === state && identity() === active.key);
    inbox.append(active.mac);
  });
  dialog.addEventListener("close", () => {
    if (!dialog.open && state?.rows) target = "";
  });
  function clear() {
    win.clearInterval(timer);
    state?.mac?.remove();
    alert.remove();
    alert.hidden = true;
    alert.textContent = "";
    state = null;
    inbox.remove();
    inbox.open = false;
    list.replaceChildren();
    status.replaceChildren();
    summary.textContent = "";
    test.hidden = true;
  }

  function draw(rows) {
    const unread = rows.filter(row => !row.read);
    summary.textContent = "Support reports" + (unread.length ? " · " + unread.length + " new" : "");
    const focus = list.contains(doc.activeElement) && doc.activeElement.dataset.report;
    list.replaceChildren();
    if (!rows.length) list.textContent = "No reports yet.";
    const selected = target && rows.find(row => row.id.startsWith(target));
    const visible = [...unread, ...rows.filter(row => row.read).slice(0, 20)];
    if (selected && !visible.includes(selected)) visible.push(selected);
    for (const row of visible) {
      const item = doc.createElement("article");
      item.toggleAttribute("data-target", row === selected);
      const title = doc.createElement("strong");
      title.textContent = row.issues[0] === "test" ? "Test report" : row.issues.map(issue => supportIssues[issue]).join(" · ");
      const meta = doc.createElement("small");
      meta.textContent = reportReference(row.id) + " · " +
        new Date(row.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      if (row.issues[0] !== "test" && isSupportDiagnosis(row.diagnosis)) {
        meta.textContent += " · " + supportDiagnoses[row.diagnosis];
      }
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

  // Keep the owner informed even when system alerts are off. Fetch counts
  // only, independently from manual support reports and their read receipts.
  async function checkIncidents(force = false) {
    const active = state;
    if (!active || doc.hidden || identity() !== active.key) return;
    if (active.checking) {
      if (force) active.again = true;
      return;
    }
    if (!force && Date.now() < active.nextCheck) return;
    active.checking = true;
    active.nextCheck = Date.now() + 60000;
    const current = () => active === state && identity() === active.key;
    try {
      const { count, critical } = await requestIncidentSummary(win, current);
      if (!current()) return;
      alert.textContent = count ? "Technical action needed · " + count +
        (count === 1 ? " issue" : " issues") + (critical ? " · " + critical + " critical" : "") + " ↗" : "";
      alert.toggleAttribute("data-critical", critical > 0);
      alert.hidden = !count;
      active.technical = count > 0;
    } catch (error) {
      if (!current()) return;
      active.technical = false;
      alert.hidden = [401, 403].includes(error.status);
      alert.removeAttribute("data-critical");
      alert.textContent = alert.hidden ? "" : "Incident status unavailable · Check incidents ↗";
    } finally {
      active.checking = false;
      if (current()) {
        onChange();
        if (active.again) {
          active.again = false;
          void checkIncidents(true);
        }
      }
    }
  }

  async function refresh(force = false, id = "", sendTest = false) {
    const key = identity();
    if ((sendTest || id) && (!key || key !== state?.key)) return;
    if (key !== state?.key) {
      clear();
      if (!key) return;
      state = { key, next: 0, rows: null };
      timer = win.setInterval(() => { if (doc.hasFocus() || dialog.open) check(); }, 60000);
      summary.textContent = "Support reports";
      status.textContent = "Checking reports…";
      dialog.querySelector("header").after(alert, inbox);
    }
    const active = state;
    if (!sendTest && !id) void checkIncidents(force);
    if (active.busy || (!force && Date.now() < active.next) || doc.hidden) return;
    const current = () => active === state && identity() === key;
    active.busy = true;
    active.next = Date.now() + 60000;
    inbox.setAttribute("aria-busy", "true");
    inbox.querySelectorAll("button:not(.support-mac-alerts button)").forEach(button => { button.disabled = true; });
    try {
      let rows;
      let receipt;
      if (sendTest) {
        active.testRequestId ||= win.crypto.randomUUID();
        receipt = await requestSupport(win, current, "POST", { requestId: active.testRequestId, issues: ["test"] });
      }
      if (id) {
        const report = await requestSupport(win, current, "PATCH", { id });
        rows = active.rows.map(row => row.id === id ? { ...row, read: report.read } : row);
      } else {
        rows = await requestSupport(win, current, "GET");
      }
      if (!current()) return;
      if (receipt && !rows.some(row => row.id === receipt.id && row.issues[0] === "test"))
        throw new Error("Test report not confirmed");
      status.replaceChildren();
      test.hidden = false;
      if (receipt) {
        const push = { accepted: "Accepted by Apple.", disabled: "Mac alerts are off.",
          unavailable: "Mac notification not confirmed.", "already-received": "Already received." };
        status.textContent = "Test report " + reportReference(receipt.id) + " delivered. " + (push[receipt.macPush] || "");
        active.testRequestId = null;
      }
      if (active.target !== target || JSON.stringify(active.rows) !== JSON.stringify(rows)) draw(rows);
      const reveal = target && active.target !== target;
      active.target = target;
      active.rows = rows;
      if (reveal) showTarget();
    } catch {
      if (!current()) return;
      if (sendTest) {
        status.textContent = "Test delivery not confirmed. Try again.";
        return;
      }
      test.hidden = true;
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
        inbox.querySelectorAll("button:not(.support-mac-alerts button)").forEach(button => { button.disabled = false; });
        onChange();
        if (active.pending) {
          active.pending = false;
          void refresh(true);
        }
      } else if (active === state) clear();
    }
  }

  const observe = () => {
    if (identity() !== (state?.key || "")) void refresh();
    return Boolean(state?.technical || state?.rows?.some(row => !row.read));
  };
  const check = () => {
    // Preserve the reconnect flag until focus. Explicit opens, alerts and
    // manual actions have independent paths and still refresh immediately.
    if (!state || doc.hidden || (doc.hasFocus?.() === false && !dialog.open)) return;
    const reconnect = Boolean(state.reconnect);
    state.reconnect = false;
    if (state.busy && reconnect) state.pending = true;
    else void refresh(reconnect);
  };
  win.navigator.serviceWorker?.addEventListener?.("message", event => {
    if (!event.source || event.source !== win.navigator.serviceWorker.controller || !identity()) return;
    if (event.data?.type === "staff-incidents-changed") return void checkIncidents(true);
    if (event.data?.type === "staff-support-open" && validTarget(event.data.report)) {
      target = event.data.report;
      if (state) state.target = "";
    } else if (event.data?.type !== "staff-support-changed" || doc.hidden) return;
    if (state?.busy) state.pending = true;
    else void refresh(true);
  });
  // Profile and roster verification can emit several changes for the same
  // authorized owner. Invalidate immediately on revocation or a scope change.
  win.addEventListener("platform:user-change", () => {
    if (state && state.key !== identity()) clear();
    queueMicrotask(onChange);
  });
  win.addEventListener("staff:incident-update", () => void checkIncidents(true));
  win.addEventListener("pagehide", clear);
  win.addEventListener("pageshow", () => onChange());
  win.addEventListener("offline", () => { if (state) state.reconnect = true; });
  win.addEventListener("online", () => {
    if (state && !state.rows) state.reconnect = true;
    check();
  });
  win.addEventListener("focus", check);
  doc.addEventListener("visibilitychange", check);
  return { observe, onOpen: () => refresh(true), contains: node => inbox.contains(node) || alert.contains(node) };
}
