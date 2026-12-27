import { defaultEscapeHtml as text } from "../../core/default-escape-html.mjs";
import { dayStatus, label, monday, outsidePlan, shift, weekday, weekDays } from "./rehab-calendar.mjs";

const within = (day, plan) => day < plan.startDate ? plan.startDate : day > plan.endDate ? plan.endDate : day;
const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

function weekPicker(plan, rows, date, today) {
  const start = monday(date);
  const arrow = (action, title, disabled) => `<button type="button" class="agenda-arrow" data-agenda="${action}"
    title="${title}" aria-label="${title}" ${disabled ? "disabled" : ""}></button>`;
  const buttons = weekDays.map((name, index) => {
    const day = shift(start, index);
    const outside = outsidePlan(day, plan);
    const row = rows.get(day);
    const [kind, status] = outside ? ["outside", "Outside plan"] : dayStatus(row, day, today);
    const count = row?.exercises.length || 0;
    const description = `${name} ${label(day)}, ${status}${count ? `, ${count} exercise${count === 1 ? "" : "s"}` : ""}`;
    return `<button type="button" class="agenda-day" data-state="${kind}" data-agenda="${day}" title="${description}"
      aria-label="${description}" aria-pressed="${date === day}" ${today === day ? 'aria-current="date"' : ""} ${outside ? "disabled" : ""}>
      <span>${name}</span><b>${Number(day.slice(-2))}</b><small>${outside || kind === "empty" ? "" : status}</small>
    </button>`;
  }).join("");
  return `<div class="agenda-controls">
      <h3>${month.format(new Date(date))}</h3>
      <div>
        ${arrow("previous", "Previous week", start <= plan.startDate)}
        <button type="button" data-agenda="today" ${outsidePlan(today, plan) ? "disabled" : ""}>Today</button>
        ${arrow("next", "Next week", shift(start, 6) >= plan.endDate)}
      </div>
    </div>
    <div role="group" aria-label="Rehab week" class="agenda-week">${buttons}</div>`;
}

function movement(exercise) {
  const response = exercise.response;
  const problem = response?.state === "issue";
  const done = response?.state === "done";
  const state = problem ? (response.reviewedAt ? "Problem reviewed" : "Problem") : done ? "Done" : "Planned";
  const detail = [exercise.area, exercise.note].filter(Boolean).join(" · ");
  return `<li>
    <div><strong>${text(exercise.name)}</strong>${detail ? `<small>${text(detail)}</small>` : ""}</div>
    <b>${text(exercise.dose || "Dose missing")}</b>
    <span class="${problem && !response.reviewedAt ? "issue" : done ? "done" : ""}">${state}</span>
  </li>`;
}

function daySummary(plan, row, date, today) {
  const exercises = row?.exercises || [];
  const [kind, status] = dayStatus(row, date, today);
  const title = date === today ? "Today" : weekDays[weekday(date)];
  const done = exercises.filter(x => x.response?.state === "done").length;
  const empty = kind === "empty";
  const description = exercises.length ? `${done} of ${exercises.length} completed` :
    empty ? "No exercises scheduled" : status;
  const open = empty && date >= today ? "Plan this day" : "Open rehab program";
  return `<div class="agenda-summary">
      <div aria-live="polite"><h3>${title} &middot; ${label(date)}</h3><p>${description}</p></div>
      <button type="button" class="player-rehab-open" data-medical-open-program-detail="${text(plan.id)}" data-rx-open="${date}">${open}</button>
    </div>
    ${exercises.length ? `<ol class="agenda-list">${exercises.map(movement).join("")}</ol>` : ""}`;
}

// The program editor owns all changes. This view reads its schedule, never the template list.
export function mountRehabAgenda(host, plan, clinicalDate, request, current, signal, selection) {
  const target = { playerId: plan.playerId, planId: plan.id };
  const active = () => host.isConnected && current();
  let today = clinicalDate;
  let staffOnly = false;
  let date = within(selection.date || today, plan);
  let rows;
  let retry;
  const templates = host.parentElement.querySelector(".player-rehab-templates");
  if (templates) templates.open = false;

  function display(focus) {
    selection.date = date;
    host.innerHTML = weekPicker(plan, rows, date, today) + daySummary(plan, rows.get(date), date, today)
      + (staffOnly ? "<p>Staff only · Player account not connected</p>" : "");
    if (focus) {
      const button = host.querySelector(`[data-agenda="${focus}"]:enabled`) || host.querySelector('[aria-pressed="true"]');
      button?.focus({ preventScroll: true });
    }
  }

  async function load(selected, focus) {
    if (host.ariaBusy === "true") return;
    host.ariaBusy = "true";
    if (!rows) host.innerHTML = '<p role="status">Loading schedule...</p>';
    let first = monday(selected);
    const readWeek = () => request({ ...target, first, last: shift(first, 6) });
    try {
      let result = await readWeek();
      if (!active()) return;
      today = result.today;
      // The server's player day can differ from the browser date near midnight.
      const next = selection.date ? selected : within(today, plan);
      if (monday(next) !== first) {
        first = monday(next);
        result = await readWeek();
        if (!active()) return;
      }
      staffOnly = result.connected === false;
      rows = new Map(result.days.filter(day => day.playerId === target.playerId && day.planId === target.planId)
        .map(day => [day.day, day]));
      date = next;
      retry = null;
      display(focus);
    } catch {
      if (!active()) return;
      retry = selected;
      host.innerHTML = `<div class="agenda-summary"><strong role="alert">Schedule unavailable</strong>
        <button type="button" data-agenda="retry">Retry</button></div>`;
    } finally {
      host.ariaBusy = "false";
    }
  }

  host.addEventListener("click", event => {
    const key = event.target.closest("button[data-agenda]")?.dataset.agenda;
    if (!key || !active() || host.ariaBusy === "true") return;
    if (key === "retry") return void load(retry, "today");
    const selected = key === "previous" ? shift(date, -7) : key === "next" ? shift(date, 7) : key === "today" ? today : key;
    const next = within(selected, plan);
    if (monday(next) !== monday(date)) return void load(next, key);
    date = next;
    display(key);
  }, { signal });
  void load(date);
}
