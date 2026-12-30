import { splitHomeFixture } from "./home-season-dates.mjs";
import { createActivityClock } from "./home-activity-time.mjs";
import {
  scheduleEventTypes, scheduleMainEventPriority, selectScheduleEventsForDate, selectScheduleMainEvent,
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
  if (/\blift\b/i.test(title)) return "lift";
  if (/\bidp\b/i.test(title)) return "idp";
  return { training: "pitch", match: "flag", meeting: "meeting", recovery: "cycle", travel: "in" }[type] || "cal";
}

function scheduleRows(state, date) {
  const visible = state?.visibleEventTypes;
  return selectScheduleEventsForDate(state, date)
    .filter(({ type }) => !Array.isArray(visible) || visible.includes(type))
    .map((event) => {
      const title = event.title || scheduleEventTypes[event.type]?.label || "Activity";
      const slot = event.type === "match" ? splitHomeFixture(title, event.time) : { title, time: event.time };
      return {
        type: event.type, title: slot.title, start: minute(slot.time), imported: slot.label,
        note: event.note || "", source: "Schedule",
      };
    });
}

function platformDay({ state, date, sessionMinutes, clock }) {
  const items = scheduleRows(state, date);
  const sessions = items.filter((row) => row.type === "training");
  const session = sessions[0];
  if (sessions.length === 1 && session.start !== null
    && Number.isInteger(sessionMinutes) && sessionMinutes > 0 && session.start + sessionMinutes <= 1440) {
    session.end = session.start + sessionMinutes;
    session.planned = true;
  }
  return formatDay(items, date, clock);
}

export function selectHomeDay(options) {
  const { date, agenda, clock, clubInitials } = options;
  const current = agenda?.date === date ? agenda : null;
  const platform = platformDay(options);
  // Keep standalone teams on their existing planner. Empty or failed feeds never select it.
  if (current?.enabled === false) return { ...platform, overview: platform };

  const source = clubInitials ? clubInitials + " Schedule" : "Team agenda";
  const entries = current?.unavailable ? [] : current?.entries || [];
  const items = entries.map(({ title, start, end, location }) => ({
    location: typeof location === "string" ? location.trim() : "",
    title, type: agendaType(title), start: minute(start), end: minute(end), allDay: start === null, source,
  }));
  const times = current?.timeZone && items.some(item => !item.allDay)
    ? createActivityClock(date, current.timeZone, options.deviceZone, options.now) : null;
  const day = formatDay(items, date, clock, times);
  // Only the left card can use a higher-priority planned match or session.
  // Keep the published list and its detail indices independent of that choice.
  const priority = (item) => scheduleMainEventPriority[item?.type] ?? 99;
  const platformOverview = priority(platform.main) < priority(day.main);
  return {
    ...day,
    syncWarning: current?.syncWarning,
    overview: current?.syncWarning ? platform : {
      date, platformOverview, main: platformOverview ? platform.main : day.main,
      rows: [...day.rows, ...platform.rows],
    },
    zone: current?.timeZone || "",
    localNow: times?.now,
    loading: agenda === undefined,
    unavailable: agenda !== undefined && (!current || Boolean(current.unavailable)),
  };
}

function formatDay(items, date, clock, times) {
  const now = minute(clock.time);
  const today = date === clock.date;
  const order = (item) => item.allDay ? -1 : item.start ?? 1441;
  const rows = items.sort((a, b) => order(a) - order(b)).map((item, index) => {
    const { start, end } = item;
    const timing = times?.slot(start, end);
    const duration = timing?.minutes ?? (start !== null && end > start ? end - start : 0);
    const instant = timing?.local && times.now;
    const ended = instant ? timing.local.end.ms <= instant.ms
      : Boolean(duration && (date < clock.date || (today && end <= now && !timing?.uncertain)));
    const ongoing = instant ? timing.local.start.ms <= instant.ms && !ended
      : Boolean(today && duration && start <= now && !ended && !timing?.uncertain);
    const time = (!duration && item.imported) || clockText(start);
    const range = duration ? `${time}–${clockText(end)}` : time || (item.allDay ? "All day" : "Time TBD");
    const icon = symbol(item);
    return { ...item, index, time, range, duration, ended, ongoing, icon, timing };
  });
  const focus = today ? rows.find(row => row.ongoing || (row.timing?.local && times.now
    ? row.timing.local.start.ms >= times.now.ms : row.start !== null && row.start >= now)) : null;
  const main = selectScheduleMainEvent(rows);
  return { rows, main, date, today, time: clock.time, focus };
}
