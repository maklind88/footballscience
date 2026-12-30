import { defaultEscapeHtml as escape } from "../../core/default-escape-html.mjs";
import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { formatScheduleDateValue, parseScheduleDateValue } from "../schedule/events.mjs";
import { hoursDialog, renderHours } from "./academy-hours-renderer.mjs";
import { duration, formatHours, hoursLabel } from "./academy-hours.mjs";
import { bufferDays, visibleDays } from "./academy-week-scroll.mjs";

const paths = {
  hours: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  previous: "m15 6-6 6 6 6", next: "m9 6 6 6-6 6", expand: "m6 9 6 6 6-6", close: "m6 6 12 12M6 18 18 6",
  available: "m5 12 4.5 4.5L19 7", unknown: "M6 12h12",
  unavailable: "M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0ZM6 6l12 12",
  calendar: "M8 2v4M16 2v4M3 9h18M6 4h12a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z",
  players: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  session: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM12 5v14M3 12h4m10 0h4M14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
};
paths.scheduled = paths.calendar + "m2.5 11 2.4 2.3 4.9-5";

function icon(type) {
  return `<svg class="academy-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[type]}"/></svg>`;
}

const labels = { available: "Available", scheduled: "Scheduled", unavailable: "Unavailable", unknown: "Not set" };
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", weekday: "long", month: "long" });
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
const rangeFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const countPlayers = count => `${count} player${count === 1 ? "" : "s"}`;

export function moveDate(iso, offset) {
  const date = parseScheduleDateValue(iso);
  date.setDate(date.getDate() + offset);
  return formatScheduleDateValue(date);
}

export function weekDays(model, selected, first) {
  const offset = (parseScheduleDateValue(selected).getDay() + 6) % 7;
  return calendarDays(model, first || moveDate(selected, -offset), visibleDays);
}

export function dateRange(first, last) {
  return rangeFormat.formatRange(parseScheduleDateValue(first), parseScheduleDateValue(last));
}

function calendarDays(model, first, count) {
  return Array.from({ length: count }, (_, i) => {
    const date = moveDate(first, i);
    const event = model.days[date];
    const states = model.players.map(p => p.days?.[date]?.status);
    const scheduled = states.filter(state => state === "scheduled").length;
    return {
      date, training: event?.training === true, time: event?.time, label: event?.label || "",
      day: weekday.format(parseScheduleDateValue(date)), scheduled,
      available: scheduled + states.filter(state => state === "available").length,
    };
  });
}

function timeOf(day) {
  const match = day.training && /^([01]\d|2[0-3]):([0-5]\d)/.exec(day.time || "");
  if (!match) return escape(day.label || (day.training ? "Training" : "–"));
  const hour = Number(match[1]);
  return `<span class="academy-long-time">${hour % 12 || 12}:${match[2]} ${hour < 12 ? "AM" : "PM"}</span><span class="academy-short-time">${match[0]}</span>`;
}

function playerName(player) {
  const initials = player.name.trim().split(/\s+/).map(part => part[0]).filter(Boolean);
  const src = playerPortraitUrl(player);
  const photo = /^(https:\/\/|\/(?!\/)|assets\/)/i.test(src) ? `<img src="${escape(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : "";
  return `<div class="academy-person">
    <span class="academy-avatar" aria-hidden="true">${escape(initials.length > 1 ? initials[0] + initials.at(-1) : initials[0])}${photo}</span>
    <div><strong>${escape(player.name)}</strong><small>${escape(player.position || "Academy")}</small></div>
  </div>`;
}

function control(action, content, attrs = "") {
  return `<button type="button" data-academy="${action}" ${attrs}>${content}</button>`;
}

export function playerMenuButton(model) {
  const label = model.players.length || !model.canEdit ? countPlayers(model.players.length) : "Add players";
  return control("players", icon("players") + label + icon("expand"), 'aria-haspopup="dialog"');
}

function chooseYear(year) {
  const options = Array.from({ length: 11 }, (_, i) => Number(year) + i - 5)
    .filter(value => value >= 1000 && value <= 9999)
    .map(value => `<option ${value === Number(year) ? "selected" : ""}>${value}</option>`);
  return `<select aria-label="Choose year" data-academy-date>${options.join("")}</select>`;
}

function toolbar(days, selected, view, year) {
  const hours = view === "hours";
  const range = year || (hours ? new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(parseScheduleDateValue(selected))
    : dateRange(days[0].date, days.at(-1).date));
  const step = year ? "year" : hours ? "month" : "week";
  const picker = year ? chooseYear(year) : `<input type="${hours ? "month" : "date"}" aria-label="Choose ${step}"
    value="${hours ? selected.slice(0, 7) : escape(selected)}" min="${hours ? "1000-02" : "1000-01-08"}"
    max="${hours ? "9999-12" : "9999-12-24"}" data-academy-date>`;
  return `<div class="academy-toolbar">
    <div class="academy-date">
      ${control("previous", icon("previous"), 'aria-label="Previous ' + step + '"')}
      <label>${icon("calendar")}<span data-academy-range>${range}</span>${year ? icon("expand") : ""}${picker}</label>
      ${control("next", icon("next"), 'aria-label="Next ' + step + '"')}
      ${control("today", year ? "This year" : "Today")}
    </div>
    <div class="academy-switch" role="group" aria-label="Academy view">
      ${control("week", icon("calendar") + "Week", `aria-pressed="${view === "week"}"`)}
      ${control("sessions", icon("session") + "Sessions", `aria-pressed="${view === "sessions"}"`)}
      ${control("hours", icon("hours") + "Hours", `aria-pressed="${hours}"`)}
    </div>
  </div>`;
}

function head(day, today) {
  const date = parseScheduleDateValue(day.date);
  const text = `<span>${day.day} <b>${date.getDate()}</b></span><small>${timeOf(day)}</small>`;
  const link = control("day", text, `data-date="${day.date}" aria-label="View session on ${dayFormat.format(date)}"`);
  return `<th scope="col" data-date="${day.date}" class="${day.training ? "" : "academy-off"}" ${today === day.date ? 'aria-current="date"' : ""}>${day.training ? link : text}</th>`;
}

function entry(player, date) {
  const record = player.days?.[date];
  const status = Object.hasOwn(labels, record?.status) ? record.status : "unknown";
  return { status, reason: status === "unavailable" ? record?.reason || "" : "" };
}

function availability(player, day, canEdit, forSession = false) {
  const { status, reason } = entry(player, day.date);
  const type = forSession && status === "scheduled" ? "available" : status;
  const title = [player.name, dayFormat.format(parseScheduleDateValue(day.date)), labels[type], reason].filter(Boolean).join(" · ");
  const shortReason = reason.replace(/^ECNL Showcase$/i, "ECNL").replace(/^U16 NT camp$/i, "U16 camp");
  const detail = forSession ? reason || labels[type] : shortReason || (type === "scheduled" ? labels.scheduled : "");
  const label = icon(type) + (detail ? `<span>${escape(detail)}</span>` : "") + (forSession && canEdit ? icon("expand") : "");
  const args = `class="academy-status academy-${type}" title="${escape(title)}" aria-label="${escape(title)}"`;
  if (!canEdit) return `<span role="img" ${args}>${label}</span>`;
  return control("edit", label, `${args} aria-haspopup="dialog" data-player="${escape(player.id)}" data-date="${day.date}"`);
}

export function weekRows(model, first) {
  const days = calendarDays(model, moveDate(first, -bufferDays), visibleDays + bufferDays * 2);
  const rows = model.players.map(player => `<tr><th scope="row">${playerName(player)}</th>${days.map(day =>
    `<td class="${day.training ? "" : "academy-off"}">${availability(player, day, model.canEdit)}</td>`).join("")}</tr>`).join("");
  const summary = (label, key) => `<tr><th scope="row">${icon(key === "scheduled" ? key : "players")}${label}</th>
    ${days.map(day => `<td>${day.training || day[key] ? day[key] : "–"}</td>`).join("")}</tr>`;
  return `<thead><tr><th scope="col">Player</th>${days.map(day => head(day, model.today)).join("")}</tr></thead>
    <tbody>${rows}</tbody><tfoot>${summary("Can train", "available")}${summary("Scheduled", "scheduled")}</tfoot>`;
}

function week(model, days) {
  const first = days[0].date;
  const legend = Object.entries(labels).map(([value, label]) =>
    `<span><i class="academy-${value}">${icon(value)}</i>${label}</span>`).join("");
  return `<div class="academy-card">
    <div class="academy-summary"><h2>Training availability</h2><div class="academy-key">${legend}</div></div>
    <div class="academy-week-scroll" tabindex="0" role="region" aria-label="Scroll training dates horizontally">
      <table class="academy-matrix" aria-label="Academy training availability">
        ${weekRows(model, first)}
      </table>
    </div>
  </div>`;
}

function sessionPlayer(player, day, canEdit) {
  const { status } = entry(player, day.date);
  const ready = status === "available" || status === "scheduled";
  const checked = status === "scheduled";
  return `<tr>
    <th scope="row">${playerName(player)}</th>
    <td>${availability(player, day, canEdit, true)}</td>
    <td><label class="academy-check"><input type="checkbox" data-academy-book data-player="${escape(player.id)}" data-date="${day.date}"
      aria-label="Schedule ${escape(player.name)} on ${day.day} ${Number(day.date.slice(-2))}" ${checked ? "checked" : ""} ${canEdit && ready ? "" : "disabled"}></label></td>
  </tr>`;
}

function hoursSummary(span) {
  if (span?.absent) return "<small>Hours · Absent</small>";
  const minutes = duration(span);
  return minutes ? `<small>Hours · ${hoursLabel(span)} · ${formatHours(minutes)}</small>`
    : "<small>Hours · Waiting for training times</small>";
}

function sessions(model, days, selected) {
  const options = days.filter(day => day.training);
  if (!options.length) return '<div class="academy-card academy-empty">No training sessions this week.</div>';
  const current = options.find(day => day.date >= selected) || options.at(-1);
  const nav = options.map(day => {
    const count = `${day.available} can train · ${day.scheduled} scheduled`;
    const text = `<span><b>${day.day} ${Number(day.date.slice(-2))}</b>${timeOf(day)}</span><small>${count}</small>`;
    return control("day", text, `data-date="${day.date}" aria-pressed="${current === day}"`);
  }).join("");
  return `<div class="academy-sessions">
    <div class="academy-days" role="group" aria-label="Training days">${nav}</div>
    <div class="academy-card">
      <div class="academy-summary">
        <div><h2>${dayFormat.format(parseScheduleDateValue(current.date))}</h2>
          <small>${timeOf(current)} · ${current.scheduled} of ${current.available} scheduled</small>
          ${hoursSummary(model.scheduledHours?.[current.date])}</div>
        ${model.canOpenSession ? control("open", "Open in Sessions" + icon("next"), `data-date="${current.date}"`) : ""}
      </div>
      <table class="academy-list" aria-label="Session players"><thead><tr>
        <th scope="col">Player</th><th scope="col">Availability</th><th scope="col"><span>Scheduled</span><span>Plan</span></th>
      </tr></thead><tbody>${model.players.map(player => sessionPlayer(player, current, model.canEdit)).join("")}</tbody></table>
    </div>
  </div>`;
}

const guestHint = "<small>To add a new player, create a training guest in Squad Room first.</small>";

export function renderAcademy(model, selected, view, report, expanded, firstDate) {
  const days = weekDays(model, selected, view === "week" ? firstDate : undefined);
  if (view === "hours") return toolbar(days, selected, view, report.year) +
    renderHours(report, expanded, model.canEdit, { playerName, control, icon });
  if (!model.players.length) return toolbar(days, selected, view) + `<div class="academy-card academy-empty"><h2>No academy players yet</h2>
    ${model.canEdit && model.guests.length ? control("players", "Add from Training guests") : ""}
    ${model.canEdit ? guestHint : ""}</div>`;
  return toolbar(days, selected, view) + (view === "sessions" ? sessions(model, days, selected) : week(model, days));
}

export function editHours(report, playerId, date) {
  return hoursDialog(report, playerId, date, { dialog, control });
}

function dialog(title, subtitle, content) {
  return `<div class="academy-summary"><div><h2 id="academy-heading">${escape(title)}</h2>
      <small>${escape(subtitle)}</small></div>${control("close", icon("close"), 'aria-label="Close"')}</div>
    ${content}<div role="alert" class="academy-error"></div>`;
}

export function playerDialog(model) {
  const ids = new Set(model.players.map(player => player.id));
  const guests = model.guests.filter(guest => !ids.has(guest.id));
  const add = guests.length ? `<label>Training guest<select data-academy-guest required>
    <option value="">Choose player…</option>
    ${guests.map(p => `<option value="${escape(p.id)}">${escape([p.name, p.position].filter(Boolean).join(" · "))}</option>`).join("")}
    </select></label>${control("add", "Add to Academy", "disabled")}` : "";
  return dialog("Academy players", countPlayers(model.players.length), `
    <div class="academy-members">${model.players.map(playerName).join("")}</div>
    ${model.canEdit ? `<div class="academy-fields">${add}${guestHint}</div>` : ""}`);
}

const reasons = ["ECNL Showcase", "U16 NT camp", "GD -1", "Game", "School", "Travel"];

export function editDialog(player, date, event, scheduledHours) {
  const { status, reason } = entry(player, date);
  const otherReason = reason && !reasons.includes(reason);
  const choices = Object.entries(labels).map(([key, label]) => {
    const blocked = key === "scheduled" && !event?.training;
    return control("choose", icon(key) + label, `data-choice="${key}" class="academy-${key}" aria-pressed="${status === key}"
      ${blocked ? "disabled" : status === key ? "autofocus" : ""}`);
  }).join("");
  const note = event?.training ? event.time || event.label : "No first-team training in Schedule";
  return dialog(player.name, [dayFormat.format(parseScheduleDateValue(date)), note].filter(Boolean).join(" · "), `
    <div class="academy-choices">${choices}</div>
    ${event?.training ? hoursSummary(player.days[date]?.hours || scheduledHours) : ""}
    <div class="academy-fields" data-academy-reasons ${status === "unavailable" ? "" : "hidden"}>
      <label>Reason<select data-academy-reason>
        <option value="">No reason</option>
        ${reasons.map(item => `<option ${item === reason ? "selected" : ""}>${item}</option>`).join("")}
        <option value="custom" ${otherReason ? "selected" : ""}>Other…</option>
      </select></label>
      <label ${otherReason ? "" : "hidden"}>Other reason<input type="text" data-academy-custom value="${escape(otherReason ? reason : "")}" maxlength="120" autocomplete="off"></label>
      ${control("save", "Save as unavailable")}
    </div>`);
}
