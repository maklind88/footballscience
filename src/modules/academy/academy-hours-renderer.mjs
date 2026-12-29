import { defaultEscapeHtml as esc } from "../../core/default-escape-html.mjs";
import { formatHours, hoursLabel, isTimeRange } from "./academy-hours.mjs";
import { parseScheduleDateValue } from "../schedule/events.mjs";

const dayLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", weekday: "short" });
const monthName = new Intl.DateTimeFormat("en-GB", { month: "long" });
const dateLabel = date => dayLabel.format(parseScheduleDateValue(date));

function dayRow(person, day, edit, control) {
  const { date, planned, absent, manual, missing } = day;
  const source = absent ? "Absent" : missing ? "Missing times" : manual ? "Adjusted" : "Schedule";
  const range = absent || missing ? "–" : hoursLabel(day);
  const value = missing ? "–" : formatHours(day.minutes);
  const label = missing ? "Add times" : "Edit";
  return `<li>
    <time datetime="${date}">${dateLabel(date)}</time>
    <span class="ac-hours-range">${range}</span>
    <span class="ac-hours-source ${missing ? "ac-hours-missing" : ""}">${source}${planned ? " · Planned" : ""}</span>
    <strong>${value}</strong>
    ${edit ? control("time", label, `data-player="${esc(person.id)}" data-date="${date}" aria-label="${label} for ${esc(person.name)} on ${dateLabel(date)}"`) : ""}
  </li>`;
}

function details(player, canEdit, control) {
  if (!player.days.length) return `<p>No scheduled training days this month.</p>`;
  return `<ul aria-label="Days for ${esc(player.name)}">${player.days.map(day =>
    dayRow(player, day, canEdit && player.active, control)).join("")}</ul>`;
}

function totals(p) {
  const days = p.visits === 1 ? "visit" : "visits";
  const missing = p.missing ? `<small class="ac-hours-missing">${p.missing} missing</small>` : "";
  return `<td class="ac-hours-count"><strong>${formatHours(p.minutes)}</strong><small>${p.visits} ${days}</small>${missing}</td>
    <td>${formatHours(p.plannedMinutes)}</td><td>${formatHours(p.yearMinutes)}</td>`;
}

export function renderHours(report, expanded, canEdit, { playerName, control, icon }) {
  const { rows, total, month, unavailable } = report;
  const name = monthName.format(parseScheduleDateValue(month + "-01"));
  const people = rows.map(p => {
    const open = expanded === p.id;
    const button = control("breakdown", icon("expand") + playerName(p),
      `data-player="${esc(p.id)}" aria-label="Daily hours for ${esc(p.name)}" aria-expanded="${open}"`);
    return `<tr><th scope="row">${button}</th>${totals(p)}</tr>${open
      ? `<tr class="ac-hours-days"><td colspan="4">${details(p, canEdit, control)}</td></tr>` : ""}`;
  }).join("");
  const warnings = [
    unavailable ? "Some Schedule times are unavailable." : "",
    total.missing ? `${total.missing} ${total.missing === 1 ? "entry needs" : "entries need"} times in ${name}.${canEdit ? " Select a player to add times." : ""}` : "",
    total.yearMissing > total.missing ? `Year to date excludes ${total.yearMissing} incomplete ${total.yearMissing === 1 ? "entry" : "entries"}.` : "",
  ].filter(Boolean);
  return `<section class="academy-card ac-hours" aria-label="PBR hours">
    <div class="academy-summary">
      <div><h2>PBR hours</h2><small>Technical Staff Meeting start to lunch end · Team local time</small></div>
      ${control("csv", icon("download") + "Export CSV", rows.length ? "" : "disabled")}
    </div>
    ${warnings.length ? `<div class="ac-hours-alert" role="status">${warnings.join(" ")}</div>` : ""}
    <table aria-label="Monthly PBR hours"><thead><tr>
      <th scope="col">Player</th><th scope="col">${name}</th><th scope="col">Planned</th><th scope="col">Year to date</th>
    </tr></thead><tbody>${people}</tbody>
    <tfoot><tr><th scope="row">All players</th>${totals(total)}</tr></tfoot></table>
    <p>Hours count after the scheduled or adjusted departure. The CSV includes exact minutes and decimal hours.</p>
  </section>`;
}

export function hoursDialog(report, playerId, date, { dialog, control }) {
  const player = report.rows.find(p => p.id === playerId && p.active);
  const day = player?.days.find(d => d.date === date);
  if (!day) return null;
  const others = report.rows.filter(p => p.id !== playerId && p.active &&
    p.days.some(d => d.date === date && d.missing && !d.manual));
  const schedule = isTimeRange(day.schedule) ? "Schedule · " + hoursLabel(day.schedule) : "Check the Technical Staff Meeting start and lunch end in Schedule.";
  const range = day.start ? day : day.schedule || {};
  const all = day.missing && others.length ? others.map(p => p.id) : [];
  const html = dialog(player.name, dateLabel(date) + " " + date.slice(0, 4) + " · PBR hours", `
    <div class="academy-fields ac-hours-fields">
      <small>${schedule}</small>
      <div class="ac-hours-inputs">
        <label>Arrival<input type="time" data-arrival value="${esc(range.start || "")}" autofocus></label>
        <label>Departure<input type="time" data-departure value="${esc(range.end || "")}"></label>
      </div>
      <output aria-live="polite">${day.start ? formatHours(day.minutes) : "Enter both times"}</output>
      ${all.length ? `<label class="ac-hours-apply"><input type="checkbox" data-hours-apply>
        Also fill missing times for ${all.length} other scheduled player${all.length > 1 ? "s" : ""}</label>` : ""}
      ${control("save-time", "Save times")}
    </div>
    <div class="ac-hours-other">
      ${day.manual ? control("auto-time", "Use Schedule") : ""}
      ${!day.absent ? control("absent", "Mark absent") : ""}
    </div>`);
  return { html, playerId, date, previous: day.manual, all };
}
