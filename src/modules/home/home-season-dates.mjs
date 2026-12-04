export function isDateInHomeSeason(date, season) {
  return !season || (date >= season.startsOn && date <= season.endsOn);
}

export function clampHomeSeasonDate(date, season) {
  if (!season) return date;
  if (date < season.startsOn) return season.startsOn;
  if (date > season.endsOn) return season.endsOn;
  return date;
}
