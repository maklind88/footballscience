import { projectMedicalReports, reportDate, uuidPattern } from "./medical-wellness-body-report-model.mjs";
import { buildReadOnlyMedicalReport } from "./medical-wellness-body-report-view.mjs";

const labels = { new: "New report", acknowledged: "Acknowledged", "follow-up": "Follow-up", reviewed: "Reviewed" };
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const reportDateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// Use a separate pane: these rows never dispatch the clinical editor's open action.
export function mountInboxReader(host, { workspace, win, getCurrentUser, getWorkspaceTeamId, request }) {
  const doc = host.ownerDocument;
  const actorId = getCurrentUser()?.id;
  const workspaceId = getWorkspaceTeamId();
  if (!uuidPattern.test(actorId) || !workspace || !win?.MutationObserver) return;
  const lifetime = new AbortController();
  const current = () => !lifetime.signal.aborted && host.isConnected && !workspace.hidden
    && workspace.classList.contains("is-active") && getWorkspaceTeamId() === workspaceId
    && getCurrentUser()?.id === actorId && getCurrentUser()?.role === "admin";
  const observer = new win.MutationObserver(() => { if (!current()) close(); });
  function close() {
    lifetime.abort();
    observer.disconnect();
    host.hidden = true;
    host.replaceChildren();
  }
  if (!current()) return;
  observer.observe(workspace, { attributes: true, attributeFilter: ["class", "hidden"], childList: true });
  for (const event of ["platform:user-change", "pagehide"]) {
    win.addEventListener(event, close, { signal: lifetime.signal });
  }

  function node(tag, text) {
    const element = doc.createElement(tag);
    if (tag === "button") element.type = "button";
    if (text) element.textContent = text;
    return element;
  }
  const panel = node("section");
  panel.className = "medical-wellness-team";
  const inbox = node("section");
  inbox.className = "medical-wellness-inbox";
  const toolbar = node("header");
  const title = node("h3");
  const action = node("button", "Refresh");
  const date = node("time");
  const back = node("button");
  back.className = "medical-inbox-back";
  back.title = "Back to reports";
  back.setAttribute("aria-label", back.title);
  back.addEventListener("click", () => load());
  const status = node("p");
  status.setAttribute("role", "status");
  const content = node("div");
  toolbar.append(title, action);
  inbox.append(toolbar, status, content);
  panel.append(inbox);
  let teamId, pending;

  function reportButton(row) {
    if (!row?.playerName || !row.playerId || !reportDate(row.date) || !Object.hasOwn(labels, row.state)) throw Error();
    const button = node("button");
    button.className = "medical-inbox-entry";
    const time = node("time", dateFormat.format(new Date(row.date + "T00:00:00Z")));
    time.dateTime = row.date;
    button.append(node("strong", row.playerName), time, node("span", labels[row.state]), node("b", "View"));
    button.addEventListener("click", () => load(row));
    return button;
  }

  async function load(row) {
    pending?.abort();
    pending = new AbortController();
    const signal = AbortSignal.any([lifetime.signal, pending.signal, AbortSignal.timeout(15000)]);
    const query = new URLSearchParams({ view: "wellness-body-reader", teamId });
    if (row) {
      query.set("player", row.playerId);
      query.set("date", row.date);
    }
    content.replaceChildren();
    title.textContent = row ? row.playerName : "Player reports · Last 30 days";
    panel.classList.toggle("medical-reader-detail", Boolean(row));
    if (row) {
      date.dateTime = row.date;
      date.textContent = reportDateFormat.format(new Date(row.date + "T00:00:00Z"));
      toolbar.replaceChildren(back, title, date);
      back.focus({ preventScroll: true });
    } else {
      toolbar.replaceChildren(title, action);
    }
    action.disabled = !row;
    status.textContent = "Loading…";
    try {
      const data = await request("/api/medical?" + query, { signal });
      if (!current() || signal.aborted) return;
      if (data?.ok !== true) throw Error();
      if (row) {
        const reports = projectMedicalReports(data);
        if (data.playerId !== row.playerId || reports?.length !== 1 || reports[0].date !== row.date) throw Error();
        content.append(buildReadOnlyMedicalReport(doc, reports[0]));
      } else {
        if (!Array.isArray(data.queue)) throw Error();
        content.replaceChildren(...data.queue.map(reportButton));
      }
      status.textContent = content.childElementCount ? "" : "No player reports in the last 30 days.";
      host.hidden = false;
    } catch (error) {
      if (!current() || signal.reason?.name === "AbortError") return;
      if (error?.status === 401 || error?.status === 403) return close();
      status.textContent = "Could not load player reports.";
    } finally {
      if (!signal.aborted || signal.reason?.name === "TimeoutError") action.disabled = false;
    }
  }
  action.addEventListener("click", () => load());
  async function open() {
    const identity = await request("/api/platform-identity", { signal: lifetime.signal });
    const user = identity?.actor;
    const team = identity?.scope?.teams?.find(t => t.id === user?.profile?.primaryTeamId && t.status === "active");
    const matches = team && (workspaceId === team.id || (workspaceId === "team-north-carolina-courage"
      && ["north-carolina-courage", "north-carolina-courage-first-team"].includes(team.slug)));
    if (!current() || !identity?.ok || user?.id !== actorId || user.role !== "admin" || user.status !== "active"
      || !matches || !uuidPattern.test(team.id)) return close();
    teamId = team.id;
    host.replaceChildren(panel);
    await load();
  }
  open().catch(close);
  return close;
}
