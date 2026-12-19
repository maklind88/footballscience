import { parseDocument, validateImport } from "./document.mjs";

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

export function wasInSeason(item, id) {
  return item.seasonId === id || item.history.some(record => record.seasonId === id);
}

// A continued follow-up still occupies its previous seasons. A later move
// cannot make its original passages available for a second activation there.
function usedSources(model, id) {
  return new Set(model.followUps.filter(f => wasInSeason(f, id))
    .flatMap(f => f.reflectionId ? [f.reflectionId] : f.blockIds));
}

const canFollow = (source, target, allowSame) =>
  (allowSame && target.id === source.id) || target.startsOn > source.endsOn;

function eligibleSeasons(model, sourceId, allowSame, keys) {
  const source = model.seasons.find(s => s.id === sourceId);
  if (!source) return [];
  return model.seasons.filter(s => {
    if (!canFollow(source, s, allowSame)) return false;
    if (!keys.length) return true;
    const used = usedSources(model, s.id);
    return !keys.some(id => used.has(id));
  }).sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.id.localeCompare(b.id));
}

export function targetSeasons(model, note, blockIds = []) {
  if (note?.archivedAt) return [];
  return note ? eligibleSeasons(model, note.seasonId, true, [note.id]) :
    eligibleSeasons(model, model.document?.seasonId, false, blockIds);
}

export function continuationSeasons(model, item) {
  return item.status === "open" ? eligibleSeasons(model, item.seasonId, false,
    item.reflectionId ? [item.reflectionId] : item.blockIds) : [];
}

export function calendarYear(s, year) {
  return s.startsOn === year + "-01-01" && s.endsOn === year + "-12-31";
}

export function focusLink(value) {
  check(value && typeof value === "object" && typeof value.focusId === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value.focusId));
  return { playerId: text(value.playerId, 160, true), focusId: value.focusId };
}

function importDocument(state, cmd, now) {
  const target = season(state, cmd.seasonId);
  check(cmd.confirmed === true && target.id === state.importSeasonId && calendarYear(target, "2026"),
    "Confirm the designated original and season.");
  check(!state.document, "The original is already saved.", 409);
  let parsed;
  try { parsed = validateImport(cmd.text); } catch { check(false, "Choose the complete original file."); }
  check(parsed.year === "2026", "Choose the 2026 document.");
  return { seasonId: target.id, text: cmd.text, createdAt: now };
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
      check(first ? cmd.date <= first.date && cmd.date <= first.scheduledFor : cmd.date <= item.dueDate,
        "Keep the reflection on or before its first follow-up.");
    }
  }
  if (cmd.idp) check(state.idpEnabled === true, "The linked source is unavailable.", 422);
  const idp = cmd.idp ? focusLink(cmd.idp) : existing?.idp;
  const note = {
    id: existing?.id || crypto.randomUUID(), createdAt: existing?.createdAt || now, updatedAt: now,
    seasonId: target.id, date: seasonDate(cmd.date, target), text: text(cmd.text, 4000, true),
    area: choice(cmd.area, ["", "1", "2", "3", "4", "5", "6"]),
    category: choice(cmd.category, ["", ...categories]), source: choice(cmd.source, ["", ...sources]),
    decision: text(cmd.decision ?? existing?.decision, 2000),
    rationale: text(cmd.rationale ?? existing?.rationale, 2000),
    lesson: text(cmd.lesson ?? existing?.lesson, 2000),
    ...(idp && { idp }),
  };
  if (!existing) return [...state.reflections, note];
  return state.reflections.map(row => row === existing ? note : row);
}

function activate(state, cmd, now) {
  const target = season(state, cmd.seasonId);
  check(Array.isArray(cmd.items) && cmd.items.length && cmd.items.length <= 100);
  let ids;
  const used = usedSources(state, target.id);
  const additions = cmd.items.map(item => {
    check(item && Array.isArray(item.blockIds) && item.blockIds.length <= 100);
    const reflection = item.reflectionId && state.reflections.find(r => r.id === item.reflectionId && !r.archivedAt);
    if (item.reflectionId) check(reflection && !item.blockIds.length);
    else {
      check(state.document && item.blockIds.length);
      ids ??= new Set(parseDocument(state.document.text).blocks.map(b => b.id));
      check(item.blockIds.every(id => ids.has(id)));
    }
    const source = season(state, reflection?.seasonId || state.document?.seasonId);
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
      contact: text(item.contact, 160), dueDate: seasonDate(item.dueDate, target, reflection?.date),
    };
  });
  return [...state.followUps, ...additions];
}

function checkIn(state, cmd, now) {
  const entry = state.followUps.find(row => row.id === cmd.id);
  check(entry?.status === "open", "Refresh to see the current follow-up.", 409);
  const current = season(state, entry.seasonId);
  check(cmd.seasonId === undefined || cmd.seasonId === current.id, "The follow-up has changed season.", 409);
  const note = entry.reflectionId && state.reflections.find(n => n.id === entry.reflectionId);
  const earliest = entry.history.at(-1)?.date || note?.date;
  const close = cmd.decision === "close";
  check(cmd.nextSeasonId === undefined || typeof cmd.nextSeasonId === "string");
  const target = cmd.nextSeasonId ? season(state, cmd.nextSeasonId) : current;
  if (target.id !== current.id) {
    check(!close && canFollow(current, target, false), "Choose a later season that does not overlap this season.");
    check(continuationSeasons(state, entry).includes(target), "A source is already in use in that season.", 409);
  }
  if (cmd.link) check(state.idpEnabled === true, "The linked source is unavailable.", 422);
  const record = {
    id: crypto.randomUUID(), createdAt: now, date: seasonDate(cmd.date, current, earliest), scheduledFor: entry.dueDate,
    seasonId: current.id, nextSeasonId: close ? "" : target.id,
    action: text(cmd.action, 2000, true), effect: text(cmd.effect, 2000),
    decision: choice(cmd.decision, ["keep", "adjust", "close"]), nextDate: close ? "" : seasonDate(cmd.nextDate, target),
    ...(cmd.link && { link: focusLink(cmd.link) }),
  };
  check(close || record.nextDate > record.date, "Choose a later follow-up date.");
  // Before season moves were supported every check-in belonged to its parent's season.
  const history = entry.history.map(h => h.seasonId ? h : { ...h, seasonId: current.id, nextSeasonId: current.id });
  return state.followUps.map(row => row === entry ? {
    ...row, seasonId: target.id, updatedAt: now, status: close ? "closed" : "open", dueDate: record.nextDate,
    history: [...history, record],
  } : row);
}

// Produce only fields owned by this command. The original is never resubmitted on edits.
export function applyReviewCommand(state, cmd, now = new Date().toISOString()) {
  check(cmd && typeof cmd.type === "string");
  switch (cmd.type) {
    case "import": return { document: importDocument(state, cmd, now) };
    case "reflection":
    case "archive": return { reflections: changeReflection(state, cmd, now) };
    case "activate": return { followUps: activate(state, cmd, now) };
    case "checkin": return { followUps: checkIn(state, cmd, now) };
    default: check(false);
  }
}
