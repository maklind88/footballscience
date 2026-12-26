import { stringValue as text } from "../domain/videoValues.js";
import { calendarMonthNames, currentIsoDate, formatDate } from "./videoCalendarDates.js";
import { getSchedulePlannerTone } from "../../schedule/events.mjs";

function dateValue(value = "") {
  const candidate = text(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : "";
}

const months = calendarMonthNames.map(name => name.toLowerCase());
const swedishMonths = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];
const monthNames = [...months, ...swedishMonths];
const weekdays = ["sunday sondag", "monday mandag", "tuesday tisdag", "wednesday onsdag", "thursday torsdag", "friday fredag", "saturday lordag"];

function searchText(value) {
  return text(value).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function searchTerms(value) {
  const query = searchText(value).replace(/\b(\d{1,2})\/(\d{1,2})\b/g, (_, d, m) => d.padStart(2, "0") + "/" + m.padStart(2, "0"));
  const terms = query.replace(/\b(?:no|needs)\s+video\b/g, "needs-video").split(/\s+/).filter(term => term && term !== "-");
  const hasMonth = terms.some(term => term.length >= 3 && monthNames.some(name => name.startsWith(term)));
  return terms.map(term => {
    if (["match", "matches", "matcher"].includes(term)) return item => item.eventType === "match";
    if (["training", "traning", "traningar"].includes(term)) return item => item.eventType === "training";
    if (hasMonth && /^\d{1,2}$/.test(term)) return item => Number(item.matchDate?.slice(8)) === Number(term);
    if (/^\d{4}(-\d{2}){0,2}$/.test(term)) return item => item.matchDate?.startsWith(term);
    if (/^\d{2}\/\d{2}(\/\d{4})?$/.test(term)) return item => formatDate(item.matchDate).startsWith(term);
    if (term === "needs-video") return item => !item.hasVideo;
    if (term === "video") return item => item.hasVideo;
    return (_, fields) => fields.includes(term);
  });
}

function searchFields(item, dayOffset) {
  const month = Number(item.matchDate?.slice(5, 7)) - 1;
  const day = new Date(item.matchDate).getUTCDay();
  return searchText([
    item.title, item.opponent, item.competition, item.venue, item.location, item.time,
    item.schedule?.title, item.schedule?.opponent, item.schedule?.location,
    item.latestVideo?.title, item.latestSource?.display_name || item.latestSource?.displayName,
    item.eventType === "match" ? "match" : "training traning",
    item.hasVideo ? "linked local video" : "needs video",
    item.matchDate, months[month], swedishMonths[month], weekdays[day], "day",
    dayOffset === 0 ? "today idag" : dayOffset === -1 ? "yesterday igar" : dayOffset === 1 ? "tomorrow imorgon" : "",
  ].join(" "));
}

function eventType(value = "") {
  const type = text(value).toLowerCase();
  return type === "match" ? "match" : "training";
}

export function inferEventType(value = "", context = {}) {
  const type = text(value).toLowerCase();
  if (type === "match" || type === "training") return type;
  const title = text(context.title).toLowerCase();
  return text(context.opponent) || /\bmatch\b|\svs\.?\s|\s@\s/.test(title) ? "match" : "training";
}

function titleFallback(item = {}) {
  return text(item.title || item.display_name || item.displayName || item.opponent) || "Untitled session";
}

function scheduleSignature(candidate = {}) {
  return [
    text(candidate.scheduleEventId || candidate.id),
    dateValue(candidate.matchDate || candidate.date),
    eventType(candidate.eventType || candidate.type),
    text(candidate.title).toLowerCase(),
  ].join("::");
}

export function normalizeScheduleCandidate(event = {}, source = "schedule") {
  const matchDate = dateValue(event.matchDate || event.match_date || event.eventDate || event.event_date || event.date);
  // Keep the schedule's original category through merges. The player itself only has two modes.
  const scheduleType = text(event.scheduleType || event.eventType || event.event_type || event.type).toLowerCase();
  const type = eventType(scheduleType);
  const scheduleEventId = text(event.scheduleEventId || event.schedule_event_id || event.id);
  const title = titleFallback(event);
  if (!matchDate || !title) return null;
  return {
    key: `schedule:${scheduleEventId || `${matchDate}:${type}:${title}`}`,
    kind: "schedule-candidate",
    source,
    scheduleType,
    scheduleEventId,
    scheduleDayKey: text(event.scheduleDayKey || event.schedule_day_key) || matchDate,
    matchDate,
    eventType: type,
    title,
    opponent: text(event.opponent),
    location: text(event.location || event.venue),
    time: text(event.time || event.starts_at || event.startsAt).slice(0, 5),
    hasVideo: false,
    clipCount: 0,
    videoCount: 0,
    sourceCount: 0,
  };
}

export function normalizeContextScheduleCandidates(context = {}) {
  const state = context.getScheduleState?.() || context.getScheduleStateForVideoAnalysis?.() || {};
  const events = Array.isArray(state.events) ? state.events : [];
  return events
    .map((event) => normalizeScheduleCandidate(event, "schedule-state"))
    .filter(Boolean);
}

export function mergeScheduleCandidates(...candidateLists) {
  const seen = new Set();
  const merged = [];
  for (const list of candidateLists) {
    for (const candidate of Array.isArray(list) ? list : []) {
      const normalized = normalizeScheduleCandidate(candidate, candidate.source || "schedule");
      const key = scheduleSignature(normalized);
      if (!normalized || seen.has(key)) continue;
      seen.add(key);
      merged.push(normalized);
    }
  }
  return merged;
}

export function normalizeLibraryMatch(match = {}) {
  const latestVideo = match.latest_video || match.latestVideo || match.video || null;
  const latestSource = match.latest_source || match.latestSource || match.source || null;
  const metadata = match.metadata && typeof match.metadata === "object" ? match.metadata : {};
  const matchDate = dateValue(match.match_date || match.matchDate || metadata.matchDate);
  const type = inferEventType(match.event_type || match.eventType || metadata.eventType || metadata.event_type, match);
  return {
    key: `match:${text(match.id)}`,
    kind: "match",
    id: text(match.id),
    match,
    latestVideo,
    latestSource,
    matchDate,
    eventType: type,
    title: titleFallback(match),
    opponent: text(match.opponent),
    competition: text(match.competition),
    venue: text(match.venue),
    scheduleEventId: text(match.schedule_event_id || match.scheduleEventId || metadata.scheduleEventId || metadata.schedule_event_id),
    scheduleDayKey: text(match.schedule_day_key || match.scheduleDayKey || metadata.scheduleDayKey || metadata.schedule_day_key) || matchDate,
    hasVideo: Boolean(latestVideo?.id || latestSource?.id || latestSource?.local_video_identifier),
    clipCount: Number(match.clip_count || match.clipCount || 0) || 0,
    videoCount: Number(match.video_count || match.videoCount || (latestVideo ? 1 : 0)) || 0,
    sourceCount: Number(match.source_count || match.sourceCount || (latestSource ? 1 : 0)) || 0,
  };
}

export function isIdpSession(match) {
  return match?.metadata?.sessionKind === "idp";
}

export function isVideoCalendarItem(item) {
  if (isIdpSession(item.match)) return true;
  const day = item.schedule || item;
  const type = day.scheduleType || day.eventType;
  const tone = getSchedulePlannerTone({ type, title: day.title });
  return type === "match" || (type === "training" && tone === "training");
}

export function buildVideoLibraryItems(state = {}) {
  const matches = (state.library?.matches || []).map(normalizeLibraryMatch).filter((item) => item.id);
  // A manual IDP session never occupies the team's scheduled slot on the same day.
  const teamSessions = matches.filter(item => !isIdpSession(item.match));
  const linkedScheduleIds = new Set(teamSessions.map((item) => item.scheduleEventId).filter(Boolean));
  const linkedDayKeys = new Set(teamSessions.map((item) => item.scheduleDayKey || item.matchDate).filter(Boolean));
  const schedule = (state.library?.scheduleCandidates || [])
    .map((candidate) => normalizeScheduleCandidate(candidate, candidate.source || "schedule"))
    .filter(Boolean);
  const byId = new Map(schedule.filter(day => day.scheduleEventId).map(day => [day.scheduleEventId, day]));
  for (const item of matches) item.schedule = byId.get(item.scheduleEventId);
  const scheduleOnly = schedule.filter(candidate => {
    if (linkedScheduleIds.has(candidate.scheduleEventId)) return false;
    return !linkedDayKeys.has(candidate.scheduleDayKey || candidate.matchDate);
  });
  return [...matches, ...scheduleOnly].sort(compareLibraryItems);
}

export function filterVideoLibraryItems(items = [], filters = {}, today = currentIsoDate()) {
  const terms = searchTerms(filters.search);
  const selectedDate = dateValue(filters.date);
  const selectedType = text(filters.type).toLowerCase();
  const reference = Date.parse(today);
  const results = [];
  for (const item of items) {
    if (item.kind === "schedule-candidate" && !isVideoCalendarItem(item)) continue;
    if (selectedDate && item.matchDate !== selectedDate) continue;
    if (selectedType && selectedType !== "all" && item.eventType !== selectedType) continue;
    const offset = (Date.parse(item.matchDate) - reference) / 86400000;
    if (terms.length) {
      const fields = searchFields(item, offset);
      if (!terms.every(matches => matches(item, fields))) continue;
    }
    // Rank only the search overlay. Calendar order and day links stay unchanged.
    const priority = item.hasVideo ? 0 : item.clipCount > 0 ? 1 : 2;
    results.push({ item, priority, distance: Number.isFinite(offset) ? Math.abs(offset) : Infinity });
  }
  return results.sort((a, b) => a.priority - b.priority || a.distance - b.distance || compareLibraryItems(a.item, b.item))
    .map(result => result.item);
}

export function findVideoLibraryItem(state = {}, key = "") {
  return buildVideoLibraryItems(state).find((item) => item.key === key) || null;
}

export function findScheduleCandidate(state = {}, scheduleEventId = "") {
  const id = text(scheduleEventId);
  if (!id) return null;
  return (state.library?.scheduleCandidates || [])
    .map((candidate) => normalizeScheduleCandidate(candidate, candidate.source || "schedule"))
    .find((candidate) => candidate.scheduleEventId === id) || null;
}

function compareLibraryItems(first, second) {
  const firstDate = dateValue(first.matchDate) || "0000-00-00";
  const secondDate = dateValue(second.matchDate) || "0000-00-00";
  if (firstDate !== secondDate) return secondDate.localeCompare(firstDate);
  const firstHasVideo = first.hasVideo ? 0 : 1;
  const secondHasVideo = second.hasVideo ? 0 : 1;
  if (firstHasVideo !== secondHasVideo) return firstHasVideo - secondHasVideo;
  return text(first.title).localeCompare(text(second.title));
}
