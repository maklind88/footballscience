import { createActivityClock } from "../home/home-activity-time.mjs";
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

// Scan the sorted busy intervals once. Include both edges of each gap so a
// meeting can fit exactly even when a session finishes between quarter hours.
function availableStarts(rows, { duration, earliest, selected, canUseTime, changingClock }) {
  const starts = new Set();
  let cursor = 0;
  function gap(until) {
    const first = Math.max(cursor, earliest);
    const last = until - duration;
    if (first > last) return;
    if (cursor >= earliest) starts.add(cursor);
    for (let t = Math.ceil(first / 15) * 15; t <= last; t += 15) starts.add(t);
    if (selected && selected.start >= first && selected.start <= last) starts.add(selected.start);
    starts.add(last);
  }
  for (const row of rows) {
    gap(row.start);
    cursor = Math.max(cursor, row.end);
  }
  gap(1440);
  return [...starts].sort((a, b) => a - b)
    .filter(t => !changingClock || changingClock.slot(t, t + duration).minutes === duration)
    .map(clock).filter(t => !canUseTime || canUseTime(t));
}

export function bookingDay({ date, time, duration, schedule, agenda, meetings = [], deviceZone, earliest = 0, canUseTime }) {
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
  const zone = agenda?.timeZone || deviceZone;
  const times = zone && createActivityClock(date, zone, deviceZone);
  // On a clock change, skip non-existent or ambiguous times and meetings whose
  // elapsed duration differs from the requested number of minutes.
  const day = times?.slot(0, 1440);
  const shifted = day?.schedule || rows.some(row => row.shifted);
  let warning = "";
  if (agenda === undefined) warning = "Loading team schedule…";
  else if (!agenda || agenda.unavailable || agenda.date !== date ||
    (agenda.enabled !== false && !Array.isArray(agenda.entries))) warning = "Team agenda unavailable.";
  else if (agenda.syncWarning) warning = agenda.syncWarning;
  if (shifted) warning = [warning, "Team times · " + zone + ". Check local times before booking."].filter(Boolean).join(" ");

  const valid = Number.isInteger(duration) && duration >= 5 && duration <= 480 && earliest < 1440;
  const incomplete = rows.some(row => row.start === null || !(row.end > row.start));
  // An empty calendar is different from one we cannot check.
  let starts = [];
  if (valid && !warning) {
    if (rows.some(row => row.allDay)) warning = "All-day event. Check the schedule before booking.";
    else if (incomplete) warning = "Some event times are missing. Check the schedule before booking.";
    else starts = availableStarts(rows, {
      duration, earliest, selected, canUseTime, changingClock: day?.minutes === 1440 ? null : times,
    });
  }
  if (selected) {
    for (const row of rows) {
      row.overlap = !row.shifted && row.start !== null && row.start < selected.end &&
        (row.end == null ? row.start >= selected.start : row.end > selected.start);
    }
    selected.overlap = rows.some(row => row.overlap);
    rows.push(selected);
    rows.sort(byTime);
  }
  const suggestion = selected?.overlap ? starts.find(start => start >= time) || "" : "";
  const noSpace = valid && !warning && !starts.length;
  if (selected?.end > 1440) warning = [warning, "Check the next day too."].filter(Boolean).join(" ");
  return { rows, warning, starts, suggestion, noSpace };
}

function availableMarkup({ starts, noSpace, suggestion }, { duration, time }) {
  if (noSpace) return `<p class="sd-no-times" role="status">No available times for ${duration} min.</p>`;
  if (!starts.length) return "";
  const target = suggestion || time || "08:00";
  const anchor = starts.find(t => t >= target) || starts.at(-1);
  return `<div class="sd-time-picker">
    <div class="sd-times-title"><strong>Available times</strong><small>${duration} min</small>
      ${starts.length > 12 ? `<button type="button" data-page-times="-1" aria-label="Earlier times">${icon("down")}</button>
      <button type="button" data-page-times="1" aria-label="Later times">${icon("down")}</button>` : ""}
    </div>
    <div class="sd-times" role="toolbar" aria-label="Available start times for ${duration} minutes">
      ${starts.map(t => `<button type="button" data-use-time="${t}" aria-label="Use ${t}"
        aria-pressed="${t === time}" tabindex="${t === anchor ? 0 : -1}">${t}</button>`).join("")}
    </div>
  </div>`;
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
  const day = bookingDay(input);
  const { rows, warning } = day;
  const conflicts = rows.filter(row => row.overlap && !row.selected);
  const empty = rows.every(row => row.selected);
  return `<div class="sd-day-title">
    <span>${icon("calendar")}</span><div><small>Day schedule</small><h3>${e(label)}</h3></div>
  </div>
  ${availableMarkup(day, input)}
  ${warning ? `<p class="sd-day-warning" role="status">${e(warning)}</p>` : ""}
  ${conflicts.length ? `<div class="sd-day-conflict" role="status">
    <span>Overlaps ${e(conflicts[0].title)}${conflicts.length > 1 ? " +" + (conflicts.length - 1) : ""}</span>
  </div>` : ""}
  ${rows.length ? `<ol aria-label="Schedule for ${e(label)}">${rows.map(displayRow).join("")}</ol>` : ""}
  ${empty && !warning && !day.noSpace ? `<p class="sd-day-empty">${rows.length ? "No other events shown for this day." : "No events shown for this day."}</p>` : ""}`;
}
