import { getSchedulePlannerTone } from "../schedule/events.mjs";
import { teamEvent } from "../session-planner/session-player-sharing.mjs";

const day = 86_400_000;
const slot = /^([01]?\d|2[0-3]):([0-5]\d)(?:\s*[-–—]\s*([01]?\d|2[0-3]|24):([0-5]\d))?$/;
const agendaTitle = /^(?:(?:NC Courage|NCC|Team|First Team)\s+)?IDP(?:\s+(?:on field|training|session))?$/i;
const isoDay = stamp => new Date(stamp).toISOString().slice(0, 10);
const shift = (date, days) => isoDay(Date.parse(date + "T00:00:00Z") + days * day);

function calendar(timeZone) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  function local(ms) {
    const fields = Object.fromEntries(fmt.formatToParts(ms).map(p => [p.type, p.value]));
    return { date: fields.year + "-" + fields.month + "-" + fields.day, time: fields.hour + ":" + fields.minute };
  }
  const wall = (date, time) => Date.parse(date + "T" + time + ":00Z");
  function instant(date, time) {
    const target = wall(date, time);
    // Probe both offsets, as in performance-rpe-schedule. Skip nonexistent
    // clock times and use the later instant when the clock goes back.
    let latest = -Infinity;
    for (const probe of [target - day, target + day]) {
      const part = local(probe);
      const ms = target - (wall(part.date, part.time) - probe);
      const value = local(ms);
      if (value.date === date && value.time === time) latest = Math.max(latest, ms);
    }
    return latest;
  }
  return { local, instant };
}

function scheduledTime({ date, time }, clock) {
  if (time == null || (typeof time === "string" && !time.trim())) {
    return { start: null, end: null, startMs: null, endMs: null };
  }
  const match = typeof time === "string" && slot.exec(time.trim());
  if (!match) return null;
  const start = match[1].padStart(2, "0") + ":" + match[2];
  const startMs = clock.instant(date, start);
  if (!Number.isFinite(startMs)) return null;
  if (!match[3]) return { start, startMs, end: null, endMs: null };
  const end = match[3].padStart(2, "0") + ":" + match[4];
  if (end === start || end > "24:00") return null;
  const endDate = end < start || end === "24:00" ? shift(date, 1) : date;
  const endMs = clock.instant(endDate, end === "24:00" ? "00:00" : end);
  return endMs > startMs ? { start, startMs, end, endMs } : null;
}

function approvedTimes(agenda, timeZone, clock) {
  const times = new Map();
  if (agenda?.timeZone !== timeZone || !Array.isArray(agenda.entries)
    || (agenda.remainingMs !== undefined && !(agenda.remainingMs > 0))) return times;
  for (const item of agenda.entries) {
    if (item?.audience !== "TEAM" || !agendaTitle.test(item.title)) continue;
    if (!item.start?.endsWith?.("Z") || !item.end?.endsWith?.("Z")) continue;
    const startMs = Date.parse(item.start), endMs = Date.parse(item.end);
    if (!(endMs > startMs)) continue;
    const { date, time: start } = clock.local(startMs);
    const { date: endDate, time: end } = clock.local(endMs);
    if (endDate !== date && (endDate !== shift(date, 1) || end >= start)) continue;
    const slots = times.get(date) || [];
    slots.push({ start, end, startMs, endMs });
    times.set(date, slots);
  }
  return times;
}

function validId(value, length = 180) {
  return typeof value === "string" && value.length > 0 && value.length <= length
    && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
}

// Schedule's IDP shortcut is a team event. Preserve any explicit restriction
// instead of treating a malformed or empty player list as the whole squad.
function participants(event, teamId, organizationId) {
  const { playerId, playerIds, ...shared } = event;
  if (shared.teamId === teamId) delete shared.teamId;
  if (shared.organizationId === organizationId) delete shared.organizationId;
  if (!teamEvent(shared) || shared.moved || shared.movedTo || shared.postponed || shared.removed
    || shared.removedAt || shared.participants || shared.participantIds || shared.player_id || shared.player_ids
    || (shared.audience !== undefined && shared.audience !== "TEAM")) return false;
  if (playerId === undefined && playerIds === undefined) return null;
  if (playerId !== undefined && playerIds !== undefined) return false;
  const ids = playerId === undefined ? playerIds : [playerId];
  if (!Array.isArray(ids) || !ids.length || !ids.every(id => validId(id, 160))) return false;
  return [...new Set(ids)].sort();
}

function candidates(events, teamId, organizationId, today, clock) {
  const earliest = shift(today, -1), latest = shift(today, 2);
  const seen = new Set(), duplicates = new Set();
  for (const event of events) {
    if (!validId(event?.id)) continue;
    if (seen.has(event.id)) duplicates.add(event.id);
    seen.add(event.id);
  }
  const rows = [];
  const markers = new Set();
  for (const event of events) {
    if (!validId(event?.id) || duplicates.has(event.id) || typeof event.title !== "string"
      || getSchedulePlannerTone(event) !== "idp") continue;
    const { date } = event;
    if (typeof date !== "string" || date < earliest || date > latest || !/^20\d\d-\d\d-\d\d$/.test(date)
      || !Number.isFinite(Date.parse(date)) || shift(date, 0) !== date) continue;
    const playerIds = participants(event, teamId, organizationId);
    if (playerIds === false) continue;
    const timing = scheduledTime(event, clock);
    if (!timing) continue;
    const key = JSON.stringify([date, timing.start, timing.end, playerIds]);
    if (markers.has(key)) continue;
    markers.add(key);
    rows.push({ event, playerIds, timing });
  }
  return rows;
}

// Consume only the current verified Schedule snapshot. An approved agenda can
// supply a missing clock, never a new activity ID, player list or plan.
export function selectIdpTrainingActivities({
  events, teamId, organizationId, now = Date.now(), timeZone = "America/New_York", agenda,
} = {}) {
  if (!Array.isArray(events) || !validId(teamId) || !validId(organizationId)
    || !Number.isFinite(now) || !Number.isFinite(new Date(now).valueOf()) || !timeZone) return [];
  let clock;
  try { clock = calendar(timeZone); } catch { return []; }
  const today = clock.local(now).date;
  const rows = candidates(events, teamId, organizationId, today, clock);
  const approved = approvedTimes(agenda, timeZone, clock);
  const activities = [];
  for (const { event, playerIds, timing } of rows) {
    const { date } = event;
    const matches = approved.get(date);
    const unique = matches?.length === 1 && rows.filter(row => row.event.date === date).length === 1;
    const fill = unique && !playerIds && !timing.end && (!timing.start || timing.start === matches[0].start);
    const times = fill ? matches[0] : timing;
    const reviewDate = times.endMs === null ? date : clock.local(times.endMs).date;
    if (today > reviewDate) continue;
    const completed = event.status?.trim().toLowerCase() === "completed";
    if (completed && date > today) continue;
    const ended = completed || (times.endMs !== null && now >= times.endMs);
    const started = times.startMs === null ? date <= today : now >= times.startMs;
    activities.push({
      activityId: event.id, date, title: event.title.trim(), ...times, dueDate: shift(date, -2), reviewDate,
      stage: ended ? "review" : started ? "train" : "plan", playerIds,
    });
  }
  return activities.sort((a, b) => a.date.localeCompare(b.date)
    || (a.startMs ?? Infinity) - (b.startMs ?? Infinity) || a.activityId.localeCompare(b.activityId));
}
