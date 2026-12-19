import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { formatHomeDate, isDateInHomeSeason } from "./home-season-dates.mjs";
import { homeField, homeIcon as icon } from "./home-icons.mjs";

const dayLabel = new Intl.DateTimeFormat("en-GB", {
  weekday: "long", month: "long", day: "numeric", timeZone: "UTC",
});
const badge = (name) => `<span class="home-symbol is-${name}">${icon(name)}</span>`;
const tick = `<span class="home-check" role="img" aria-label="Ended">${icon("check")}</span>`;

function meetingButton(day, technical) {
  const type = technical ? "technical" : "team";
  const name = technical ? "Technical Staff Meeting" : "Team Meeting";
  const glyph = technical ? "staff" : "meeting";
  const match = day.rows.find((item) => item.icon === glyph && (technical || /team|lagmöte/i.test(item.title)));
  const detail = match && !match.ended ? match.range : "Presentation";
  return `<div class="dashboard-presentation-card is-${type}" data-dashboard-presentation-card
      data-dashboard-presentation-stack="${type}" data-dashboard-presentation-type="${type}">
    <button type="button" data-dashboard-open-presentation>
      ${badge(glyph)}
      <span class="home-copy"><strong>${name}</strong><small>${detail}</small>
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
    return `<button type="button" data-home-pick="match-squad">${icon("staff")}Match squad ${icon("arrow")}</button>
      <button type="button" data-home-pick="starting-xi">Starting XI ${icon("right")}</button>`;
  }
  return `<button type="button" ${target}>${badge(main?.icon || "cal")}
      ${training && access.session ? "Open session" : details ? "View activity" : main ? "Open Schedule" : "Day schedule"} ${icon("arrow")}</button>
    ${training && access.period ? `<button type="button" data-dashboard-open-periodization-date="${esc(date)}">Periodization ${icon("go")}</button>` : ""}`;
}

export function renderHomeFeature(day, access = {}) {
  const { main, date } = day;
  const title = main?.title || (access.schedule === false ? "Day overview" : "No activities");
  const detail = main?.ended ? tick : main ? icon("clock") + (main.type === "match" && main.time ? "Kick-off " : "") + esc(main.range) : "";
  return `<div class="home-banner">
      ${homeField}
      <div class="home-date">${icon("cal")}${formatHomeDate(date)}</div>
      <h2>${esc(title)}</h2>
      <div class="home-feature-info">${detail}${main?.planned ? "<small>Planned</small>" : ""}</div>
      <div class="home-actions">${heroActions(day, access)}</div>
    </div>
    <div class="home-meetings">${meetingButton(day, false)}${meetingButton(day, true)}</div>`;
}

export function renderHomeTools(calendar, leaderboard) {
  const birthday = calendar?.next || calendar?.items?.[0];
  const today = Number(birthday?.daysUntil) === 0 || birthday?.relativeLabel === "Today";
  const label = today ? `Today · ${birthday.name || "Player"}`
    : birthday ? `Next · ${birthday.dateLabel || birthday.nextBirthday}` : "View calendar";
  return `<div class="home-club-tools">${leaderboard}
    <button type="button" class="dashboard-birthday-card${today ? " has-birthday-today" : ""}" data-dashboard-open-birthday-calendar>
      ${icon("cake")}<span class="home-copy"><strong>Birthdays</strong><small>${esc(label)}</small></span>${icon("right")}
    </button></div>`;
}

function renderRow(item, focus) {
  const status = item.ended ? "Ended" : item.ongoing ? "In progress" : focus ? "Up next" : "";
  const time = item.ended ? tick : `<span class="home-timing">${esc(item.time || item.range)}
    ${item.duration ? `<small>${item.duration} min</small>` : ""}</span>`;
  const sub = item.ongoing ? "In progress" : item.note || (item.planned ? "Planned session" : item.source);
  return `<button type="button" class="home-row${focus ? " is-next" : ""}${item.ended ? " is-ended" : ""}"
      data-home-activity="${item.index}" aria-haspopup="dialog"
      aria-label="${esc([item.title, item.range, status].filter(Boolean).join(" · "))}">
    ${badge(item.icon)}<span class="home-copy"><strong>${esc(item.title)}</strong><small>${esc(sub)}</small></span>${time}
  </button>`;
}

export function renderHomeTimeline(day, remaining, season, todayValue) {
  const { date, today, rows, focus, time, zone } = day;
  const visible = remaining && today ? rows.filter((row) => !row.ended) : rows;
  const current = `<div class="home-now" title="${esc(zone || "Local time")}">Now · ${time}</div>`;
  const controls = today && rows.length
    ? `<button type="button" data-home-remaining>${remaining ? "Show full day" : `Remaining ${icon("clock")}`}</button>`
    : date !== todayValue && isDateInHomeSeason(todayValue, season) ? `<button type="button" data-dashboard-schedule-today>${icon("cal")} Today</button>` : "";
  const list = visible.map((row) => {
    const active = row === focus;
    return (active ? current : "") + renderRow(row, active);
  }).join("");
  const empty = day.loading ? "Loading day schedule…" : day.unavailable ? "Team agenda unavailable."
    : rows.length ? "No more activities today" : "No scheduled activities";
  return `<div class="home-timeline-head"><strong>Day schedule</strong>${controls}</div>
    <div class="home-timeline-date">
      <h2>${dayLabel.format(new Date(date + "T00:00:00Z")).replace(",", "")}</h2>
      <button type="button" data-home-step="-1" aria-label="Previous day" ${date === season?.startsOn ? "disabled" : ""}>${icon("prev")}</button>
      <button type="button" data-home-step="1" aria-label="Next day" ${date === season?.endsOn ? "disabled" : ""}>${icon("right")}</button>
    </div>
    <div class="home-day-list">
      ${list}${today && !focus && rows.length ? current : ""}
      ${visible.length ? "" : `<p class="home-day-note">${empty}</p>`}
    </div>`;
}

export function renderActivity(day, item, access) {
  function jump(other, label) {
    if (!other) return "";
    return `<button type="button" data-home-activity="${other.index}">
      <small>${label} ${other.ended ? tick : esc(other.time)}</small>
      <span>${badge(other.icon)}${esc(other.title)}</span>
    </button>`;
  }
  return `<header>${badge(item.icon)}
      <div><small>${formatHomeDate(day.date)}</small><h2 id="homeActivityName">${esc(item.title)}</h2></div>
      <button type="button" data-home-close aria-label="Close activity" autofocus>${icon("x")}</button>
    </header>
    <p>${icon("clock")} ${item.ended ? "Ended" : item.ongoing ? "In progress" : item.planned ? "Planned" : "Time"}
      <strong>${esc(item.range)}${item.duration ? ` · ${item.duration} min` : ""}</strong></p>
    ${day.zone ? `<small>${esc(day.zone)}</small>` : ""}
    ${item.note ? `<p class="home-event-note">${esc(item.note)}</p>` : ""}
    <div class="home-day-hops">${jump(day.rows[item.index - 1], "Earlier")}${jump(day.rows[item.index + 1], "Next activity")}</div>
    <footer>
      ${item.type === "training" && access.session ? `<button type="button" data-dashboard-open-session-date="${esc(day.date)}">${icon("pitch")}Open session</button>` : ""}
      ${access.schedule ? `<button type="button" data-dashboard-open-schedule-date="${esc(day.date)}">${icon("cal")}Schedule ${icon("go")}</button>` : ""}
    </footer>`;
}
