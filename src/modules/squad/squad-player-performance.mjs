import { loadMetrics } from "../performance/performance-load-plan.mjs";
import { createLoadPlanApi } from "../performance/performance-load-plan-api.mjs";
import { dateLabel, isValidDate, weekDates } from "../performance/performance-overview.mjs";
import { deltaText, formatGpsValue, gpsSummaryMetrics } from "../performance/performance-week-gps.mjs";
import { readSquadArchiveSeasonGps, seasonGpsMetrics } from "./squad-archive-season-gps.mjs";
import { formatSquadAvailabilityPeriod } from "./squad-availability-period.mjs";

const checkinRoles = new Set(["admin", "club-admin", "team-admin", "performance"]);
const readRoles = new Set([...checkinRoles, "coach", "medical"]);
const performanceTeams = new Set(["team-north-carolina-courage", "team-ncc-first"]);
const numberLabel = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const clubDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });

function element(doc, tag, text, className) {
  const node = doc.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function statusNodes(doc, message, retry) {
  const status = element(doc, "p", message, "squad-performance-message");
  status.setAttribute("role", "status");
  if (!retry) return [status];
  const button = element(doc, "button", "Try again", "squad-performance-retry");
  button.type = "button";
  button.addEventListener("click", retry);
  return [status, button];
}

function showStatus(host, message, retry) {
  host.replaceChildren(...statusNodes(host.ownerDocument, message, retry));
}

function sumMeasured(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
}

function getGpsMetrics(rows) {
  const comparable = rows.map(gpsSummaryMetrics);
  return loadMetrics.map((metric) => {
    const values = comparable.map((record) => record[metric.key]).filter(Number.isFinite);
    return { metric, total: sumMeasured(values), count: values.length };
  });
}

const isMeasure = (value) => Number.isFinite(value) && value >= 0;
const sessionLabel = (count) => `${count} ${count === 1 ? "session" : "sessions"}`;

function resolveBaseline(saved, history, key) {
  if (isMeasure(saved?.[key])) return { value: saved[key], source: "Saved" };
  if (history?.status !== "ready") return {};
  const prior = history.metrics[key];
  const count = Number.isSafeInteger(prior?.count) && prior.count > 0 ? prior.count : 0;
  if (count >= history.minimumSessions && isMeasure(prior.average)) {
    return { value: prior.average, source: `GPS history · ${sessionLabel(count)}` };
  }
  return { source: `${sessionLabel(count)} found` };
}

function renderBaseline(host, { saved, metrics, sample, history, message, retry, seasonRange }) {
  const doc = host.ownerDocument;
  const table = element(doc, "table", "", "squad-performance-baseline-table");
  const head = table.createTHead().insertRow();
  for (const label of ["Metric", "Week avg.", "Baseline", "Difference"]) {
    const header = element(doc, "th", label);
    header.scope = "col";
    head.append(header);
  }
  const body = table.createTBody();
  for (const { metric, total, count } of metrics) {
    const average = !sample && count ? total / count : null;
    const { value, source } = resolveBaseline(saved, history, metric.key);
    const row = body.insertRow();
    const header = element(doc, "th", metric.short);
    header.scope = "row";
    row.append(header);
    const actual = row.insertCell();
    actual.append(element(doc, "strong", formatGpsValue(average, metric)));
    if (average !== null) actual.append(element(doc, "small", sessionLabel(count)));
    const reference = row.insertCell();
    reference.append(element(doc, "strong", formatGpsValue(value, metric)));
    if (source) reference.append(element(doc, "small", source));
    row.insertCell().textContent = average === null ? "—" : deltaText(average, value, metric) || "—";
  }
  const note = element(doc, "p", "Per session.", "squad-performance-message");
  if (history?.status === "ready") {
    const format = { day: "numeric", month: "short" };
    const through = dateLabel(history.through, { ...format, year: "numeric" });
    const from = dateLabel(history.from, history.from.slice(0, 4) !== history.through.slice(0, 4) ? { ...format, year: "numeric" } : format);
    note.textContent = `Per session · GPS history ${from} – ${through} · Minimum ${sessionLabel(history.minimumSessions)} per metric.`;
  } else if (seasonRange) {
    note.textContent = "Per session · Comparison with the player's saved baseline or GPS history before this week.";
  }
  host.replaceChildren(table, note, ...(message ? statusNodes(doc, message, retry) : []));
}

function renderGps(host, gpsActuals, rows, metrics, retry) {
  if (gpsActuals?.status === "not-connected") return showStatus(host, "GPS is not connected for this team.");
  if (gpsActuals?.status !== "ready" || !Array.isArray(gpsActuals.rows)) {
    return showStatus(host, "GPS could not be loaded.", retry);
  }
  if (!rows.length) return showStatus(host, "No linked GPS data for this week.");

  const doc = host.ownerDocument;
  const measure = (value, unit) => Number.isFinite(value) ? `${numberLabel.format(value)} ${unit}` : "—";
  const data = metrics.map(({ metric, total }) => [metric.name, formatGpsValue(total, metric)]);
  const speeds = rows.map(({ metrics }) => metrics.maxSpeed).filter(Number.isFinite);
  data.push(
    ["Max speed", measure(speeds.length ? Math.max(...speeds) : null, "km/h")],
    ["HML distance", measure(sumMeasured(rows.map(({ metrics }) => metrics.hml).filter(Number.isFinite)), "m")],
    ["GPS time", measure(sumMeasured(rows.map(({ sessionDurationMinutes }) => sessionDurationMinutes).filter(Number.isFinite)), "min")],
  );
  const list = element(doc, "dl", "", "squad-profile-facts squad-performance-metrics");
  for (const [label, value] of data) {
    const fact = doc.createElement("div");
    fact.append(element(doc, "dt", label), element(doc, "dd", value));
    list.append(fact);
  }
  const count = `${rows.length} recorded ${rows.length === 1 ? "session" : "sessions"}`;
  const differentZones = rows.some((row) => ["hsr", "sprint"].some((key) =>
    Number.isFinite(row.metrics[key]) && !row.comparable?.includes(key)));
  const scopeNote = differentZones ? " · HSR and sprint totals use matching speed zones." : "";
  const notes = element(doc, "p", `${gpsActuals.sample === true ? "Example GPS data · " : ""}${count}${scopeNote}`, "squad-performance-message");
  host.replaceChildren(list, notes);
}

function renderRpe(host, { activities, rpe }, playerId, days) {
  const schedule = new Map(activities.filter((activity) => activity?.id && days.has(activity.date))
    .map((activity) => [activity.id, activity]));
  const rows = rpe.filter((row) => row?.playerId === playerId && Number.isInteger(row.rating)
    && row.rating >= 0 && row.rating <= 10 && days.has(row.date) && schedule.get(row.activityId)?.date === row.date)
    .sort((first, second) => second.date.localeCompare(first.date));
  if (!rows.length) return showStatus(host, "No RPE responses for this week.");

  const doc = host.ownerDocument;
  const list = element(doc, "ul", "", "squad-performance-rpe-list");
  list.setAttribute("role", "list");
  for (const { date, rating, activityId } of rows) {
    const row = doc.createElement("li");
    const event = doc.createElement("div");
    const time = element(doc, "time", dateLabel(date));
    time.dateTime = date;
    event.append(element(doc, "strong", schedule.get(activityId).title || "Activity"), time);
    row.append(event, element(doc, "b", `${rating} / 10`));
    list.append(row);
  }
  host.replaceChildren(list);
}

function renderSeasonGps(host, result) {
  if (result.status === "not-connected") return showStatus(host, "GPS is not connected for this team.");
  if (!result.sessions) return showStatus(host, "No linked GPS data for this season.");
  const doc = host.ownerDocument;
  const list = element(doc, "dl", "", "squad-profile-facts squad-performance-metrics");
  for (const metric of seasonGpsMetrics) {
    const fact = doc.createElement("div");
    fact.append(element(doc, "dt", metric.name), element(doc, "dd", formatGpsValue(result.totals[metric.key], metric)));
    list.append(fact);
  }
  const note = element(doc, "p", `${sessionLabel(result.sessions)} with GPS · HSR and sprint use matching speed zones.`,
    "squad-performance-message");
  host.replaceChildren(list, note);
}

export function createSquadPlayerPerformanceMount({
  getCurrentUser, getScope, getTeamId, getAccessToken, fetchImpl = globalThis.fetch, now = () => new Date(),
}) {
  let mounted;

  return (section, playerId, archivedAt = "", archiveSeason) => {
    const previous = mounted;
    previous?.dispose();
    if (!section || !playerId) return;
    const user = getCurrentUser?.();
    if (!user?.id || user.status !== "active" || !readRoles.has(user.role)) return;
    const teamId = getTeamId(user);
    if (!performanceTeams.has(teamId)) return;

    const host = section.closest("[data-workspace-view]");
    const win = section.ownerDocument.defaultView;
    if (!host?.classList.contains("is-active") || section.parentElement?.closest("[hidden]") || !win?.MutationObserver) return;

    const scope = getScope();
    const archived = Number.isFinite(Date.parse(archivedAt));
    const currentDate = clubDate.format(now());
    const archiveDate = archived ? clubDate.format(new Date(archivedAt)) : "";
    const seasonRange = archived ? archiveSeason?.range : undefined;
    const today = [archiveDate || currentDate, currentDate, seasonRange?.through || currentDate].sort()[0];
    const from = seasonRange?.from || "";
    const key = JSON.stringify([scope, user.role, playerId, archivedAt, from, today]);
    const dateInput = section.querySelector("[data-squad-performance-date]");
    const isAllowedDate = (date) => isValidDate(date) && date >= from && date <= today;
    const initialDate = isAllowedDate(dateInput.value) ? dateInput.value : today;
    let week = previous?.key === key ? previous.week : weekDates(initialDate)[0];
    const displayedDay = () => week < from ? from : week;
    const range = section.querySelector("[data-squad-performance-range]");
    const gps = section.querySelector("[data-squad-performance-gps]");
    const baseline = section.querySelector("[data-squad-performance-baseline]");
    const rpe = section.querySelector("[data-squad-performance-rpe]");
    const rpeLink = section.querySelector("[data-squad-performance-checkins]");
    const seasonGps = section.querySelector("[data-squad-performance-season-gps]");
    const canReadRpe = checkinRoles.has(user.role);
    const lift = section.querySelector("[data-squad-performance-lift]");
    if (lift) {
      lift.hidden = archived || !canReadRpe || user.playerOnly || Boolean(win.platformAuthStore?.isDevMode?.());
      if (!lift.hidden) lift.href = `?${new URLSearchParams({
        workspace: "lift", performancePlayer: playerId, performanceDate: currentDate,
      })}`;
      else lift.removeAttribute("href");
    }
    let request;
    const seasonRequest = new AbortController();

    const isCurrent = () => {
      const actor = getCurrentUser?.();
      return mounted === state && section.isConnected && !section.parentElement?.closest("[hidden]") && host.classList.contains("is-active")
        && actor?.id === user.id && actor.role === user.role && actor.status === "active"
        && getTeamId(actor) === teamId && getScope() === scope;
    };
    function dispose() {
      if (mounted !== state) return;
      mounted = undefined;
      request?.abort();
      seasonRequest.abort();
      observer.disconnect();
      dateInput.removeEventListener("change", selectWeek);
      win.removeEventListener("platform:user-change", dispose);
      win.removeEventListener("pagehide", dispose);
      section.hidden = true;
      gps.replaceChildren();
      baseline.replaceChildren();
      rpe.replaceChildren();
      seasonGps?.replaceChildren();
    }
    const state = { key, get week() { return week; }, dispose };
    const observer = new win.MutationObserver(() => { if (!isCurrent()) dispose(); });
    observer.observe(host, { attributes: true, attributeFilter: ["class", "hidden"], childList: true, subtree: true });
    win.addEventListener("platform:user-change", dispose);
    win.addEventListener("pagehide", dispose);
    mounted = state;

    function loadSeason() {
      if (!seasonGps || !seasonRange || !isCurrent()) return;
      const { signal } = seasonRequest;
      const api = createLoadPlanApi(getAccessToken, fetchImpl);
      showStatus(seasonGps, "Loading season GPS…");
      void readSquadArchiveSeasonGps(api, seasonRange, playerId, signal).then((result) => {
        if (isCurrent() && !signal.aborted) renderSeasonGps(seasonGps, result);
      }, () => {
        if (isCurrent() && !signal.aborted) showStatus(seasonGps, "Season GPS could not be loaded.", loadSeason);
      });
    }

    function load() {
      if (!isCurrent()) return dispose();
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      const dates = weekDates(week);
      const scopedDates = dates.filter((date) => date >= from && date <= today);
      const days = new Set(scopedDates);
      range.textContent = seasonRange
        ? formatSquadAvailabilityPeriod({ startDate: scopedDates[0], endDate: scopedDates.at(-1) })
        : `${dateLabel(dates[0])} – ${dateLabel(dates.at(-1))}, ${dates.at(-1).slice(0, 4)}`;
      if (rpeLink && !archived) rpeLink.href = `?${new URLSearchParams({
        workspace: "performance-room", performancePlan: "checkins", performancePlayer: playerId, performanceDate: week,
      })}`;

      const api = createLoadPlanApi(getAccessToken, (url, init) =>
        fetchImpl(url, { ...init, signal: AbortSignal.any([init.signal, signal]) }));
      const show = (body, label, data, paint, onError) => {
        showStatus(body, `Loading ${label}…`);
        void data.then((result) => {
          if (isCurrent() && !signal.aborted) paint(body, result, playerId, days);
        }).catch(() => {
          if (!isCurrent() || signal.aborted) return;
          showStatus(body, `${label} could not be loaded.`, load);
          onError?.();
        });
      };
      showStatus(baseline, "Loading player baseline…");
      const weekly = archived ? api.readArchivedWeek(week, playerId, signal, { range: seasonRange }) : api.read(week);
      show(gps, "GPS", weekly, (body, { gpsActuals, records }) => {
        const rows = gpsActuals?.status === "ready" && Array.isArray(gpsActuals.rows)
          ? gpsActuals.rows.filter((row) => row?.playerId === playerId && row.metrics) : [];
        const metrics = getGpsMetrics(rows);
        renderGps(body, gpsActuals, rows, metrics, load);
        const saved = records.find((record) => record?.kind === "baseline" &&
          record.subjectKey === `player:${playerId}` && record.activityId === "")?.targets;
        const data = { saved, metrics, sample: gpsActuals?.sample === true, seasonRange };
        if (loadMetrics.every(({ key }) => isMeasure(saved?.[key]))) {
          renderBaseline(baseline, data);
          return;
        }
        const stillVisible = () => isCurrent() && !signal.aborted;
        const loadHistory = () => {
          if (!stillVisible()) return;
          renderBaseline(baseline, { ...data, message: "Calculating baseline from GPS history…" });
          void api.readGpsPlayerBaseline(week, playerId, signal, { archived }).then((history) => {
            if (!stillVisible()) return;
            const message = history.status === "not-connected" ? "GPS history is not connected for this team." : "";
            renderBaseline(baseline, { ...data, history, message });
          }, () => {
            if (stillVisible()) renderBaseline(baseline, { ...data, message: "GPS history could not be loaded.", retry: loadHistory });
          });
        };
        loadHistory();
      }, () => showStatus(baseline, "Player baseline could not be loaded."));
      if (canReadRpe) show(rpe, "RPE", api.readCheckins(week, playerId, signal, { archived, range: seasonRange }), renderRpe);
    }

    function selectWeek() {
      const value = dateInput.value;
      if (!isAllowedDate(value)) {
        dateInput.value = displayedDay();
        return;
      }
      week = weekDates(value)[0];
      dateInput.value = displayedDay();
      load();
    }
    dateInput.value = displayedDay();
    if (from) dateInput.min = from;
    dateInput.max = today;
    dateInput.addEventListener("change", selectWeek);
    rpe.closest("section").hidden = !canReadRpe;

    void Promise.resolve().then(() => getAccessToken?.()).then((token) => {
      if (!isCurrent()) return dispose();
      if (!token) return dispose();
      section.hidden = false;
      loadSeason();
      load();
    }, dispose);
  };
}
