const minute = 60_000;
const day = 24 * 60 * minute;
const responseWindow = 2 * day;
const estimatedDelay = new Map([["training", 120 * minute], ["match", 150 * minute]]);
const unavailableStatus = new Set(["draft", "cancelled", "canceled", "postponed", "archived"]);
const staffVisibility = new Set(["staff", "private"]);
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

function scheduledRpeOpening(activity) {
  if (!activity || !estimatedDelay.has(activity.type) || activity.archivedAt || activity.deletedAt ||
      activity.cancelledAt || activity.canceledAt || activity.cancelled || activity.canceled ||
      unavailableStatus.has(activity.status) || staffVisibility.has(activity.visibility)) return NaN;

  const { date, time } = activity;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const utcDay = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(utcDay.getTime()) || utcDay.toISOString().slice(0, 10) !== date) return NaN;
  if (time == null || time === "") {
    return localDateTime(date, "00:00");
  }
  if (typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  return localDateTime(date, time) + estimatedDelay.get(activity.type);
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

module.exports = { canRateScheduledActivity, scheduledRpeOpening, localDateTime };
