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
