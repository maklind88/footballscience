import { parseDocument, validateImport, validateSeasonOriginal } from "./document.mjs";
import { originalsOf, inReviewScope, wasInSeason } from "./scope.mjs";
import { carryPlan } from "./carry.mjs";
import { cadences, validIntervalDays } from "./cadence.mjs";
export { originalsOf, inReviewScope, wasInSeason };

export const summaryTopics = ["Keep", "Improve", "Stop", "Start", "Lessons learned", "Next season"];
export const directions = summaryTopics.filter(topic => topic !== "Lessons learned");

export const categories = ["Protect", "Improve", "Develop"];
export const sources = ["My own reflection", "Player", "Captain", "Staff Member", "Department", "Leadership Group", "Other"];

function check(condition, message = "Check the details and try again.", status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

function text(value, max, required = false) {
  const result = value ?? "";
  check(typeof result === "string" && result.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(result));
  check(!required || result.trim());
  return result.trim();
}

function date(value) {
  check(typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) && !value.startsWith("0000") &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, "Choose a valid date.");
  return value;
}

function seasonDate(value, target, earliest = target.startsOn) {
  check(date(value) >= target.startsOn && value <= target.endsOn, "Choose a date in the selected season.");
  check(value >= earliest, "Choose a date on or after the previous entry.");
  return value;
}

function choice(value, choices) {
  const field = value ?? "";
  check(choices.includes(field));
  return field;
}

function season(state, id) {
  const found = state.seasons.find(s => s.id === id);
  check(found, "Select an available season.");
  return found;
}

// A continued follow-up still occupies its previous seasons. A later move
// cannot make its original passages available for a second activation there.
function usedSources(model, id, sourceId) {
  // Line numbers are stable within one immutable original, never across years.
  return new Set(model.followUps.filter(f => wasInSeason(f, id) && (f.reflectionId || f.sourceSeasonId === sourceId))
    .flatMap(f => f.reflectionId ? [f.reflectionId] : f.blockIds));
}

const canFollow = (source, target, allowSame) =>
  (allowSame && target.id === source.id) || target.startsOn > source.endsOn;

function eligibleSeasons(model, sourceId, allowSame, keys, originalId = sourceId) {
  const source = model.seasons.find(s => s.id === sourceId);
  if (!source) return [];
  return model.seasons.filter(s => {
    if (!canFollow(source, s, allowSame)) return false;
    if (!keys.length) return true;
    const used = usedSources(model, s.id, originalId);
    return !keys.some(id => used.has(id));
  }).sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.id.localeCompare(b.id));
}

export function targetSeasons(model, note, blockIds = []) {
  if (note?.archivedAt) return [];
  return note ? eligibleSeasons(model, note.seasonId, true, [note.id]) :
    eligibleSeasons(model, model.document?.seasonId, false, blockIds);
}

export function continuationSeasons(model, item) {
  return item.status === "open" && item.cadence !== "matches-5" ? eligibleSeasons(model, item.seasonId, false,
    item.reflectionId ? [item.reflectionId] : item.blockIds, item.sourceSeasonId) : [];
}

export function calendarYear(s, year) {
  return s.startsOn === year + "-01-01" && s.endsOn === year + "-12-31";
}

export function focusLink(value) {
  check(value && typeof value === "object" && typeof value.focusId === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value.focusId));
  return { playerId: text(value.playerId, 160, true), focusId: value.focusId };
}

export function canImportOriginal(model, season) {
  return Boolean(season && !originalsOf(model).some(d => d.seasonId === season.id) &&
    (Array.isArray(model.additionalOriginals) || (season.id === model.importSeasonId && calendarYear(season, "2026"))));
}

function importDocument(state, cmd, now) {
  const target = season(state, cmd.seasonId);
  if (Array.isArray(state.additionalOriginals)) {
    check(cmd.confirmed === true, "Confirm your private original.");
    check(canImportOriginal(state, target), "An original already exists for this season.", 409);
    try { validateSeasonOriginal(cmd.text, target); } catch { check(false, "Choose the original for this season."); }
    return { seasonId: target.id, text: cmd.text, createdAt: now };
  }
  check(cmd.confirmed === true && target.id === state.importSeasonId && calendarYear(target, "2026"),
    "Confirm the designated original and season.");
  check(!state.document, "The original is already saved.", 409);
  let parsed;
  try { parsed = validateImport(cmd.text); } catch { check(false, "Choose the complete original file."); }
  check(parsed.year === "2026", "Choose the 2026 document.");
  return { seasonId: target.id, text: cmd.text, createdAt: now };
}

// Snapshot only the previous saved content. Neither client-supplied history nor
// nested copies of earlier versions or IDP references belong in the timeline.
const reflectionFields = ["date", "text", "area", "category", "source", "decision", "rationale", "lesson", "direction"];

function preserveVersions(existing, note, now) {
  const previous = Object.fromEntries(reflectionFields.map(key => [key, existing[key] ?? ""]));
  if (reflectionFields.every(key => previous[key] === (note[key] ?? ""))) {
    if (existing.idp?.focusId === note.idp?.focusId && existing.idp?.playerId === note.idp?.playerId) return existing;
    return { ...existing, idp: note.idp, updatedAt: now };
  }
  if (!previous.direction) delete previous.direction;
  const revision = { ...previous, createdAt: existing.createdAt,
    updatedAt: existing.updatedAt || existing.createdAt, replacedAt: now };
  return { ...note, revisions: [...(existing.revisions || []), revision] };
}

function changeReflection(state, cmd, now) {
  const existing = state.reflections.find(row => row.id === cmd.id);
  if (cmd.id || cmd.type === "archive") {
    check(existing && !existing.archivedAt, "Refresh to see the current note.", 409);
  }
  if (cmd.type === "archive") {
    return state.reflections.map(row => row === existing ? { ...row, updatedAt: now, archivedAt: now } : row);
  }
  const target = season(state, cmd.seasonId);
  check(!existing || existing.seasonId === target.id, "Keep this note in its original season.");
  if (existing && cmd.date !== existing.date) {
    for (const item of state.followUps.filter(f => f.reflectionId === existing.id)) {
      const first = item.history[0];
      const dates = [first?.date, first?.scheduledFor, item.dueDate,
        ...(item.reschedules || []).flatMap(move => [move.scheduledFor, move.nextDate])].filter(Boolean);
      check(dates.every(value => cmd.date <= value),
        "Keep the reflection on or before its first follow-up.");
    }
  }
  if (cmd.idp) check(state.idpEnabled === true, "The linked source is unavailable.", 422);
  const idp = cmd.idp ? focusLink(cmd.idp) : existing?.idp;
  const note = {
    id: existing?.id || crypto.randomUUID(), createdAt: existing?.createdAt || now, updatedAt: now,
    seasonId: target.id, date: seasonDate(cmd.date, target), text: text(cmd.text, 4000, true),
    area: choice(cmd.area ?? existing?.area, ["", "1", "2", "3", "4", "5", "6"]),
    category: choice(cmd.category ?? existing?.category, ["", ...categories]),
    source: choice(cmd.source ?? existing?.source, ["", ...sources]),
    decision: text(cmd.decision ?? existing?.decision, 2000),
    rationale: text(cmd.rationale ?? existing?.rationale, 2000),
    lesson: text(cmd.lesson ?? existing?.lesson, 2000),
    direction: choice(cmd.direction ?? existing?.direction, ["", ...directions]),
    ...(idp && { idp }),
  };
  if (!existing) return [...state.reflections, note];
  return state.reflections.map(row => row === existing ? preserveVersions(existing, note, now) : row);
}

function initialSchedule(item, target, reflection) {
  const cadence = choice(item.cadence, ["", ...cadences]);
  const focus = text(item.focus, 500);
  check(cadence || !focus);
  const details = { ...(cadence && { cadence }), ...(focus && { focus }) };
  check(cadence === "custom" || item.intervalDays === undefined);
  if (cadence === "custom") {
    check(validIntervalDays(item.intervalDays), "Enter a whole number of days greater than zero.");
    details.intervalDays = item.intervalDays;
  }
  if (cadence === "matches-5") {
    check(item.dueDate === undefined || item.dueDate === "", "Match milestones have no calendar date.");
    // Original plans started at five. A note can be written mid-season, so require an explicit milestone.
    const first = item.firstMatch === undefined && !reflection ? 5 : item.firstMatch;
    check(Number.isSafeInteger(first) && first > 0 && first % 5 === 0 && Number.isSafeInteger(first + 5),
      "Choose a match number in steps of five.");
    return { ...details, dueDate: "", nextMatch: first };
  }
  check(item.firstMatch === undefined);
  return { ...details, dueDate: seasonDate(item.dueDate, target, reflection?.date) };
}

function activate(state, cmd, now) {
  const target = season(state, cmd.seasonId);
  check(Array.isArray(cmd.items) && cmd.items.length && cmd.items.length <= 100);
  let ids;
  const sourceId = cmd.sourceSeasonId ?? state.document?.seasonId;
  const original = originalsOf(state).find(d => d.seasonId === sourceId);
  const used = usedSources(state, target.id, sourceId);
  const additions = cmd.items.map(item => {
    check(item && Array.isArray(item.blockIds) && item.blockIds.length <= 100);
    const reflection = item.reflectionId && state.reflections.find(r => r.id === item.reflectionId && !r.archivedAt);
    if (item.reflectionId) check(reflection && !item.blockIds.length);
    else {
      check(original && item.blockIds.length);
      ids ??= new Set(parseDocument(original.text).blocks.map(b => b.id));
      check(item.blockIds.every(id => ids.has(id)));
    }
    const source = season(state, reflection?.seasonId || original?.seasonId);
    check(canFollow(source, target, Boolean(reflection)),
      "Choose a later season that does not overlap the source.");
    for (const key of reflection ? [reflection.id] : item.blockIds) {
      check(!used.has(key), "This selection already has a follow-up in that season.", 409);
      used.add(key);
    }
    return {
      id: crypto.randomUUID(), createdAt: now, updatedAt: now, status: "open", history: [],
      sourceSeasonId: source.id, seasonId: target.id,
      blockIds: item.blockIds.slice(), reflectionId: reflection?.id || "",
      agreement: text(item.agreement, 1000, true), category: choice(item.category, ["", ...categories]),
      contact: text(item.contact, 160), ...initialSchedule(item, target, reflection),
    };
  });
  return [...state.followUps, ...additions];
}

function taggedHistory(item) {
  return item.history.map(h => h.seasonId ? h : { ...h, seasonId: item.seasonId, nextSeasonId: item.seasonId });
}

function plannedContinuation(candidate, target, chosen, from, now) {
  const { item, note, title } = candidate;
  check(typeof chosen.cadence === "string" && (chosen.cadence !== "matches-5" || chosen.firstMatch !== undefined));
  const schedule = initialSchedule({
    cadence: chosen.cadence, dueDate: chosen.dueDate, intervalDays: chosen.intervalDays, firstMatch: chosen.firstMatch,
  }, target, note);
  const plan = { ...schedule, seasonId: target.id, carriedFromSeasonId: from, updatedAt: now, status: "open" };
  if (item?.status === "open") {
    // One active thread, with the old occurrence retained as a scheduling event.
    const move = { seasonId: from, nextSeasonId: target.id, createdAt: now, carried: true,
      scheduledFor: item.dueDate, nextDate: schedule.dueDate,
      previousCadence: item.cadence || "", nextCadence: schedule.cadence || "",
      ...(item.intervalDays && { previousIntervalDays: item.intervalDays }),
      ...(schedule.intervalDays && { nextIntervalDays: schedule.intervalDays }),
      ...(item.nextMatch && { scheduledMatch: item.nextMatch }),
      ...(schedule.nextMatch && { nextMatch: schedule.nextMatch }) };
    const updated = { ...item, ...plan, history: taggedHistory(item),
      reschedules: [...(item.reschedules || []), move] };
    for (const key of ["cadence", "intervalDays", "nextMatch"]) if (!(key in schedule)) delete updated[key];
    return updated;
  }
  // Closed records stay closed. Link a fresh plan back without copying their check-ins.
  return { ...plan, id: crypto.randomUUID(), createdAt: now, history: [],
    sourceSeasonId: item?.sourceSeasonId || note.seasonId, reflectionId: item ? item.reflectionId : note.id,
    blockIds: item?.blockIds || [], agreement: text(title, 4000, true),
    category: item?.category || note?.category || "", contact: item?.contact || "",
    ...(item?.focus && { focus: item.focus }), ...(item && { previousFollowId: item.id }) };
}

function carryForward(state, cmd, now) {
  check(cmd.confirmed === true && Array.isArray(cmd.items) && cmd.items.length > 0 && cmd.items.length <= 100,
    "Review and confirm your selection.");
  const { candidates, target } = carryPlan(state, cmd.seasonId);
  check(target && target.id === cmd.nextSeasonId, "Check the next season and try again.", 409);
  const available = new Map(candidates.map(row => [row.key, row]));
  const changes = new Map(), additions = [];
  for (const chosen of cmd.items) {
    const candidate = available.get(chosen?.key);
    check(candidate, "This selection is no longer available.", 409);
    available.delete(chosen.key);
    const entry = plannedContinuation(candidate, target, chosen, cmd.seasonId, now);
    if (candidate.item?.status === "open") changes.set(entry.id, entry);
    else additions.push(entry);
  }
  return state.followUps.map(entry => changes.get(entry.id) || entry).concat(additions);
}

function rebook(state, cmd, now) {
  const item = state.followUps.find(row => row.id === cmd.id);
  check(item?.status === "open" && item.seasonId === cmd.seasonId &&
    inReviewScope(state, item), "Refresh to see this follow-up.", 409);
  const target = season(state, item.seasonId);
  check(inReviewScope(state, target) && !cmd.nextSeasonId && item.cadence !== "matches-5" && item.dueDate);
  const note = item.reflectionId && state.reflections.find(n => n.id === item.reflectionId);
  const dueDate = seasonDate(cmd.nextDate, target, note?.date);
  check(dueDate !== item.dueDate, "Choose a different date.");
  const last = item.history.at(-1)?.date;
  check(!last || dueDate > last, "Choose a date after the last check-in.");
  const move = { seasonId: target.id, nextSeasonId: target.id, createdAt: now,
    scheduledFor: item.dueDate, nextDate: dueDate };
  return state.followUps.map(row => row !== item ? row : {
    ...row, dueDate, updatedAt: now, reschedules: [...(row.reschedules || []), move],
  });
}

function updateFollowUp(state, cmd, now) {
  const entry = state.followUps.find(row => row.id === cmd.id);
  check(entry?.status === "open", "Refresh to see the current follow-up.", 409);
  const current = season(state, entry.seasonId);
  const reschedule = cmd.type === "reschedule";
  check(cmd.seasonId === current.id || (!reschedule && cmd.seasonId === undefined), "The follow-up has changed season.", 409);
  check(cmd.nextSeasonId === undefined || typeof cmd.nextSeasonId === "string");
  const target = cmd.nextSeasonId ? season(state, cmd.nextSeasonId) : current;
  if (reschedule || target.id !== current.id) {
    check(entry.cadence !== "matches-5", "Match milestones belong to their original follow-up season.");
    check(cmd.decision !== "close" && canFollow(current, target, false), "Choose a later season that does not overlap this season.");
    check(continuationSeasons(state, entry).includes(target), "A source is already in use in that season.", 409);
  }
  // Before season moves were supported every check-in belonged to its parent's season.
  const history = taggedHistory(entry);
  const updated = { ...entry, seasonId: target.id, updatedAt: now, history };
  if (reschedule) {
    const move = {
      seasonId: current.id, nextSeasonId: target.id, scheduledFor: entry.dueDate,
      nextDate: seasonDate(cmd.nextDate, target, entry.dueDate), createdAt: now,
    };
    updated.dueDate = move.nextDate;
    updated.reschedules = [...(entry.reschedules || []), move];
  } else {
    const record = checkIn(state, cmd, entry, current, target, now);
    updated.status = record.decision === "close" ? "closed" : "open";
    updated.dueDate = record.nextDate;
    if (entry.cadence === "matches-5") updated.nextMatch = record.nextMatch;
    if (record.nextCadence !== undefined) {
      if (record.nextCadence) updated.cadence = record.nextCadence;
      else delete updated.cadence;
      if (record.nextIntervalDays) updated.intervalDays = record.nextIntervalDays;
      else delete updated.intervalDays;
    }
    updated.history.push(record);
  }
  return state.followUps.map(row => row === entry ? updated : row);
}

function summarySelection(summary) {
  check(summary && typeof summary === "object" && !Array.isArray(summary));
  return { topic: choice(summary.topic, summaryTopics), text: text(summary.text, 2000, true) };
}

// A moved follow-up still contributes to the year in which the check-in was made.
export function canSelectCheckin(model, item, entry) {
  const active = row => inReviewScope(model, row) && !row.archivedAt;
  if (!item?.id || !entry?.id || !active(item) || !active(entry) ||
      (entry.summary && !active(entry.summary))) return false;
  const ids = [item.seasonId, item.sourceSeasonId, entry.seasonId || item.seasonId];
  if (!ids.every(id => model.seasons.some(s => s.id === id && active(s)))) return false;
  const source = item.reflectionId ? model.reflections.find(n => n.id === item.reflectionId)
    : item.blockIds?.length && originalsOf(model).find(doc => doc.seasonId === item.sourceSeasonId);
  return Boolean(active(source) && source.seasonId === item.sourceSeasonId);
}

function changeCheckinSummary(state, cmd) {
  const item = state.followUps.find(row => row.id === cmd.id);
  const entry = item?.history.find(row => row.id === cmd.entryId);
  check(canSelectCheckin(state, item, entry) && cmd.seasonId === (entry.seasonId || item.seasonId),
    "Refresh to see the current check-in.", 409);
  seasonDate(entry.date, season(state, cmd.seasonId));
  const selected = { ...entry };
  if (cmd.summary === null) {
    check(entry.summary, "This check-in is no longer selected.", 409);
    delete selected.summary;
  } else selected.summary = summarySelection(cmd.summary);
  const history = item.history.map(row => row === entry ? selected : row);
  return state.followUps.map(row => row === item ? { ...item, history } : row);
}

function checkIn(state, cmd, entry, current, target, now) {
  const note = entry.reflectionId && state.reflections.find(n => n.id === entry.reflectionId);
  const earliest = entry.history.at(-1)?.date || note?.date;
  const close = cmd.decision === "close";
  const match = entry.cadence === "matches-5";
  const rationale = text(cmd.rationale, 2000);
  const nextFocus = text(cmd.nextFocus, 2000);
  if (match) {
    check(cmd.nextDate === undefined || cmd.nextDate === "", "Match milestones have no next calendar date.");
    check(Number.isSafeInteger(entry.nextMatch) && entry.nextMatch > 0 && entry.nextMatch % 5 === 0 &&
      (close || Number.isSafeInteger(entry.nextMatch + 5)));
  }
  const summary = cmd.summary === undefined ? undefined : summarySelection(cmd.summary);
  if (cmd.link) check(state.idpEnabled === true, "The linked source is unavailable.", 422);
  const record = {
    id: crypto.randomUUID(), createdAt: now, date: seasonDate(cmd.date, current, earliest), scheduledFor: entry.dueDate,
    seasonId: current.id, nextSeasonId: close ? "" : target.id,
    action: text(cmd.action, 2000, true), effect: text(cmd.effect, 2000),
    ...(summary && { summary }),
    ...(rationale && { rationale }), ...(nextFocus && { nextFocus }),
    decision: choice(cmd.decision, ["keep", "adjust", "close"]), nextDate: close || match ? "" : seasonDate(cmd.nextDate, target),
    ...(match && { scheduledMatch: entry.nextMatch, nextMatch: close ? null : entry.nextMatch + 5 }),
    ...(cmd.link && { link: focusLink(cmd.link) }),
  };
  check(close || match || record.nextDate > record.date, "Choose a later follow-up date.");
  if (cmd.nextCadence !== undefined || cmd.nextIntervalDays !== undefined) {
    check(!close && !match && typeof cmd.nextCadence === "string" && cmd.nextCadence !== "matches-5",
      "Change the repeat interval only when continuing a calendar follow-up.");
    const schedule = initialSchedule({
      cadence: cmd.nextCadence, intervalDays: cmd.nextIntervalDays, dueDate: record.nextDate,
    }, target);
    if (schedule.cadence !== entry.cadence || schedule.intervalDays !== entry.intervalDays) {
      record.previousCadence = entry.cadence || "";
      record.nextCadence = schedule.cadence || "";
      if (entry.intervalDays) record.previousIntervalDays = entry.intervalDays;
      if (schedule.intervalDays) record.nextIntervalDays = schedule.intervalDays;
    }
  }
  return record;
}

// Produce only fields owned by this command. The original is never resubmitted on edits.
export function applyReviewCommand(state, cmd, now = new Date().toISOString()) {
  check(cmd && typeof cmd.type === "string");
  switch (cmd.type) {
    case "import": return { document: importDocument(state, cmd, now) };
    case "reflection":
    case "archive": return { reflections: changeReflection(state, cmd, now) };
    case "activate": return { followUps: activate(state, cmd, now) };
    case "carry": return { followUps: carryForward(state, cmd, now) };
    case "rebook": return { followUps: rebook(state, cmd, now) };
    case "checkin-summary": return { followUps: changeCheckinSummary(state, cmd) };
    case "reschedule":
    case "checkin": return { followUps: updateFollowUp(state, cmd, now) };
    default: check(false);
  }
}
