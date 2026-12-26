import { miniGamePrinciples } from "../constants/miniGamePrinciples.js";
import { videoAnalysisOutcomes } from "../constants/outcomes.js";
import { videoAnalysisSubPhases } from "../constants/subPhases.js";
import { isPlayerOnlyClip } from "./clipInstanceService.js";
import { clipSituations, situationStats } from "./clipSituations.js";
import { clipMiniGamePrincipleLabels } from "./miniGamePrincipleService.js";
import { calendarMonthNames } from "./videoCalendarDates.js";
import { isIdpSession } from "./videoLibraryService.js";

export const clipLibraryGroupModes = Object.freeze([
  { id: "none", label: "None" },
  { id: "subPhase", label: "Sub-phase" },
  { id: "player", label: "Player" },
  { id: "miniGamePrinciple", label: "MG Principle" },
  { id: "outcome", label: "Outcome" },
]);

const browseFields = ["search", "phase", "subPhase", "playerId", "miniGamePrincipleId", "outcome", "unit", "descriptorValue", "tag", "ownerId"];
const multiFields = new Set(["subPhase", "playerId", "miniGamePrincipleId", "outcome", "ownerId"]);
const matchScope = /^match:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

export function clipLibraryFacetValues(value) {
  return [...new Set((Array.isArray(value) ? value : [value]).filter(item => typeof item === "string")
    .map(item => item.trim().slice(0, 180)).filter(Boolean))];
}

function normalizeBrowseField(key, value) {
  if (!multiFields.has(key)) return String(value || "").slice(0, key === "search" ? 120 : 180);
  const values = clipLibraryFacetValues(value);
  return values.length > 1 ? values : values[0] || "";
}

export function clipLibraryQueryFilters(filters) {
  const singles = { ...filters };
  const multiple = {};
  for (const key of multiFields) {
    if (!Array.isArray(singles[key])) continue;
    multiple[key] = singles[key];
    delete singles[key];
  }
  return Object.keys(multiple).length ? { ...singles, libraryFacets: JSON.stringify(multiple) } : singles;
}

export function clipLibrarySavedSearchTitle(filters, state) {
  const names = (key, entries, label) => clipLibraryFacetValues(filters[key])
    .map(id => entries.find(entry => entry.id === id)?.[label] || id).join(", ");
  const source = filters.scope === "current" ? "Current video"
    : filters.scope === "training" ? "Training" : filters.scope === "match" ? "Matches"
    : clipLibrarySourceOptions(state).get(filters.scope);
  return [filters.search.trim(), source, filters.phase, names("subPhase", [], ""),
    names("playerId", state.players || [], "name"), names("miniGamePrincipleId", miniGamePrinciples, "label"),
    names("outcome", [], ""), ...clipLibraryFacetValues(filters.ownerId).map(id => state.staff?.names?.get(id) || "Staff " + id.slice(0,6)),
    filters.unit, filters.tag].filter(Boolean).join(" / ") || "Video analysis search";
}

export function normalizedClipLibraryFilters(filters = {}, state = {}) {
  const scope = String(filters.scope || "all");
  return {
    ...Object.fromEntries(browseFields.map(key => [key, normalizeBrowseField(key, filters[key])])),
    scope: (scope === "current" && state.video?.id) || ["match","training"].includes(scope) || matchScope.test(scope) ? scope : "all",
  };
}

export function clipLibraryScopeParams(scope, state) {
  if (scope === "current") return { matchId: state.match?.id || "", videoId: state.video?.id || "" };
  return { matchId: String(scope || "").match(matchScope)?.[1] || "" };
}

export function clipLibraryBrowseFilters(state = {}) {
  return normalizedClipLibraryFilters(state.clipLibrary?.browse?.filters, state);
}

export function clipLibrarySavedFilterEntries(state = {}) {
  return (state.savedSearches || []).flatMap(item => {
    const filters = item.search_json || item.searchJson || item.search;
    const id = item.id || item.title;
    return id && filters && !filters.intelligence?.queryText ? [{ id, title: item.title || "Saved filter", filters }] : [];
  });
}

export function clipLibraryFilterSignature(filters, state) {
  return JSON.stringify(normalizedClipLibraryFilters(filters, state), (_key, value) => (
    Array.isArray(value) ? [...value].sort() : value
  ));
}

export function clipLibraryGroupBy(state = {}) {
  return state.clipLibrary?.groupBy || "none";
}

export function clipsForClipLibrary(state = {}) {
  return state.clipLibrary?.analysisResults ?? state.clipLibrary?.browse?.clips ?? state.clips ?? [];
}

export function clipStartMs(clip = {}) {
  return Math.max(0, Math.round(Number(clip.startMs ?? clip.start_ms ?? 0)));
}

export function clipEndMs(clip = {}) {
  const startMs = clipStartMs(clip);
  return Math.max(startMs + 1, Math.round(Number(clip.endMs ?? clip.end_ms ?? startMs + 1)));
}

export function clipDurationMs(clip = {}) {
  return Math.max(1, clipEndMs(clip) - clipStartMs(clip));
}

export function playerEntries(clip = {}) {
  return (Array.isArray(clip.players) ? clip.players : [])
    .map((player) => ({
      id: String(player.player_id || player.playerId || player.id || "").trim(),
      label: String(player.player_label || player.playerLabel || player.name || player.player_id || player.playerId || "").trim(),
    }))
    .filter((player) => player.id || player.label);
}

export function uniqueClipValues(values = []) {
  const seen = new Set();
  const result = [];
  for (const value of values) {
    const text = String(value || "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
  }
  return result;
}

export function clipLibraryGroupValues(clip = {}, groupBy = "subPhase") {
  if (groupBy === "player") {
    const players = playerEntries(clip).map((player) => player.label || player.id).filter(Boolean);
    return players.length ? uniqueClipValues(players) : ["Unit clips"];
  }
  if (groupBy === "miniGamePrinciple") {
    const labels = clipMiniGamePrincipleLabels(clip);
    return labels.length ? labels : ["No MG principle"];
  }
  if (groupBy === "outcome") return [String(clip.outcome || "Neutral").trim() || "Neutral"];
  if (isPlayerOnlyClip(clip)) return ["Player"];
  return [String(clip.subPhase || clip.sub_phase || "No sub-phase").trim() || "No sub-phase"];
}

function modeOrder(mode = "subPhase") {
  if (mode === "subPhase") return new Map(videoAnalysisSubPhases.map((label, index) => [label, index]));
  if (mode === "outcome") return new Map(videoAnalysisOutcomes.map((label, index) => [label, index]));
  if (mode === "miniGamePrinciple") return new Map(miniGamePrinciples.map((principle, index) => [principle.label, index]));
  return new Map();
}

export function buildClipLibraryGroups(clips = [], groupBy = "subPhase") {
  if (groupBy === "none") return clips.length ? [{ label: "Clips", clips, ...situationStats(clipSituations(clips)) }] : [];
  const groups = new Map();
  for (const clip of clips) {
    for (const value of clipLibraryGroupValues(clip, groupBy)) {
      const list = groups.get(value) || [];
      list.push(clip);
      groups.set(value, list);
    }
  }
  const order = modeOrder(groupBy);
  return [...groups.entries()]
    .map(([label, groupClips]) => ({
      label,
      clips: groupClips.slice().sort((a, b) => clipStartMs(a) - clipStartMs(b)),
      ...situationStats(clipSituations(groupClips)),
    }))
    .sort((a, b) => {
      const aOrder = order.has(a.label) ? order.get(a.label) : Number.MAX_SAFE_INTEGER;
      const bOrder = order.has(b.label) ? order.get(b.label) : Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return a.label.localeCompare(b.label);
    });
}

export function buildClipLibraryClipOrder(clips = [], groupBy = "subPhase") {
  const seen = new Set();
  const orderedIds = [];
  for (const group of buildClipLibraryGroups(clips, groupBy)) {
    for (const clip of group.clips || []) {
      const id = String(clip?.id || "").trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      orderedIds.push(id);
    }
  }
  return orderedIds;
}

export function buildClipLibraryStats(clips = []) {
  return {
    clips: clips.length,
    ...situationStats(clipSituations(clips)),
    subPhases: uniqueClipValues(clips.map((clip) => (isPlayerOnlyClip(clip) ? "Player" : clip.subPhase || clip.sub_phase))).length,
    players: uniqueClipValues(clips.flatMap((clip) => playerEntries(clip).map((player) => player.label || player.id))).length,
    principles: uniqueClipValues(clips.flatMap((clip) => clipMiniGamePrincipleLabels(clip))).length,
  };
}

export function clipMatchesLibraryGroup(clip = {}, groupBy = "subPhase", value = "") {
  const target = String(value || "").trim();
  if (!target) return false;
  return clipLibraryGroupValues(clip, groupBy).includes(target);
}

export function primaryPlayerLabel(clip = {}) {
  return playerEntries(clip)[0]?.label || "Unit";
}

export function clipOutcome(clip = {}) {
  return String(clip.outcome || "Neutral").trim() || "Neutral";
}

function clipEventDate(value) {
  const iso = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const date = new Date(iso + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(iso)) return "";
  return [date.getUTCDate(), calendarMonthNames[date.getUTCMonth()], date.getUTCFullYear()].join(" ");
}

function fixtureTitle(event, match, clip) {
  const titles = [event?.title, match.title, clip.matchTitle, clip.match_title];
  const videoTitle = String(clip.videoTitle || clip.video_title || match.latest_video?.title || match.latestVideo?.title || "").trim();
  return titles.map(value => String(value || "").trim()).find(title =>
    title && title !== "Source not linked" && !/\.(?:mp4|mov|m4v|webm|mkv|avi|mxf|mts|m2ts|wmv|mpg|mpeg)$/i.test(title)
    && (title === event?.title || title !== videoTitle)
  ) || "Match";
}

export function clipSessionEvent(state, match = {}, clip = {}) {
  const eventId = match.schedule_event_id || match.scheduleEventId || match.metadata?.scheduleEventId
    || match.metadata?.schedule_event_id || clip.scheduleEventId || clip.schedule_event_id;
  const event = eventId && state.library?.scheduleCandidates?.find(item => item.scheduleEventId === eventId);
  const kind = event?.eventType || match.event_type || match.eventType || match.metadata?.eventType
    || match.metadata?.event_type || clip.eventType || clip.event_type;
  return { event, kind };
}

function sessionDetails(match, state, clip = {}) {
  const { event, kind } = clipSessionEvent(state, match, clip);
  const type = String(kind).toLowerCase() === "training" ? "Training" : "Match";
  const title = isIdpSession(match) ? match.title || "IDP" : type === "Training" ? type : fixtureTitle(event, match, clip);
  const day = event?.matchDate || match.schedule_day_key || match.scheduleDayKey
    || match.metadata?.scheduleDayKey || match.metadata?.schedule_day_key
    || match.match_date || match.matchDate || clip.matchDate || clip.match_date || "";
  const date = clipEventDate(day);
  const label = `${title} (${date || "No date"})`;
  return { type, title, date, day: String(day), time: event?.time, label, kind };
}

export function playerSessionHeading(state) {
  const match = state.pendingScheduleLink || state.match;
  if (!match) return "";
  const { label, date, kind } = sessionDetails(match, state);
  return date || kind ? label : "";
}

export function clipSourceDetails(clip = {}, state = {}) {
  // A library page can contain many fixtures; the open video is not a default for other clips.
  const id = clip.matchId || clip.match_id || clip.match?.id;
  const match = (id && state.library?.matches?.find(item => item.id === id))
    || clip.match || (id && state.match?.id === id && state.match) || {};
  return sessionDetails(match, state, clip);
}

export function clipLibrarySourceOptions(state = {}) {
  const sessions = new Map();
  for (const match of state.library?.matches || []) {
    if (!match.id) continue;
    const { label, day, time } = sessionDetails(match, state);
    const count = match.clip_count ?? match.clipCount;
    const detail = time || (Number.isInteger(count) ? `${count} ${count === 1 ? "clip" : "clips"}` : "");
    sessions.set(`match:${match.id}`, { label, day, detail });
  }

  // Different sessions can share a date or have no date. Keep each ID selectable.
  const totals = new Map();
  for (const { label } of sessions.values()) totals.set(label, (totals.get(label) || 0) + 1);
  const seen = new Map();
  const options = new Map();
  for (const [id, { label, detail }] of [...sessions].sort((a, b) => b[1].day.localeCompare(a[1].day))) {
    const text = totals.get(label) > 1 && detail ? `${label} · ${detail}` : label;
    const index = (seen.get(text) || 0) + 1;
    seen.set(text, index);
    options.set(id, index === 1 ? text : `${text} #${index}`);
  }
  return options;
}

export function clipSourceLine(clip = {}, state = {}) {
  const { title, date } = clipSourceDetails(clip, state);
  return [title, date].filter(Boolean).join(" · ");
}
