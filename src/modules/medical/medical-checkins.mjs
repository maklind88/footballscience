import { resolveMedicalWellnessTeam } from "./medical-wellness-modal-mount.mjs";
import { resolveReaderTeam } from "./medical-wellness-reader.mjs";
import { projectMedicalReports, uuidPattern } from "./medical-wellness-body-report-model.mjs";
import { buildReadOnlyMedicalReport } from "./medical-wellness-body-report-view.mjs";
import { checkinSquad } from "./medical-checkin-period.mjs";
import { createCheckinList } from "./medical-checkin-list.mjs";
import { createAvailabilityCheckins } from "./medical-availability-checkins.mjs";

export function mountCheckins(host, { workspace, win, getCurrentUser, getWorkspaceTeamId, getRoster, request }) {
  const doc = host.ownerDocument;
  const { id, role } = getCurrentUser() || {};
  const workspaceId = getWorkspaceTeamId();
  const clinical = role === "medical";
  if (!workspace || !win?.MutationObserver || !uuidPattern.test(id) || (!clinical && role !== "admin")) return;
  const scope = win.footballScienceCentralState?.getReadScope?.();
  const life = new AbortController();
  const { signal } = life;
  const current = () => {
    const user = getCurrentUser();
    return !signal.aborted && host.isConnected && !workspace.hidden && workspace.classList.contains("is-active")
      && scope === win.footballScienceCentralState?.getReadScope?.() && workspaceId === getWorkspaceTeamId()
      && user?.id === id && user.role === role && user.status === "active";
  };
  if (!current()) return;
  const observer = new win.MutationObserver(() => { if (!current()) close(); });
  observer.observe(workspace, { attributes: true, attributeFilter: ["class", "hidden"], childList: true });
  let teamId, pending, detail, list, signature, active;
  const compact = host.dataset.medicalWellnessTeam === "compact";
  const roster = compact ? createAvailabilityCheckins(workspace, readDay) : null;
  let timer;
  function close() {
    if (signal.aborted) return;
    life.abort();
    win.clearTimeout(timer);
    roster?.clear();
    observer.disconnect();
    host.replaceChildren();
    host.hidden = true;
  }
  win.addEventListener("pagehide", close, { signal });
  win.addEventListener("platform:user-change", event => {
    const user = event.detail?.user;
    if (!current() || (user && (user.id !== id || user.role !== role || user.status !== "active"))) close();
    else void refresh();
  }, { signal });

  async function readDay(playerId, date, controller) {
    const query = new URLSearchParams({ view: clinical ? "wellness-body-reports" : "wellness-body-reader",
      teamId, player: playerId });
    if (!clinical) query.set("date", date);
    const path = clinical ? "/api/performance-load-plan?" : "/api/medical?";
    try {
      const data = await request(path + query, {
        signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(15000)]),
      });
      if (!current() || controller.signal.aborted) return;
      const matches = projectMedicalReports(data)?.filter(report => report.date === date);
      if (!data.ok || ((!clinical || data.playerId !== undefined) && data.playerId !== playerId)
        || matches?.length !== 1 || !matches[0].sensations.length) throw Error();
      return matches[0];
    } catch (error) {
      if (!current() || controller.signal.aborted) return;
      if ([401, 403].includes(error.status)) return close();
      throw error;
    }
  }

  function back() {
    active = null;
    detail?.abort();
    list.element.hidden = false;
    pane.hidden = true;
    pane.replaceChildren();
  }
  const pane = doc.createElement("div");
  pane.className = "medical-reader-detail";
  function open(member, trigger, days, initialDate) {
    active = member;
    list.element.hidden = true;
    pane.hidden = false;
    const header = doc.createElement("div");
    header.className = "ci-bar";
    const exit = doc.createElement("button");
    exit.type = "button";
    exit.className = "ci-icon ci-back";
    exit.title = "Back to check-ins";
    exit.setAttribute("aria-label", exit.title);
    exit.addEventListener("click", () => {
      back();
      const target = trigger.isConnected ? trigger : list.findPlayer(member.playerId);
      target?.focus();
    });
    const title = doc.createElement("h3");
    title.textContent = member.playerName;
    const picker = doc.createElement("select");
    picker.setAttribute("aria-label", "Player check-in date");
    for (const day of days) {
      const date = new Date(day.date + "T00:00:00Z").toLocaleDateString("en-GB",
        { day: "numeric", month: "short", timeZone: "UTC" });
      const description = day.mode === "missing" ? "No report" : day.mode === "none" ? "No symptoms" :
        Math.max(...day.symptoms.map(s => s.intensity)) + "/10";
      picker.add(new win.Option(date + " · " + description, day.date));
    }
    picker.value = initialDate;
    const content = doc.createElement("div");
    content.className = "ci-reader";
    header.append(exit, title, picker);
    pane.replaceChildren(header, content);
    exit.focus({ preventScroll: true });
    header.scrollIntoView({ block: "nearest" });
    async function read() {
      detail?.abort();
      const controller = detail = new AbortController();
      const date = picker.value;
      const selected = days.find(day => day.date === date);
      const message = doc.createElement("p");
      message.setAttribute("role", "status");
      message.textContent = selected.mode === "missing" ? "No medical report for this date." :
        selected.mode === "none" ? "No symptoms reported" : "Loading report…";
      content.replaceChildren(message);
      if (selected.mode !== "reported") return;
      try {
        const report = await readDay(member.playerId, date, controller);
        if (report) content.replaceChildren(buildReadOnlyMedicalReport(doc, report));
      } catch {
        if (!current() || controller.signal.aborted) return;
        message.textContent = "Could not load this report.";
        const retry = doc.createElement("button");
        retry.type = "button";
        retry.textContent = "Try again";
        retry.addEventListener("click", read);
        message.append(" ", retry);
      }
    }
    picker.addEventListener("change", read);
    void read();
  }

  async function refresh() {
    pending?.abort();
    const controller = pending = new AbortController();
    const options = { signal: AbortSignal.any([controller.signal, signal, AbortSignal.timeout(15000)]) };
    host.setAttribute("aria-busy", "true");
    try {
      const identity = await request("/api/platform-identity", options);
      if (!current() || controller.signal.aborted) return;
      const resolve = clinical ? resolveMedicalWellnessTeam : resolveReaderTeam;
      const team = resolve(identity, id, workspaceId);
      if (!team || (teamId && teamId !== team)) return close();
      teamId = team;
      const data = await request("/api/medical?view=wellness-body-checkins&teamId=" + teamId, options);
      if (!current() || controller.signal.aborted) return;
      const squad = checkinSquad(data, teamId, getRoster());
      if (compact) return roster.show(squad, data);
      const key = JSON.stringify([data.from, data.today, data.queue, squad.map(member => member.playerId)]);
      if (list && key === signature) return;
      const previous = list;
      list = createCheckinList(doc, squad, data, { open, refresh, state: previous?.state });
      signature = key;
      const samePlayer = active && squad.find(member => member.playerId === active.playerId);
      if (samePlayer && samePlayer.playerName === active.playerName && active.since === samePlayer.since
        && previous.today === data.today && JSON.stringify(active.days) === JSON.stringify(samePlayer.days)) {
        list.element.hidden = true;
        previous.element.replaceWith(list.element);
        return;
      }
      back();
      host.replaceChildren(list.element, pane);
      host.hidden = false;
    } catch (error) {
      if (!current() || controller.signal.aborted) return;
      if ([401, 403].includes(error.status)) return close();
      if (compact) return roster.clear();
      detail?.abort();
      active = null;
      list = null;
      const alert = doc.createElement("div");
      alert.className = "ci-bar";
      alert.setAttribute("role", "status");
      const retry = doc.createElement("button");
      retry.type = "button";
      retry.textContent = "Try again";
      retry.addEventListener("click", refresh);
      alert.append("Player check-ins unavailable.", retry);
      host.replaceChildren(alert);
      host.hidden = false;
    } finally {
      if (pending === controller) host.removeAttribute("aria-busy");
    }
  }
  if (compact) timer = win.setTimeout(refresh, 300);
  else void refresh();
  // Keep the selected period and open report across same-scope shell refreshes.
  function resume(next, focused) {
    if (next.dataset.medicalWellnessTeam !== host.dataset.medicalWellnessTeam) return false;
    if (compact) {
      if (host !== next || !current()) return false;
      if (pending && !host.hasAttribute("aria-busy")) void refresh();
      return true;
    }
    if (!list || next.closest('[data-workspace-view="medical-team"]') !== workspace) return false;
    const previous = host;
    host = next;
    if (!current()) return false;
    if (previous !== next) {
      host.replaceChildren(...previous.childNodes);
      if (focused && host.contains(focused)) focused.focus({ preventScroll: true });
    }
    host.hidden = false;
    void refresh();
    return true;
  }
  return { close, resume };
}
