// The agenda publishes wall times for a team calendar date. Never parse them
// with the browser's local Date constructor or apply today's UTC offset.
const minute = 60000;
const day = 1440 * minute;

function zoneReader(timeZone) {
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short",
  });
  const label = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" });
  return ms => {
    const parts = Object.fromEntries(clock.formatToParts(ms).map(({ type, value }) => [type, value]));
    const { year, month, day, hour, minute: min, timeZoneName } = parts;
    const wall = Date.UTC(+year, month - 1, +day, +hour, +min);
    const name = label.formatToParts(ms).find(part => part.type === "timeZoneName").value;
    return {
      ms, wall, date: `${year}-${month}-${day}`, time: `${hour}:${min}`,
      code: timeZoneName.replace(/^GMT(?=[+-])/, "UTC"),
      name: timeZoneName === "UTC" ? "Coordinated Universal Time" : name,
    };
  };
}

function interval(start, end) {
  const shift = start.code !== end.code;
  const range = shift ? `${start.time} ${start.code} – ${end.time} ${end.code}` : `${start.time}–${end.time}`;
  return { start, end, range, label: shift ? range : range + " " + start.code };
}

export function createActivityClock(date, teamZone, deviceZone, now) {
  const origin = Date.parse(date + "T00:00:00Z");
  const team = zoneReader(teamZone);
  const local = !deviceZone || deviceZone === teamZone ? team : zoneReader(deviceZone);
  // Try both offsets around a clock change. A missing or repeated wall time
  // cannot identify a unique instant in the current Schedule contract.
  const offsets = new Set([origin - day, origin + 2 * day].map(ms => team(ms).wall - ms));
  const times = new Map();
  function resolve(minutes) {
    if (!times.has(minutes)) {
      const wall = origin + minutes * minute;
      const matches = [...offsets].map(offset => team(wall - offset)).filter(value => value.wall === wall);
      times.set(minutes, matches.length === 1 ? matches[0] : null);
    }
    return times.get(minutes);
  }
  return {
    now: now ? local(now.valueOf()) : null,
    slot(start, end) {
      if (start === null || end === null) return null;
      const from = resolve(start);
      const until = resolve(end);
      if (!from || !until || until.ms <= from.ms) return { uncertain: team(origin + day / 2).name };
      const first = local === team ? from : local(from.ms);
      const last = local === team ? until : local(until.ms);
      const compare = first.wall !== from.wall || last.wall !== until.wall
        || first.code !== from.code || last.code !== until.code;
      return {
        local: interval(first, last),
        schedule: compare ? interval(from, end === 1440 ? { ...until, time: "24:00" } : until) : null,
        minutes: (until.ms - from.ms) / minute,
      };
    },
  };
}
