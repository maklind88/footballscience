import { readIdentity, resolveMedicalWellnessTeam } from "../medical/medical-wellness-modal-mount.mjs";
import { createMedicalWellnessRequest } from "../medical/medical-wellness-body-reports.mjs";
import { projectMedicalReports, reportDate } from "../medical/medical-wellness-body-report-model.mjs";
import { createMedicalWellnessPlayerMap } from "../medical/medical-wellness-heatmap.mjs";
import { createLoadPlanApi } from "../performance/performance-load-plan-api.mjs";
import { weekDates } from "../performance/performance-overview.mjs";
import { formatSleep, playerWellnessSummary } from "../wellness/player-wellness-summary.mjs";

const checkinStaffRoles = new Set(["admin", "club-admin", "team-admin", "performance"]);
const sharedSleepRoles = new Set(["medical", "performance", "admin"]);
const checkinTeams = new Set(["team-north-carolina-courage", "team-ncc-first"]);
const ratings = [
  ["sleepQuality", "Sleep quality"],
  ["fatigue", "Fatigue"],
  ["soreness", "Soreness"],
  ["stress", "Stress"],
];
const ratingPattern = /^[1-5] \/ 5$/;
const clubDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});
const dateLabel = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium" });

function node(doc, tag, text, className) {
  const element = doc.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function readDay(now) {
  const date = Object.fromEntries(clubDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${date.year}-${date.month}-${date.day}`;
}

function reportLabel(date) {
  return dateLabel.format(new Date(`${date}T00:00:00Z`));
}

// Separate, revocable read. Never merge device data into a submitted check-in.
async function readSharedSleep(playerId, token, signal, fetchImpl) {
  const response = await fetchImpl("/api/player-app?operation=oura-staff", {
    method: "GET", cache: "no-store", credentials: "same-origin", redirect: "error", referrerPolicy: "no-referrer",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "X-FS-Player-Id": playerId },
    signal,
  });
  if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "")) return;
  const data = await response.json();
  const sleep = data?.sleep;
  if (data?.ok !== true || sleep?.playerId !== playerId
    || !Number.isInteger(sleep.minutes) || sleep.minutes < 1 || sleep.minutes > 1440) return;
  return sleep;
}

function watchSharedSleep(host, { playerId, getAccessToken, signal, fetchImpl, isCurrent, now }) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const interval = 60000;
  const visible = () => isCurrent() && host.isConnected && !doc.hidden && !host.closest("[hidden]");
  let row, timer, pending, visibleDay;
  function clear() {
    win.clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    row?.remove();
    row = undefined;
  }
  async function refresh() {
    clear();
    if (!visible()) return;
    const day = readDay(now());
    pending = new AbortController();
    const request = AbortSignal.any([signal, pending.signal, AbortSignal.timeout(12000)]);
    const current = () => !request.aborted && visible() && readDay(now()) === day;
    let sleep;
    try {
      const token = await getAccessToken?.();
      if (!token || !current()) return;
      sleep = await readSharedSleep(playerId, token, request, fetchImpl);
    } catch { return; }
    if (!current() || sleep?.date !== day) return;
    row = node(doc, "p", "", "squad-wellness-date");
    row.append(node(doc, "strong", `Oura sleep · ${formatSleep(sleep.minutes)}`), ` · ${reportLabel(day)}`);
    host.prepend(row);

    // Only displayed readings renew. Never retain one through a failed recheck or club midnight.
    const time = now().getTime();
    timer = readDay(time + interval) === day
      ? win.setTimeout(refresh, interval)
      : win.setTimeout(clear, interval - time % interval);
  }
  function syncVisibility() {
    const day = visible() ? readDay(now()) : "";
    if (day === visibleDay) return;
    const resume = day && !visibleDay;
    visibleDay = day;
    if (resume) void refresh();
    else clear();
  }
  doc.addEventListener("visibilitychange", syncVisibility, { signal });
  signal.addEventListener("abort", clear, { once: true });
  syncVisibility();
  return syncVisibility;
}

function showRatings(host, checkin) {
  const doc = host.ownerDocument;
  if (!checkin) return showStatus(host, "No Player App check-in this week.");
  const summary = node(doc, "p", `Submitted for ${reportLabel(checkin.date)}`, "squad-wellness-date");
  const { sleep, score, average, comparison } = playerWellnessSummary(checkin);
  if (score) {
    summary.append(node(doc, "br"), node(doc, "strong", `Wellness ${score} / 5`));
    if (average) summary.append(` · Season avg. ${average} / 5 · ${comparison}`);
  }
  const list = node(doc, "dl", "", "squad-profile-facts squad-wellness-ratings");
  for (const [key, label] of ratings) {
    const item = doc.createElement("div");
    const value = node(doc, "dd", checkin[key]);
    if (key === "sleepQuality" && sleep) value.append(node(doc, "small", `Sleep duration ${sleep}`));
    item.append(node(doc, "dt", label), value);
    list.append(item);
  }
  host.replaceChildren(summary, list);
}

function showBodyReports(host, reports) {
  if (!reports.length) return showStatus(host, "No body reports in the last 30 days.");
  const doc = host.ownerDocument;
  const panel = node(doc, "div", "", "squad-wellness-body");
  const result = doc.createElement("div");
  function selectReport(report) {
    result.replaceChildren(report.sensations.length
      ? createMedicalWellnessPlayerMap({ reports: [report], document: doc })
      : node(doc, "p", "No symptoms reported."));
  }
  if (reports.length > 1) {
    const label = node(doc, "label", "", "squad-wellness-date");
    const select = doc.createElement("select");
    label.append(node(doc, "span", "Body report date"), select);
    for (const report of reports) {
      const option = node(doc, "option", reportLabel(report.date));
      option.value = report.date;
      select.append(option);
    }
    select.addEventListener("change", () => {
      const report = reports.find(({ date }) => date === select.value);
      if (report) selectReport(report);
    });
    panel.append(label);
  } else {
    panel.append(node(doc, "p", `Body report · ${reportLabel(reports[0].date)}`, "squad-wellness-date"));
  }
  panel.append(result);
  selectReport(reports[0]);
  host.replaceChildren(panel);
}

function showStatus(host, message, retry) {
  const doc = host.ownerDocument;
  const status = node(doc, "p", message, "squad-wellness-message");
  status.setAttribute("role", "status");
  host.replaceChildren(status);
  if (retry) {
    const button = node(doc, "button", "Try again", "squad-wellness-retry");
    button.type = "button";
    button.addEventListener("click", retry);
    host.append(button);
  }
}

export function createSquadPlayerWellnessMount({
  getCurrentUser, getTeamId, getAccessToken, fetchImpl = globalThis.fetch, now = () => new Date(),
}) {
  const requestReports = createMedicalWellnessRequest({ getAccessToken, fetchImpl });
  const checkinsApi = createLoadPlanApi(getAccessToken, fetchImpl);
  let disposeCurrent;

  async function readCheckin(playerId, signal) {
    const today = readDay(now());
    const week = weekDates(today);
    const days = new Set(week.filter((date) => date <= today));
    const data = await checkinsApi.readCheckins(week[0], playerId, signal);
    return data.wellness.filter((row) => row?.source === "player" && row.playerId === playerId
      && reportDate(row.date) && days.has(row.date)
      && ratings.every(([key]) => ratingPattern.test(row[key])))
      .sort((first, second) => second.date.localeCompare(first.date))[0];
  }

  return (section, playerId) => {
    disposeCurrent?.();
    if (!section || !playerId) return;
    const user = getCurrentUser();
    const teamId = getTeamId();
    const medical = user?.role === "medical";
    const performance = checkinTeams.has(teamId) && checkinStaffRoles.has(user?.role);
    if (!user?.id || user.status !== "active" || !teamId || (!medical && !performance)) return;
    const { id: actorId, role } = user;

    const view = section.closest('[data-workspace-view="player-profiles"]');
    const win = section.ownerDocument.defaultView;
    const host = section.querySelector("[data-squad-wellness-body]");
    if (!view?.classList.contains("is-active") || view.hidden || !win?.MutationObserver || !host) return;

    const controller = new AbortController();
    const { signal } = controller;
    function isCurrent() {
      const current = getCurrentUser();
      return !signal.aborted && section.isConnected && view.classList.contains("is-active") && !view.hidden
        && getTeamId() === teamId && current?.id === actorId && current.role === role && current.status === "active";
    }
    function dispose() {
      controller.abort();
      observer.disconnect();
      win.removeEventListener("platform:user-change", dispose);
      win.removeEventListener("pagehide", dispose);
      section.hidden = true;
      host.replaceChildren();
      if (disposeCurrent === dispose) disposeCurrent = undefined;
    }
    let syncSharedSleep;
    const observer = new win.MutationObserver(() => {
      if (!isCurrent()) dispose();
      else syncSharedSleep?.();
    });
    observer.observe(view, { attributes: true, attributeFilter: ["class", "hidden"], childList: true, subtree: true });
    win.addEventListener("platform:user-change", dispose);
    win.addEventListener("pagehide", dispose);
    disposeCurrent = dispose;
    section.hidden = false;

    async function load() {
      if (!isCurrent()) return dispose();
      showStatus(host, "Loading Player App check-in…");
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
      try {
        const token = await getAccessToken?.();
        if (!token || !isCurrent()) return dispose();
        if (medical) {
          const identity = await readIdentity(getAccessToken, fetchImpl, requestSignal);
          const medicalTeam = resolveMedicalWellnessTeam(identity, actorId, teamId);
          if (!medicalTeam || !isCurrent()) return dispose();
          const data = await requestReports({ teamId: medicalTeam, playerId, signal: requestSignal });
          if (!isCurrent()) return dispose();
          requestSignal.throwIfAborted();
          const reports = projectMedicalReports(data);
          if (!reports) throw new Error("Body reports unavailable");
          showBodyReports(host, reports.map(({ date, sensations }) => ({
            date, sensations: sensations.map(({ region, view, point }) => ({ region, view, point })),
          })));
        } else {
          const checkin = await readCheckin(playerId, requestSignal);
          if (!isCurrent()) return dispose();
          requestSignal.throwIfAborted();
          showRatings(host, checkin);
        }
        if (sharedSleepRoles.has(role) && checkinTeams.has(teamId)) {
          syncSharedSleep = watchSharedSleep(host, { playerId, getAccessToken, signal, fetchImpl, isCurrent, now });
        }
      } catch (error) {
        if (!isCurrent()) return dispose();
        if (error?.status === 401 || error?.status === 403) return dispose();
        showStatus(host, "Player App check-in could not be loaded.", () => { void load(); });
      }
    }

    void load();
  };
}
