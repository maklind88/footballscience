import { personalHistoryPrompts } from "../home/home-reflections.mjs";
import { displayDate, e, select } from "./ui.mjs";
import { icon } from "./visuals.mjs";

const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const writtenAt = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York",
});
const monthLabel = key => monthFormat.format(new Date(key + "-01T00:00:00Z"));
const monthKey = day => day.date.slice(0, 7);
const denied = () => Object.assign(new Error("Reader access unavailable"), { status: 403 });

async function readDay(context, teamId, season, date, signal) {
  const token = await context.getAuthToken();
  if (!token || signal.aborted || !context.isCurrent()) throw denied();
  const query = new URLSearchParams({ teamId, view: "coaches", from: season.startsOn, to: season.endsOn });
  if (date) query.set("date", date);
  const response = await fetch("/api/session-reflections?" + query, {
    cache: "no-store", credentials: "omit", redirect: "error", headers: { Authorization: "Bearer " + token },
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
  });
  if ([401, 403].includes(response.status)) throw denied();
  if (!response.ok) throw new Error("Could not load reflections");
  const data = await response.json();
  if (!data?.ok || data.view !== "coaches" || data.teamId !== teamId || data.userId !== context.actorId) throw denied();
  const inSeason = value => typeof value === "string" && value >= season.startsOn && value <= season.endsOn;
  if (!Array.isArray(data.coaches) || !Array.isArray(data.days) ||
      data.days.some(day => !inSeason(day.date) || !Array.isArray(day.names)) ||
      (date && date !== data.date) || (data.days.length && !data.days.some(day => day.date === data.date)) ||
      (!data.days.length && (data.date || data.coaches.length))) throw new Error("Unexpected training day");
  return data;
}

function answers({ name, entries }, index) {
  return `<details class="sr-coach-answer"${index ? "" : " open"}>
    <summary>${e(name)}</summary>
    ${entries.map(entry => `<article>
      <small>${e(writtenAt.format(entry.at))}</small>
      <dl>${personalHistoryPrompts(entry).map(([key, prompt]) => `<dt>${e(prompt)}</dt><dd>${e(entry[key])}</dd>`).join("")}</dl>
    </article>`).join("")}
  </details>`;
}

function dayList(days, date, coach) {
  return days.map((day, i) => `
    ${i && monthKey(days[i - 1]) === monthKey(day) ? "" : `<h3>${monthLabel(monthKey(day))}</h3>`}
    <button type="button" data-sr-coach-day="${e(day.date)}" ${date === day.date ? 'aria-current="date"' : ""}>
      <strong>${displayDate(day.date)}</strong>${coach ? "" : `<small>${e(day.names.join(" · "))}</small>`}
    </button>`).join("");
}

// This is a session reader. Never add its answers to the owner's private journal,
// search, exports, reminders, edit commands or persisted workspace state.
export function mountCoachReview(root, context, model, season, chooseSeason) {
  const lifetime = new AbortController();
  let request;
  let days = [];
  let date = "";
  let coach = "";
  let month = "";
  let entries;
  const current = () => !lifetime.signal.aborted && context.isCurrent() && root.isConnected;

  function renderDay() {
    const panel = root.querySelector("[data-sr-day-answers]");
    const selected = entries?.filter(item => !coach || item.name === coach);
    panel.innerHTML = `<h2>${icon("calendar")}${displayDate(date)}</h2>` +
      (!selected ? '<p role="status">Loading reflections…</p>' : selected.length ? selected.map(answers).join("")
        : '<p role="status">No reflections match these filters.</p>');
  }

  function renderFilters() {
    const names = [...new Set(days.flatMap(d => d.names))].sort((a, b) => a.localeCompare(b));
    const months = [...new Set(days.map(monthKey))].map(key => [key, monthLabel(key)]);
    const seasons = model.seasons.map(item => [item.id, item.label]);
    root.innerHTML = `<header class="sr-panel sr-between">
      <div><h2>Training reflections</h2><small data-sr-day-count></small></div>
      <div class="sr-coach-filters">
        ${seasons.length > 1 ? select("season", "Season", seasons, season.id) : ""}
        ${days.length ? select("coach", "Coach", names, coach, "All coaches") +
          select("month", "Month", months, month, "All months") : ""}
      </div>
    </header>
    <div class="sr-coach-layout">
      <aside class="sr-panel" aria-label="Training days"></aside>
      <section class="sr-panel" data-sr-day-answers aria-live="polite"></section>
    </div>`;
  }

  function filter() {
    const matches = days.filter(day => (!coach || day.names.includes(coach)) && (!month || monthKey(day) === month));
    root.querySelector("[data-sr-day-count]").textContent = matches.length + (matches.length === 1 ? " training day" : " training days");
    const list = root.querySelector("aside");
    list.hidden = !matches.length;
    if (!matches.length) {
      request?.abort();
      entries = null;
      date = "";
      root.querySelector("[data-sr-day-answers]").innerHTML = `<p role="status">${days.length
        ? "No reflections match these filters." : "No coach reflections saved for this season."}</p>`;
      return;
    }
    const target = matches.some(day => day.date === date) ? date : matches[0].date;
    list.innerHTML = dayList(matches, target, coach);
    const row = list.querySelector('[aria-current="date"]');
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (top < 0 || top + row.offsetHeight > list.clientHeight) list.scrollTop += top - list.clientHeight / 3;
    if (target === date) renderDay();
    else void load(target);
  }

  async function load(target = "") {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    entries = null;
    date = target;
    if (date) {
      for (const row of root.querySelectorAll("[data-sr-coach-day]")) {
        if (row.dataset.srCoachDay === date) row.setAttribute("aria-current", "date");
        else row.removeAttribute("aria-current");
      }
      renderDay();
    } else root.innerHTML = '<p class="sr-panel" role="status">Loading training days…</p>';
    try {
      const data = await readDay(context, model.teamId, season, target, signal);
      if (signal.aborted || !current()) return;
      entries = data.coaches;
      if (target) return renderDay();
      days = data.days;
      date = data.date || "";
      renderFilters();
      filter();
    } catch (error) {
      if (signal.aborted || !current()) return;
      days = [];
      entries = null;
      coach = month = "";
      root.innerHTML = `<div class="sr-panel sr-between"><p role="alert">${error.status === 403
        ? "Access to coach reflections is no longer available." : "Could not load training reflections."}</p>
        <button type="button" data-sr-coach-retry>Try again</button></div>`;
    }
  }

  root.addEventListener("change", ({ target }) => {
    if (!current()) return;
    if (target.name === "season") {
      const next = model.seasons.find(item => item.id === target.value);
      if (next) chooseSeason(next);
      return;
    }
    if (target.name === "coach") coach = target.value;
    if (target.name === "month") month = target.value;
    filter();
  }, { signal: lifetime.signal });
  root.addEventListener("click", ({ target }) => {
    if (!current()) return;
    if (target.closest("[data-sr-coach-retry]")) return void load();
    const row = target.closest("[data-sr-coach-day]");
    if (row && row.dataset.srCoachDay !== date) void load(row.dataset.srCoachDay);
  }, { signal: lifetime.signal });
  void load();
  return () => {
    lifetime.abort();
    request?.abort();
    entries = null;
    days = [];
  };
}
