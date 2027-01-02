import { selectHomeDay } from "../home/home-day.mjs";
import { icon } from "./day-identity.mjs";
import { e } from "./ui.mjs";
import { later } from "./retention.mjs";

const clock = minutes => [Math.floor(minutes / 60) % 24, minutes % 60].map(n => String(n).padStart(2, "0")).join(":");
const key = title => title.toLowerCase().replace(/\s+/g, " ").trim();

function meetingRow({ time, duration }, selected = false) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isInteger(duration) || duration <= 0) return null;
  const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const end = start + duration;
  const until = end === 1440 ? "24:00" : clock(end) + (end > 1440 ? " (+1)" : "");
  return {
    selected, start, end, range: time + "–" + until,
    title: selected ? "This meeting" : "SDP meeting",
    detail: selected ? duration + " min · SDP only" : "",
  };
}

function dayEvents(date, schedule, agenda, deviceZone) {
  // Use Home's public clock, calendar projection and planner filters. Keep notes out of SDP.
  const options = { date, clock: {}, deviceZone };
  const published = agenda?.entries ? selectHomeDay({ ...options, agenda }).rows : [];
  const planned = selectHomeDay({ ...options, state: schedule, agenda: { date, enabled: false } }).rows;
  const extra = planned.filter(p => !published.some(a =>
    key(a.title) === key(p.title) && (p.start === null || p.start === a.start)));
  return [...published, ...extra].map(({ start, end, range, title, location, timing, allDay }) => {
    // The agenda covers a team calendar day. When travelling show both clocks
    // and leave the choice to the coach instead of assuming a free local slot.
    const shifted = timing?.schedule || timing?.uncertain;
    const local = timing?.local;
    const difference = local && local.start.date !== date ? " · " + local.start.date : "";
    const detail = shifted ? (local ? local.label + difference : "Check time change") :
      start === null && !allDay ? "" : start !== null && end == null ? "Start only" : "";
    return { start, end, range, title, allDay, shifted: Boolean(shifted), detail: [detail, location].filter(Boolean).join(" · ") };
  });
}

function followingTime(rows, selection, earliest) {
  let start = Math.max(selection.start, earliest);
  const duration = selection.end - selection.start;
  for (const row of rows) {
    if (row.end <= start) continue;
    if (row.start >= start + duration) break;
    start = row.end;
  }
  return start + duration <= 1440 ? clock(start) : "";
}

export function bookingDay({ date, time, duration, schedule, agenda, meetings = [], deviceZone, earliest = 0 }) {
  const rows = dayEvents(date, schedule, agenda, deviceZone);
  const yesterday = later(date, -1);
  for (const meeting of meetings) {
    if (meeting.status !== "scheduled" || (meeting.date !== date && meeting.date !== yesterday)) continue;
    const row = meetingRow(meeting);
    if (!row) continue;
    if (meeting.date === date) rows.push(row);
    else if (row.end > 1440) rows.push({
      ...row, start: 0, end: row.end - 1440, range: "00:00–" + clock(row.end), detail: "From previous day",
    });
  }
  const selected = meetingRow({ time, duration }, true);
  const order = row => row.allDay ? -1 : row.start ?? 1441;
  const byTime = (a, b) => order(a) - order(b);
  rows.sort(byTime);
  const shifted = rows.some(row => row.shifted);
  let warning = "", suggestion = "";
  if (agenda === undefined) warning = "Loading team schedule…";
  else if (!agenda || agenda.unavailable) warning = "Team agenda unavailable.";
  else if (agenda.syncWarning) warning = agenda.syncWarning;
  if (shifted) warning = [warning, "Team times · " + agenda.timeZone + ". Check local times before booking."].filter(Boolean).join(" ");
  if (!selected) return { rows, warning, suggestion };
  for (const row of rows) {
    row.overlap = !row.shifted && row.start !== null && row.start < selected.end &&
      (row.end == null ? row.start >= selected.start : row.end > selected.start);
  }
  selected.overlap = rows.some(row => row.overlap);
  if (selected.overlap && !warning && rows.every(row => row.start !== null && row.end > row.start)) {
    suggestion = followingTime(rows, selected, earliest);
  }
  if (selected.end > 1440) warning = [warning, "Check the next day too."].filter(Boolean).join(" ");
  return { rows: [...rows, selected].sort(byTime), warning, suggestion };
}

function displayRow(row) {
  const tone = row.selected ? "selected" : row.overlap ? "overlap" : "event";
  return `<li data-slot="${tone}">
    <span class="sd-slot-time">${e(row.range)}</span>
    <div><strong>${e(row.title)}</strong>${row.detail ? `<small>${e(row.detail)}</small>` : ""}</div>
  </li>`;
}

export function dayMarkup(input) {
  const { date } = input;
  if (!date) return '<p class="sd-empty">Choose a meeting date to see the day schedule.</p>';
  const label = new Date(date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const { rows, warning, suggestion } = bookingDay(input);
  const usable = suggestion && input.canUseTime?.(suggestion) !== false;
  const conflicts = rows.filter(row => row.overlap && !row.selected);
  const empty = rows.every(row => row.selected);
  return `<div class="sd-day-title">
    <span>${icon("calendar")}</span><div><small>Day schedule</small><h3>${e(label)}</h3></div>
  </div>
  ${warning ? `<p class="sd-day-warning" role="status">${e(warning)}</p>` : ""}
  ${conflicts.length ? `<div class="sd-day-conflict" role="status">
    <span>Overlaps ${e(conflicts[0].title)}${conflicts.length > 1 ? " +" + (conflicts.length - 1) : ""}</span>
    ${usable ? `<button type="button" data-use-time="${suggestion}">Use ${suggestion}${icon("arrow")}</button>` : ""}
  </div>` : ""}
  ${rows.length ? `<ol aria-label="Schedule for ${e(label)}">${rows.map(displayRow).join("")}</ol>` : ""}
  ${empty && !warning ? `<p class="sd-day-empty">${rows.length ? "No other events shown for this day." : "No events shown for this day."}</p>` : ""}`;
}
