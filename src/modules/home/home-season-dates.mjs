const homeDateFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function formatHomeDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) ? homeDateFormat.format(date).replace(",", "") : "";
}

export function isDateInHomeSeason(date, season) {
  return !season || (date >= season.startsOn && date <= season.endsOn);
}

export function clampHomeSeasonDate(date, season) {
  if (!season) return date;
  if (date < season.startsOn) return season.startsOn;
  if (date > season.endsOn) return season.endsOn;
  return date;
}

// A few imported fixtures only declare kick-off in the title, e.g. "(7:30PM ET)".
// Retain the zone as displayed. A later explicit Schedule time takes precedence.
export function splitHomeFixture(title, time = "") {
  const suffix = title.match(/\s+\(((1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])m(?:\s+[a-z]{2,4})?)\)$/i);
  if (!suffix) return { title, time };
  const hour = Number(suffix[2]) % 12 + (suffix[4].toLowerCase() === "p" ? 12 : 0);
  const imported = String(hour).padStart(2, "0") + ":" + (suffix[3] || "00");
  return { title: title.slice(0, suffix.index), time: time || imported, label: time ? "" : suffix[1] };
}
