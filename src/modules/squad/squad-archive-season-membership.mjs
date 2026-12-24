import { normalizeSquadAvailabilityPeriod } from "./squad-availability-period.mjs";
import { playerProfileRosterTypeOptions } from "./player-profile-options.mjs";

const teamDateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
const validDate = (day) => Boolean(normalizeSquadAvailabilityPeriod({ startDate: day, endDate: day }));
const rosterCategories = new Map(playerProfileRosterTypeOptions.flatMap(({ key, label, countsInSquad }) =>
  [key, label.toLowerCase()].map((value) => [value, countsInSquad === true])
));

function teamDay(value) {
  if (validDate(value)) return value;
  const iso = typeof value === "string" && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    validDate(value.slice(0, 10));
  const timestamp = iso || value instanceof Date ? new Date(value).valueOf() : NaN;
  return Number.isFinite(timestamp) ? teamDateFormat.format(timestamp) : "";
}

export function getArchivedPlayerSeasonRange(player, season, today = new Date()) {
  const { startsOn, endsOn } = season ?? {};
  const archived = teamDay(player?.archivedAt);
  const currentDay = teamDay(today);
  if (!archived || !currentDay || !normalizeSquadAvailabilityPeriod({ startDate: startsOn, endDate: endsOn })) return null;
  const through = [endsOn, archived, currentDay].sort()[0];
  return startsOn <= through ? { from: startsOn, through } : null;
}

function indexByPlayerId(entries) {
  const index = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (typeof entry?.playerId !== "string" || !entry.playerId) continue;
    const entriesForPlayer = index.get(entry.playerId) ?? [];
    entriesForPlayer.push(entry);
    index.set(entry.playerId, entriesForPlayer);
  }
  return index;
}

function readRosterChange(entry) {
  if (entry.type === "roster-archived") return false;
  if (entry.type === "roster-restored") return true;
  const roster = entry.changes?.find?.(({ field }) => field === "Roster type");
  const getCategory = (value) => rosterCategories.get(String(value ?? "").trim().toLowerCase());
  const next = getCategory(roster?.to);
  if (typeof next === "boolean" && next !== getCategory(roster?.from)) return next;
  return entry.type === "player-added" && !roster ? true : undefined;
}

function getMembershipEvidence(player, entries) {
  const archived = teamDay(player.archivedAt);
  const archivedAt = Date.parse(player.archivedAt);
  const created = teamDay(player.createdAt);
  const events = entries.flatMap((entry) => {
    const day = teamDay(entry.createdAt);
    const timestamp = Date.parse(entry.createdAt);
    const joined = readRosterChange(entry);
    const isLifecycle = entry.type === "roster-archived" || entry.type === "roster-restored";
    const isAdded = entry.type === "player-added";
    return day && Number.isFinite(timestamp) && timestamp < archivedAt && typeof joined === "boolean"
      ? [{ day, timestamp, joined, isLifecycle, isAdded }] : [];
  }).sort((left, right) => left.timestamp - right.timestamp);

  const memberships = [];
  const gaps = [];
  const firstIsEntry = events[0]?.joined || events[0]?.isAdded;
  const earlierMoves = Math.max(0, (player.archiveVersion || 1) - 1);
  const hasCompleteArchiveHistory = events.filter(({ isLifecycle }) => isLifecycle).length >= earlierMoves;
  let since = !firstIsEntry && hasCompleteArchiveHistory && created && Date.parse(player.createdAt) < archivedAt ? created : "";
  let inactiveSince = "";
  for (const event of events) {
    if (event.joined) {
      if (inactiveSince) gaps.push({ from: inactiveSince, through: event.day });
      since ||= event.day;
      inactiveSince = "";
    } else {
      if (since) memberships.push({ from: since, through: event.day });
      since = "";
      inactiveSince ||= event.day;
    }
  }
  if (since) memberships.push({ from: since, through: archived });
  if (inactiveSince) gaps.push({ from: inactiveSince, through: archived });
  return { memberships, gaps };
}

export function selectArchivedPlayersForSeason(players, season, { changeLog, records, today } = {}) {
  if (!season) return players;
  const changesByPlayer = indexByPlayerId(changeLog);
  const recordsByPlayer = indexByPlayerId(records);
  return players.filter((player) => {
    const range = getArchivedPlayerSeasonRange(player, season, today);
    if (!range) return false;
    const { memberships, gaps } = getMembershipEvidence(player, changesByPlayer.get(player.id) || []);
    if (memberships.some(({ from, through }) => from <= range.through && range.from <= through)) return true;
    return (recordsByPlayer.get(player.id) || []).some(({ date, archivedAt, deletedAt }) =>
      !archivedAt && !deletedAt && validDate(date) && range.from <= date && date <= range.through &&
      !gaps.some(({ from, through }) => from < date && date < through)
    );
  });
}
