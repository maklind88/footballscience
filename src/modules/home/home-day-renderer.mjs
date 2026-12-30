import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { formatHomeDate, isDateInHomeSeason } from "./home-season-dates.mjs";
import { homeIcon as icon } from "./home-icons.mjs";
import { renderDayBirthdays } from "./home-birthdays.mjs";

const dayLabel = new Intl.DateTimeFormat("en-GB", {
  weekday: "long", month: "long", day: "numeric", timeZone: "UTC",
});
const calendarDate = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
});
const badge = (name) => `<span class="home-symbol is-${name}">${icon(name)}</span>`;
const tick = `<span class="home-check" role="img" aria-label="Ended">${icon("check")}</span>`;
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dateHint = (value, date) => value && value !== date ? shortDate.format(new Date(value + "T00:00:00Z")) : "";

function activityLabel(item) {
  if (item.timing?.uncertain) return `${item.range} · ${item.timing.uncertain}`;
  return item.timing?.local?.label || item.range;
}

function meetingButton(day, technical) {
  const type = technical ? "technical" : "team";
  const name = technical ? "Technical Staff Meeting" : "Team Meeting";
  const glyph = technical ? "staff" : "meeting";
  const match = day.rows.find((item) => item.icon === glyph && (technical || /team|lagmöte/i.test(item.title)));
  const detail = match && !match.ended
    ? [dateHint(match.timing?.local?.start.date, day.date), activityLabel(match)].filter(Boolean).join(" · ")
    : "Presentation";
  return `<div class="dashboard-presentation-card is-${type}" data-dashboard-presentation-card
      data-dashboard-presentation-stack="${type}" data-dashboard-presentation-type="${type}">
    <button type="button" data-dashboard-open-presentation>
      ${badge(glyph)}
      <span class="home-copy"><strong>${name}</strong><small>${esc(detail)}</small>
        <span class="home-sr">Presentation Mode <time class="dashboard-presentation-date" datetime="${esc(day.date)}">${formatHomeDate(day.date)}</time></span>
      </span>${match?.ended ? tick : icon("right")}
    </button></div>`;
}

function heroActions(day, access) {
  const { main, date } = day;
  const training = main?.type === "training";
  const details = main && !day.platformOverview;
  const target = training && access.session ? `data-dashboard-open-session-date="${esc(date)}"`
    : details ? `data-home-activity="${main.index}"` : access.schedule ? `data-dashboard-open-schedule-date="${esc(date)}"` : "";
  if (!target) return "";
  if (main?.type === "match" && access.matchDate === date) {
    return `<button type="button" class="is-primary" data-home-pick="match-squad">Match squad ${icon("arrow")}</button>
      <button type="button" data-home-pick="starting-xi">Starting XI ${icon("right")}</button>`;
  }
  return `<button type="button" class="is-primary" ${target}>
      ${training && access.session ? "Open session" : details ? "View activity" : main ? "Open Schedule" : "Day schedule"} ${icon("arrow")}</button>
    ${training && access.period ? `<button type="button" data-dashboard-open-periodization-date="${esc(date)}">Periodization ${icon("go")}</button>` : ""}`;
}

function dateColumn(value) {
  const label = formatHomeDate(value);
  if (!label) return "";
  const parts = calendarDate.formatToParts(new Date(value + "T00:00:00Z"));
  const { weekday, day, month, year } = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `<time class="home-date" datetime="${esc(value)}" aria-label="${esc(label)}">
    <span>${weekday}</span><strong>${day}</strong><small>${month} ${year}</small>
  </time>`;
}

export function renderHomeFeature(day, access = {}) {
  const { main, date } = day;
  const title = main?.title || (access.schedule === false ? "Day overview" : "No activities");
  const kickOff = main?.type === "match" && main.time ? "Kick-off " : "";
  const detail = main?.ended ? tick : main ? `<span>${icon("clock")}${kickOff}${esc(activityLabel(main))}</span>` : "";
  const location = main?.location ? `<span class="home-feature-place">${icon("pin")}${esc(main.location)}</span>` : "";
  const actions = heroActions(day, access);
  return `<div class="home-banner">
      ${dateColumn(main?.timing?.local?.start.date || date)}
      <div class="home-feature-copy">
        <h2>${esc(title)}</h2>
        ${main ? `<div class="home-feature-info">${detail}${location}${main.planned ? "<small>Planned</small>" : ""}</div>` : ""}
        ${actions ? `<div class="home-actions">${actions}</div>` : ""}
      </div>
    </div>
    <div class="home-meetings">${meetingButton(day, false)}${meetingButton(day, true)}</div>`;
}

function renderRow(item, focus, date, code) {
  const status = item.ended ? "Ended" : item.ongoing ? "In progress" : focus ? "Up next" : "";
  const start = item.timing?.local?.start;
  const hint = dateHint(start?.date, date);
  const duration = item.timing?.uncertain ? "Schedule time" : item.duration ? item.duration + " min" : "";
  const time = item.ended ? tick : `<span class="home-timing">${esc(start?.time || item.time || item.range)}
    ${start && start.code !== code ? esc(start.code) : ""}
    ${hint ? `<small>${hint}</small>` : ""}${duration ? `<small>${duration}</small>` : ""}</span>`;
  const location = item.location || "";
  return `<button type="button" class="home-row${focus ? " is-next" : ""}${item.ended ? " is-ended" : ""}"
      data-home-activity="${item.index}" aria-haspopup="dialog"
      aria-label="${esc([item.title, hint, activityLabel(item), location, status].filter(Boolean).join(" · "))}">
    ${badge(item.icon)}<span class="home-copy"><strong>${esc(item.title)}</strong>
      ${location ? `<small>${esc(location)}</small>` : ""}</span>${time}
  </button>`;
}

export function renderHomeTimeline(day, remaining, season, todayValue, birthdays = []) {
  const { date, today, rows, focus, time, localNow } = day;
  const visible = remaining && today ? rows.filter((row) => !row.ended) : rows;
  const zone = (today && localNow) || rows.find(row => row.timing?.local)?.timing.local.start;
  const nowDate = dateHint(localNow?.date, date);
  const current = `<div class="home-now">Now · ${esc(localNow?.time || time)}${nowDate ? " · " + nowDate : ""}</div>`;
  const controls = today && rows.length
    ? `<button type="button" data-home-remaining>${remaining ? "Show full day" : `Remaining ${icon("clock")}`}</button>`
    : date !== todayValue && isDateInHomeSeason(todayValue, season) ? `<button type="button" data-dashboard-schedule-today>${icon("cal")} Today</button>` : "";
  const list = visible.map((row) => {
    const active = row === focus;
    return (active ? current : "") + renderRow(row, active, date, zone?.code);
  }).join("");
  const empty = day.loading ? "Loading day schedule…" : day.unavailable ? "Team agenda unavailable."
    : rows.length ? "No more activities today" : "No scheduled activities";
  const showNote = !visible.length && (!birthdays.length || day.loading || day.unavailable || rows.length);
  return `<div class="home-timeline-head">
      <strong>Day schedule${zone ? ` <span class="home-zone" title="Your time · ${esc(zone.name)}">${esc(zone.code)}</span>` : ""}</strong>
      ${birthdays.length ? `<button type="button" class="home-birthday-calendar" data-dashboard-open-birthday-calendar
        aria-label="Upcoming birthdays" title="Upcoming birthdays" aria-haspopup="dialog">${icon("cake")}</button>` : ""}
      ${controls}
    </div>
    <div class="home-timeline-date">
      <h2>${dayLabel.format(new Date(date + "T00:00:00Z")).replace(",", "")}</h2>
      <button type="button" data-home-step="-1" aria-label="Previous day" ${date === season?.startsOn ? "disabled" : ""}>${icon("prev")}</button>
      <button type="button" data-home-step="1" aria-label="Next day" ${date === season?.endsOn ? "disabled" : ""}>${icon("right")}</button>
    </div>
    ${day.syncWarning ? `<p class="home-agenda-warning" role="status">${esc(day.syncWarning)}</p>` : ""}
    <div class="home-day-list">
      ${renderDayBirthdays(birthdays, date < todayValue)}
      ${list}${today && !focus && rows.length ? current : ""}
      ${showNote ? `<p class="home-day-note">${empty}</p>` : ""}
    </div>`;
}

function activityTime(item, date) {
  const { local, schedule, uncertain } = item.timing || {};
  const status = item.ended ? "Ended" : item.ongoing ? "In progress" : item.planned ? "Planned" : "";
  if (uncertain) return `<p>${icon("clock")} Schedule time <strong>${esc(item.range)}</strong></p>
    <small>${esc(uncertain)} · Clock change. Confirm the time with your team.</small>`;
  if (!local) return `<p>${icon("clock")} ${status || "Time"}
    <strong>${esc(item.range)}${item.duration ? ` · ${item.duration} min` : ""}</strong></p>`;
  const { start, end, range } = local;
  const scheduleDate = dateHint(date, start.date);
  const endDate = dateHint(end.date, start.date);
  return `<div class="home-activity-time">
    <div class="home-time-heading">${icon("clock")} Your time
      <span>${status ? status + " · " : ""}${item.duration} min</span>
    </div>
    <div class="home-local-range">${esc(range)}
      ${start.code === end.code ? `<span class="home-zone">${esc(start.code)}</span>` : ""}
    </div>
    <div class="home-zone-name">${esc(start.name)}${endDate ? " · Ends " + endDate : ""}</div>
    ${schedule ? `<div class="home-schedule-time">
      <span>${icon("cal")} Schedule${scheduleDate ? " · " + scheduleDate : ""}</span>
      <strong>${esc(schedule.label)}</strong>
    </div>` : ""}
  </div>`;
}

export function renderActivity(day, item, access) {
  function jump(other, label) {
    if (!other) return "";
    const start = other.timing?.local?.start;
    const when = start ? [dateHint(start.date, item.timing?.local?.start.date || day.date), start.time, start.code]
      .filter(Boolean).join(" ") : other.timing?.uncertain ? "Schedule time" : other.time;
    return `<button type="button" data-home-activity="${other.index}">
      <small>${label} ${other.ended ? tick : esc(when)}</small>
      <span>${badge(other.icon)}${esc(other.title)}</span>
    </button>`;
  }
  return `<header>${badge(item.icon)}
      <div><small>${formatHomeDate(item.timing?.local?.start.date || day.date)}</small><h2 id="homeActivityName">${esc(item.title)}</h2></div>
      <button type="button" data-home-close aria-label="Close activity" autofocus>${icon("x")}</button>
    </header>
    ${activityTime(item, day.date)}
    ${item.location ? `<p class="home-event-location">${icon("pin")}${esc(item.location)}</p>` : ""}
    ${item.note ? `<p class="home-event-note">${esc(item.note)}</p>` : ""}
    <div class="home-day-hops">${jump(day.rows[item.index - 1], "Earlier")}${jump(day.rows[item.index + 1], "Next activity")}</div>
    <footer>
      ${item.type === "training" && access.session ? `<button type="button" data-dashboard-open-session-date="${esc(day.date)}">${icon(item.icon || "pitch")}Open session</button>` : ""}
      ${access.schedule ? `<button type="button" data-dashboard-open-schedule-date="${esc(day.date)}">${icon("cal")}Schedule ${icon("go")}</button>` : ""}
    </footer>`;
}
