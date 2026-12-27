import { projectMedicalReports, reportDate, uuidPattern } from "./medical-wellness-body-report-model.mjs";
import { buildReadOnlyMedicalReport } from "./medical-wellness-body-report-view.mjs";
import { createInboxList, inboxRow } from "./medical-inbox-list.mjs";

const states = ["new", "acknowledged", "follow-up", "reviewed"];
const reportDateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateLabel = date => reportDateFormat.format(new Date(date + "T00:00:00Z"));

// Use a separate pane: these rows never dispatch the clinical editor's open action.
export function mountInboxReader(host, { workspace, win, getCurrentUser, getWorkspaceTeamId, getPlayer, request, onClose }) {
  const doc = host.ownerDocument;
  const actorId = getCurrentUser()?.id;
  const workspaceId = getWorkspaceTeamId();
  if (!uuidPattern.test(actorId) || !workspace || !win?.MutationObserver) return;
  const lifetime = new AbortController();
  const current = (target = host) => !lifetime.signal.aborted && target.isConnected && !workspace.hidden
    && workspace.classList.contains("is-active") && getWorkspaceTeamId() === workspaceId
    && getCurrentUser()?.id === actorId && getCurrentUser()?.role === "admin";
  const observer = new win.MutationObserver(() => { if (!current()) close(); });
  function close() {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    list.clear();
    observer.disconnect();
    host.hidden = true;
    host.replaceChildren();
    onClose();
  }
  if (!current()) return;
  observer.observe(workspace, { attributes: true, attributeFilter: ["class", "hidden"], childList: true });
  const readScope = win.footballScienceCentralState?.getReadScope?.();
  win.addEventListener("pagehide", close, { signal: lifetime.signal });
  win.addEventListener("platform:user-change", event => {
    // Initial hydration can announce the same account again while a report is loading.
    const user = event.detail?.user;
    if ((!activeRow && !visibleQueue) || !current() || !readScope || readScope !== win.footballScienceCentralState?.getReadScope?.()
      || user?.id !== actorId || user.role !== "admin" || user.status !== "active") return close();
    void revalidate();
  }, { signal: lifetime.signal });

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
  const list = createInboxList(doc);
  const back = node("button");
  back.className = "medical-inbox-back";
  back.title = "Back to reports";
  back.setAttribute("aria-label", back.title);
  back.addEventListener("click", () => load());
  const status = node("p");
  status.setAttribute("role", "status");
  const content = node("div");
  panel.append(inbox);
  let teamId, pending, returnTo, activeRow, checking, navigationDates, visibleQueue;

  function datesFor(row, queue) {
    // Use the authorized queue, not just the rows matching the current Inbox filters.
    return [...new Set(queue.filter(item => item.playerId === row.playerId).map(item => item.date))].sort().reverse();
  }

  function reportNavigation(row, dates) {
    navigationDates = dates;
    if (dates.length === 1) {
      const date = node("time", dateLabel(row.date));
      date.dateTime = row.date;
      return date;
    }
    const group = node("div");
    group.className = "medical-reader-dates";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Player reports");
    const picker = node("select");
    picker.setAttribute("aria-label", "Report date");
    for (const date of dates) {
      const option = node("option", dateLabel(date));
      option.value = date;
      picker.append(option);
    }
    const step = (label, offset) => {
      const button = node("button");
      button.title = label;
      button.setAttribute("aria-label", label);
      button.addEventListener("click", () => choose(picker.selectedIndex + offset));
      return button;
    };
    const older = step("Older report", 1);
    const newer = step("Newer report", -1);
    function update(index) {
      picker.selectedIndex = index;
      const first = index === 0, last = index === dates.length - 1;
      if ((last && doc.activeElement === older) || (first && doc.activeElement === newer)) picker.focus();
      older.disabled = last;
      newer.disabled = first;
    }
    function choose(index) {
      if (!dates[index]) return;
      update(index);
      load({ ...row, date: dates[index] });
    }
    picker.addEventListener("change", () => choose(picker.selectedIndex));
    group.append(older, picker, newer);
    update(dates.indexOf(row.date));
    return group;
  }

  function drawRows(results, rows, queue) {
    const columns = node("div");
    columns.className = "medical-inbox-columns";
    columns.setAttribute("aria-hidden", "true");
    columns.append(node("span", "Player"), node("span", "Report date"), node("span", "Status"));
    results.append(columns);
    for (const row of rows) {
      const button = inboxRow(doc, row, getPlayer?.(row.playerId));
      button.addEventListener("click", () => {
        returnTo = { playerId: row.playerId, date: row.date };
        title.textContent = row.playerName;
        toolbar.replaceChildren(back, title, reportNavigation(row, datesFor(row, queue)));
        inbox.replaceChildren(toolbar, status, content);
        back.focus({ preventScroll: true });
        load(row);
      });
      results.append(button);
      if (returnTo?.playerId === row.playerId && returnTo.date === row.date) button.focus();
    }
  }

  async function read(row, signal) {
    const query = new URLSearchParams({ view: "wellness-body-reader", teamId });
    if (row) {
      query.set("player", row.playerId);
      query.set("date", row.date);
    }
    const data = await request("/api/medical?" + query, { signal });
    if (data?.ok !== true) throw Error();
    if (row) {
      const reports = projectMedicalReports(data);
      if (data.playerId !== row.playerId || reports?.length !== 1 || reports[0].date !== row.date) throw Error();
      return { report: reports[0], canAcknowledge: data.canAcknowledge === true,
        acknowledgedByMe: data.acknowledgedByMe === true };
    }
    if (!Array.isArray(data.queue)) throw Error();
    return data.queue.map(({ playerName, playerId, date, state, acknowledgedByMe }) => {
      if (!playerName?.trim() || !playerId || !reportDate(date) || !states.includes(state)) throw Error();
      const personal = acknowledgedByMe === true;
      return { playerName, playerId, date, state: personal && state === "new" ? "acknowledged" : state,
        acknowledgedByMe: personal };
    });
  }

  function receiptFor(row, data) {
    if (!data.canAcknowledge) return null;
    const area = node("div");
    area.className = "medical-reader-receipt";
    const button = node("button", "Acknowledge report");
    const message = node("span");
    message.setAttribute("role", "status");
    area.append(message, button);
    function confirmed() {
      button.remove();
      message.textContent = "Acknowledged by you";
    }
    if (data.acknowledgedByMe) confirmed();
    button.addEventListener("click", async () => {
      if (button.disabled || !current(area) || activeRow !== row) return;
      button.disabled = true;
      message.textContent = "Saving...";
      const signal = AbortSignal.any([lifetime.signal, pending.signal, AbortSignal.timeout(15000)]);
      try {
        const receipt = await request("/api/medical?view=wellness-body-receipt", {
          method: "POST", body: { teamId, player: row.playerId, date: row.date }, signal,
        });
        if (!current(area) || activeRow !== row) return;
        if (!receipt?.ok || receipt.acknowledgedByMe !== true ||
          receipt.playerId !== row.playerId || receipt.date !== row.date) throw Error();
        confirmed();
      } catch (error) {
        if (!current(area) || activeRow !== row) return;
        if (error?.status === 401 || error?.status === 403) return close();
        message.textContent = "Could not confirm receipt. Try again.";
        button.disabled = false;
      }
    });
    return area;
  }

  function showQueue(rows) {
    if (visibleQueue && JSON.stringify(visibleQueue) === JSON.stringify(rows)) return;
    visibleQueue = rows;
    list.show(rows, (results, filtered) => drawRows(results, filtered, rows));
    status.textContent = rows.length ? "" : "No player reports in the last 30 days.";
  }

  async function load(row) {
    visibleQueue = null;
    if (!row) {
      checking?.abort();
      checking = undefined;
    }
    activeRow = row;
    pending?.abort();
    pending = new AbortController();
    const signal = AbortSignal.any([lifetime.signal, pending.signal, AbortSignal.timeout(15000)]);
    content.replaceChildren();
    list.clear();
    panel.classList.toggle("medical-reader-detail", Boolean(row));
    if (!row) {
      toolbar.replaceChildren();
      title.textContent = "";
      inbox.replaceChildren(list.header, status, list.results);
    }
    list.refresh.disabled = true;
    status.textContent = "Loading…";
    try {
      const data = await read(row, signal);
      if (!current() || signal.aborted) return;
      if (row) {
        content.append(buildReadOnlyMedicalReport(doc, data.report, receiptFor(row, data)));
        status.textContent = "";
      } else {
        showQueue(data);
        returnTo = undefined;
      }
      host.hidden = false;
    } catch (error) {
      if (!current() || signal.reason?.name === "AbortError") return;
      if (error?.status === 401 || error?.status === 403) return close();
      status.textContent = "Could not load player reports.";
    } finally {
      if (!signal.aborted || signal.reason?.name === "TimeoutError") list.refresh.disabled = false;
    }
  }
  list.refresh.addEventListener("click", () => load());
  async function resolveTeam(signal) {
    const identity = await request("/api/platform-identity", { signal });
    const user = identity?.actor;
    const team = identity?.scope?.teams?.find(t => t.id === user?.profile?.primaryTeamId && t.status === "active");
    const matches = team && (workspaceId === team.id || (workspaceId === "team-north-carolina-courage"
      && ["north-carolina-courage", "north-carolina-courage-first-team"].includes(team.slug)));
    if (!current() || !identity?.ok || user?.id !== actorId || user.role !== "admin" || user.status !== "active"
      || !matches || !uuidPattern.test(team.id)) throw Error();
    return team.id;
  }

  async function revalidate() {
    if (checking) return;
    const check = new AbortController();
    checking = check;
    const signal = AbortSignal.any([lifetime.signal, check.signal, AbortSignal.timeout(15000)]);
    try {
      if (await resolveTeam(signal) !== teamId) throw Error();
      const rows = await read(null, signal);
      signal.throwIfAborted();
      if (!current()) return close();
      if (!activeRow && visibleQueue) return showQueue(rows);
      const selected = rows.find(item => item.playerId === activeRow.playerId && item.date === activeRow.date);
      if (!selected) return close();
      title.textContent = selected.playerName;
      const dates = datesFor(selected, rows);
      if (dates.join() !== navigationDates.join()) {
        toolbar.lastElementChild.replaceWith(reportNavigation(selected, dates));
      }
    } catch {
      if (!check.signal.aborted) close();
    } finally {
      if (checking === check) checking = undefined;
    }
  }

  // A central refresh replaces the shell, not the user's choice of report or map view.
  function resume(nextHost, focused) {
    if ((!activeRow && !visibleQueue) || !current(nextHost) ||
        nextHost.closest('[data-workspace-view="medical-team"]') !== workspace) return false;
    host = nextHost;
    host.replaceChildren(panel);
    host.hidden = false;
    if (panel.contains(focused)) focused.focus({ preventScroll: true });
    void revalidate();
    return true;
  }

  async function open() {
    teamId = await resolveTeam(lifetime.signal);
    host.replaceChildren(panel);
    await load();
  }
  host.setAttribute("aria-busy", "true");
  open().catch(close).finally(() => host.removeAttribute("aria-busy"));
  return { close, resume };
}
