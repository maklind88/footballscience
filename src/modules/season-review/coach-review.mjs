import { displayDate, e, select } from "./ui.mjs";
import { icon } from "./visuals.mjs";
import { answers, dayProgress, participants, reminderPrompt, responseOverview } from "./coach-responses.mjs";

const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = key => monthFormat.format(new Date(key + "-01T00:00:00Z"));
const monthKey = day => day.date.slice(0, 7);
const denied = () => Object.assign(new Error("Reader access unavailable"), { status: 403 });

async function coachRequest(context, teamId, season, date, signal, send = false) {
  const token = await context.getAuthToken();
  if (!token || signal.aborted || !context.isCurrent()) throw denied();
  const query = new URLSearchParams({ teamId, view: "coaches" });
  if (!send) {
    query.set("from", season.startsOn);
    query.set("to", season.endsOn);
  }
  if (date) query.set("date", date);
  const response = await fetch("/api/session-reflections?" + query, {
    cache: "no-store", credentials: "omit", redirect: "error",
    headers: { Authorization: "Bearer " + token, ...(send ? { "Content-Type": "application/json" } : {}) },
    ...(send ? { method: "POST", body: JSON.stringify({ teamId, date, action: "remind-pending" }) } : {}),
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
  });
  if ([401, 403].includes(response.status)) throw denied();
  if (!response.ok) throw Object.assign(new Error("Unable to retrieve reflections"), { status: response.status });
  const data = await response.json();
  if (!data?.ok || data.teamId !== teamId || data.userId !== context.actorId || (date && date !== data.date)) throw denied();
  if (send) {
    if (!Number.isSafeInteger(data.reminded) || data.reminded < 0) throw new Error("Reminder unavailable.");
    return data.reminded;
  }
  const inSeason = value => typeof value === "string" && value >= season.startsOn && value <= season.endsOn;
  if (data.view !== "coaches" || !Array.isArray(data.coaches) || !Array.isArray(data.days) ||
      data.days.some(day => !inSeason(day.date) || !Array.isArray(day.names) ||
        (day.tracked && (!data.overview || !Array.isArray(day.pending)))) ||
      (data.days.length && !data.days.some(day => day.date === data.date)) ||
      (!data.days.length && (data.date || data.coaches.length))) throw new Error("Unexpected training day");
  return data;
}

function dayList(days, date, coach) {
  return days.map((day, i) => `
    ${i && monthKey(days[i - 1]) === monthKey(day) ? "" : `<h3>${monthLabel(monthKey(day))}</h3>`}
    <button type="button" data-sr-coach-day="${e(day.date)}" ${date === day.date ? 'aria-current="date"' : ""}>
      <strong>${displayDate(day.date)}</strong>${dayProgress(day, coach)}
    </button>`).join("");
}

// Keep replies in this view only. Never send answer text to the reminder service,
// the owner's private journal, search, exports or persisted workspace state.
export function mountCoachReview(root, context, model, season, chooseSeason) {
  const lifetime = new AbortController();
  const options = { signal: lifetime.signal };
  let request;
  let days = [];
  let date = "";
  let coach = "";
  let month = "";
  let entries;
  let overview = false;
  let unavailable = false;
  let sending = false;
  let feedback = "";
  const current = () => !lifetime.signal.aborted && context.isCurrent() && root.isConnected;
  const activeDay = () => days.find(day => day.date === date);

  function renderDay() {
    const panel = root.querySelector("[data-sr-day-answers]");
    const day = activeDay();
    if (entries && day?.tracked) {
      const open = new Set([...panel.querySelectorAll("details[open]")].map(el => el.dataset.srAuthor));
      panel.innerHTML = responseOverview(day, days, entries, coach);
      for (const el of panel.querySelectorAll("[data-sr-author]")) el.open = open.has(el.dataset.srAuthor);
      panel.querySelector("[data-sr-reminder]").textContent = feedback;
      return;
    }
    const selected = entries?.filter(item => !coach || item.name === coach);
    panel.innerHTML = `<h2>${icon("calendar")}${displayDate(date)}</h2>` +
      (!selected ? '<p role="status">Loading reflections…</p>' : selected.length ? selected.map(answers).join("")
        : '<p role="status">No reflections match these filters.</p>');
  }

  function renderFilters() {
    const names = [...new Set(days.flatMap(participants))].sort((a, b) => a.localeCompare(b));
    const months = [...new Set(days.map(monthKey))].map(key => [key, monthLabel(key)]);
    const seasons = model.seasons.map(item => [item.id, item.label]);
    if (!names.includes(coach)) coach = "";
    if (!months.some(([key]) => key === month)) month = "";
    root.innerHTML = `<header class="sr-panel sr-between">
      <div><h2>Training reflections</h2><small data-sr-day-count></small></div>
      <div class="sr-coach-filters">
        ${seasons.length > 1 ? select("season", "Season", seasons, season.id) : ""}
        ${days.length ? select("coach", "Coach", names, coach, "All coaches") +
          select("month", "Month", months, month, "All months") : ""}
      </div>
    </header>
    ${unavailable ? '<p role="status">Response tracking unavailable. Showing saved reflections only.</p>' : ""}
    <div class="sr-coach-layout">
      <div class="sr-compact-day"></div>
      <aside class="sr-panel" aria-label="Training days"></aside>
      <section class="sr-panel" data-sr-day-answers aria-live="polite"></section>
    </div>`;
  }

  function filter() {
    const matches = days.filter(day => (!coach || participants(day).includes(coach)) && (!month || monthKey(day) === month));
    root.querySelector("[data-sr-day-count]").textContent = matches.length + (matches.length === 1 ? " training day" : " training days");
    const list = root.querySelector("aside");
    const compact = root.querySelector(".sr-compact-day");
    compact.hidden = !matches.length;
    list.hidden = !matches.length;
    if (!matches.length) {
      request?.abort();
      entries = null;
      date = "";
      const message = days.length ? "No training days match these filters." :
        overview ? "Completed training days will appear here, even before the first response." :
          "No coach reflections saved for this season.";
      root.querySelector("[data-sr-day-answers]").innerHTML = `<p role="status">${message}</p>`;
      return;
    }
    const target = matches.some(day => day.date === date) ? date : matches[0].date;
    compact.innerHTML = select("training-day", "Training day", matches.map(day => [
      day.date, displayDate(day.date) + (day.tracked ? " · " + day.names.length + " of " + participants(day).length + " completed" : ""),
    ]), target);
    list.innerHTML = dayList(matches, target, coach);
    const row = list.querySelector('[aria-current="date"]');
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (top < 0 || top + row.offsetHeight > list.clientHeight) list.scrollTop += top - list.clientHeight / 3;
    if (target === date) renderDay();
    else void load(target);
  }

  function fail(error) {
    days = [];
    entries = null;
    coach = month = date = feedback = "";
    overview = unavailable = false;
    root.innerHTML = `<div class="sr-panel sr-between"><p role="alert">${error.status === 403
      ? "Access to coach reflections is no longer available." : "Could not load training reflections."}</p>
      <button type="button" data-sr-coach-retry>Try again</button></div>`;
  }

  async function load(target = "", quiet = false) {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    if (!quiet) {
      entries = null;
      feedback = "";
      date = target;
      if (date) {
        root.querySelector('[name="training-day"]').value = date;
        for (const row of root.querySelectorAll("[data-sr-coach-day]")) {
          if (row.dataset.srCoachDay === date) row.setAttribute("aria-current", "date");
          else row.removeAttribute("aria-current");
        }
        renderDay();
      } else root.innerHTML = '<p class="sr-panel" role="status">Loading training days…</p>';
    }
    try {
      const data = await coachRequest(context, model.teamId, season, target, signal);
      if (signal.aborted || !current()) return;
      if (quiet && JSON.stringify(data.days) === JSON.stringify(days) &&
          JSON.stringify(data.coaches) === JSON.stringify(entries) && !!data.overview === overview) return;
      entries = data.coaches;
      if (target && !overview && !unavailable && !data.overview && !data.overviewUnavailable) return renderDay();
      const rebuild = !target || !!data.overviewUnavailable !== unavailable || days.length !== data.days.length ||
        days.some((day, i) => day.date !== data.days[i].date ||
          participants(day).sort().join("\n") !== participants(data.days[i]).sort().join("\n"));
      days = data.days;
      date = data.date || "";
      overview = !!data.overview;
      unavailable = !!data.overviewUnavailable;
      if (rebuild) renderFilters();
      filter();
    } catch (error) {
      if (!signal.aborted && current()) fail(error);
    } finally {
      if (request?.signal === signal) request = null;
    }
  }

  async function remind() {
    if (sending || coach || !activeDay()?.pending?.length) return;
    const panel = root.querySelector("[data-sr-reminder]");
    if (!panel?.querySelector("[data-sr-send-reminder]")) return;
    sending = true;
    panel.textContent = "Sending reminder…";
    const controls = root.querySelectorAll("button,select");
    for (const el of controls) el.disabled = true;
    try {
      const count = await coachRequest(context, model.teamId, season, date, lifetime.signal, true);
      feedback = count ? `Reminder sent to ${count} ${count === 1 ? "coach" : "coaches"} on Home.` : "Everyone has responded.";
    } catch (error) {
      if (error.status === 403 && current()) return fail(error);
      feedback = error.status === 429 ? "A reminder was just sent. Please wait a minute." :
        error.status === 409 ? "The training day changed. Check the list again." : "Could not confirm the reminder. Please try again.";
    } finally {
      sending = false;
      for (const el of controls) el.disabled = false;
    }
    if (current()) {
      renderDay();
      void load(date, true);
    }
  }

  root.addEventListener("change", ({ target }) => {
    if (!current() || sending) return;
    if (target.name === "season") {
      const next = model.seasons.find(item => item.id === target.value);
      if (next) chooseSeason(next);
      return;
    }
    if (target.name === "training-day") return void load(target.value);
    if (target.name === "coach") coach = target.value;
    if (target.name === "month") month = target.value;
    feedback = "";
    filter();
  }, options);
  root.addEventListener("click", ({ target }) => {
    if (!current() || sending) return;
    if (target.closest("[data-sr-coach-retry]")) return void load();
    if (target.closest("[data-sr-remind]") && !coach && activeDay()?.pending?.length) {
      request?.abort();
      const panel = root.querySelector("[data-sr-reminder]");
      panel.innerHTML = reminderPrompt(activeDay());
      panel.querySelector("[data-sr-cancel-reminder]").focus();
      return;
    }
    if (target.closest("[data-sr-cancel-reminder]")) {
      root.querySelector("[data-sr-reminder]").replaceChildren();
      root.querySelector("[data-sr-remind]").focus();
      return;
    }
    if (target.closest("[data-sr-send-reminder]")) return void remind();
    const row = target.closest("[data-sr-coach-day]");
    if (row && row.dataset.srCoachDay !== date) void load(row.dataset.srCoachDay);
  }, options);
  function refresh() {
    if (current() && !document.hidden && (overview || unavailable) && !request && !sending &&
        !root.querySelector("[data-sr-send-reminder]")) void load(date, true);
  }
  const timer = setInterval(refresh, 45000);
  document.addEventListener("visibilitychange", refresh, options);
  window.addEventListener("focus", refresh, options);
  void load();
  return () => {
    lifetime.abort();
    clearInterval(timer);
    request?.abort();
    entries = null;
    days = [];
  };
}
