import { splitHomeFixture } from "./home-season-dates.mjs";
import {
  scheduleEventTypes, selectScheduleEventsForDate, selectScheduleMainEvent,
} from "../schedule/events.mjs";

const minute = (value) => {
  if (value === "24:00") return 1440;
  if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minutes] = value.split(":");
  return 60 * Number(hour) + Number(minutes);
};

function clockText(minutes) {
  if (minutes === null) return "";
  return [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

export function homeClock(now, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23", timeZone: timeZone || undefined,
  }).formatToParts(now);
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
}

function agendaType(title) {
  if (/\b(meeting|möte|briefing|video|review|analysis|analys|film)\b/i.test(title)) return "meeting";
  if (/\b(arrival|ankomst|check-in|warm[- ]?up|meal|lunch|breakfast|dinner)\b/i.test(title)) return "other";
  if (/\b(kick[ -]?off|match|game day)\b/i.test(title)) return "match";
  if (/\b(training|träning|practice|lift)\b/i.test(title)) return "training";
  if (/\b(recovery|återhämtning)\b/i.test(title)) return "recovery";
  return "other";
}

function symbol({ title, type }) {
  if (/\b(lunch|dinner|breakfast|meal|frukost|middag)\b/i.test(title)) return "meal";
  if (/\b(video|review|film|analysis|analys)\b/i.test(title)) return "play";
  if (/\b(arrival|arrive|ankomst|check-in)\b/i.test(title)) return "in";
  if (/\b(warm[- ]?up|uppvärmning)\b/i.test(title)) return "cycle";
  if (type === "meeting" && /staff|technical|ledar/i.test(title)) return "staff";
  return { training: "pitch", match: "flag", meeting: "meeting", recovery: "cycle", travel: "in" }[type] || "cal";
}

function scheduleRows(state, date, agenda, clubInitials) {
  const visible = state?.visibleEventTypes;
  const rows = selectScheduleEventsForDate(state, date)
    .filter(({ type }) => !Array.isArray(visible) || visible.includes(type))
    .map((event) => {
      const title = event.title || scheduleEventTypes[event.type]?.label || "Activity";
      const slot = event.type === "match" ? splitHomeFixture(title, event.time) : { title, time: event.time };
      return {
        type: event.type, title: slot.title, start: minute(slot.time), imported: slot.label,
        note: event.note || "", source: "Schedule",
      };
    });
  // A day label in Schedule may also have an exact slot in the team's calendar.
  const key = (title) => title.trim().toLowerCase().replace(/\s+/g, " ");
  const entries = agenda?.entries || [];
  // A single untimed "Training" day label can refer to the club's named time slot.
  // Keep separate times, named groups and double sessions intact.
  const training = rows.filter((row) => row.type === "training");
  const slots = entries.filter((entry) => agendaType(entry.title) === "training");
  if (clubInitials && training.length === 1 && slots.length === 1
    && training[0].start === null && minute(slots[0].start) !== null
    && key(training[0].title) === "training" && key(slots[0].title) === key(clubInitials + " Training")) {
    training[0].title = slots[0].title;
  }
  for (const entry of entries) {
    const start = minute(entry.start);
    const match = rows.find((item) => item.source === "Schedule" && key(item.title) === key(entry.title)
      && item.start === start);
    const unscheduled = !match && rows.find((item) => item.source === "Schedule" && item.start === null
      && key(item.title) === key(entry.title));
    const item = match || unscheduled || { title: entry.title, type: agendaType(entry.title) };
    Object.assign(item, { start, end: minute(entry.end), allDay: entry.start === null, source: "Team agenda" });
    if (!match && !unscheduled) rows.push(item);
  }
  return rows;
}

export function selectHomeDay({ state, date, agenda, sessionMinutes, clock, clubInitials }) {
  if (agenda?.date !== date) agenda = null;
  const items = scheduleRows(state, date, agenda, clubInitials);
  const sessions = items.filter((row) => row.type === "training");
  const session = sessions[0];
  if (sessions.length === 1 && session.source === "Schedule" && session.start !== null
    && Number.isInteger(sessionMinutes) && sessionMinutes > 0 && session.start + sessionMinutes <= 1440) {
    session.end = session.start + sessionMinutes;
    session.planned = true;
  }

  const now = minute(clock.time);
  const today = date === clock.date;
  const order = (item) => item.allDay ? -1 : item.start ?? 1441;
  const rows = items.sort((a, b) => order(a) - order(b)).map((item, index) => {
    const { start, end } = item;
    const duration = start !== null && end > start ? end - start : 0;
    const ended = Boolean(duration && (date < clock.date || (today && end <= now)));
    const ongoing = Boolean(today && duration && start <= now && !ended);
    const time = (!duration && item.imported) || clockText(start);
    const range = duration ? `${time}–${clockText(end)}` : time || (item.allDay ? "All day" : "Time TBD");
    const icon = symbol(item);
    return { ...item, index, time, range, duration, ended, ongoing, icon };
  });
  const focus = today ? rows.find((row) => row.ongoing || (row.start !== null && row.start >= now)) : null;
  const main = selectScheduleMainEvent(rows);
  return {
    rows, main, date, today, time: clock.time, focus, zone: agenda?.timeZone || "",
    unavailable: Boolean(agenda?.unavailable),
  };
}
