const { teamActivity } = require("./player-home-schedule.js");

const minute = 60_000;
const day = 24 * 60 * minute;
const responseWindow = 2 * day;
const estimatedDelay = new Map([["training", 120 * minute], ["match", 150 * minute]]);
// Only minutes derived from a verified plan may change a Schedule start-only event.
const plannedMinutes = Symbol("shared training minutes");
const clock = "(?:[01]?\\d|2[0-3]):[0-5]\\d";
const slot = new RegExp("^(" + clock + ")(?:\\s*[-\\u2013\\u2014]\\s*(" + clock + "))?$");
const courageClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function localTimeAsUtc(timestamp) {
  const fields = Object.fromEntries(courageClock.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return Date.parse(`${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}:00Z`);
}

function localDateTime(date, time) {
  const wallTime = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wallTime)) return NaN;
  const probes = [wallTime - day, wallTime + day];
  const candidates = probes.map((probe) => wallTime - (localTimeAsUtc(probe) - probe));
  // A repeated autumn clock time uses the later instant. A skipped spring time has no match.
  return Math.max(...candidates.filter((timestamp) => Number.isFinite(timestamp) && localTimeAsUtc(timestamp) === wallTime));
}

function followingDate(date) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + day).toISOString().slice(0, 10);
}

function trainingWithMinutes(activity, minutes) {
  return { ...activity, [plannedMinutes]: minutes };
}

function scheduledTimes(activity) {
  if (!activity || !estimatedDelay.has(activity.type) || !teamActivity(activity) || activity.staffOnly ||
      activity.hidden || activity.private || activity.draft || activity.archived || activity.deleted ||
      activity.playerId || activity.playerIds || activity.visibleToPlayers === false) return null;

  const { date, time } = activity;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const utcDay = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(utcDay.getTime()) || utcDay.toISOString().slice(0, 10) !== date) return null;
  if (time == null || time === "") {
    return { start: NaN, opens: localDateTime(date, "00:00") };
  }
  // Staff's trainingSlot accepts a single-day range with a hyphen, en dash or em dash.
  const range = typeof time === "string" && slot.exec(time.trim());
  if (!range) return null;
  const start = localDateTime(date, range[1].padStart(5, "0"));
  if (!Number.isFinite(start)) return null;
  if (range[2]) {
    const opens = localDateTime(date, range[2].padStart(5, "0"));
    return opens > start ? { start, opens } : null;
  }
  const duration = activity[plannedMinutes];
  const delay = activity.type === "training" && Number.isSafeInteger(duration) && duration > 0 && duration < 1440
    ? duration * minute : estimatedDelay.get(activity.type);
  return { start, opens: start + delay };
}

function scheduledActivityStart(activity) {
  return scheduledTimes(activity)?.start ?? NaN;
}

function scheduledRpeOpening(activity) {
  return scheduledTimes(activity)?.opens ?? NaN;
}

function canRateScheduledActivity(activity, now = new Date()) {
  const opensAt = scheduledRpeOpening(activity);
  if (!Number.isFinite(opensAt)) return false;
  // Keep the former answer cutoff for untimed sessions when opening earlier.
  const windowStart = activity.time == null || activity.time === ""
    ? localDateTime(followingDate(activity.date), "00:00") : opensAt;
  const timestamp = Number(now);
  return timestamp >= opensAt && timestamp < windowStart + responseWindow;
}

module.exports = { canRateScheduledActivity, scheduledActivityStart, scheduledRpeOpening, localDateTime, trainingWithMinutes };
