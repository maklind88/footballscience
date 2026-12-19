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
  check(typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, "Choose a valid date.");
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
  check(calendarYear(target, "2026"), "Select the full 2026 season.");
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
  const idp = cmd.idp ? focusLink(cmd.idp) : existing?.idp;
  const note = {
    id: existing?.id || crypto.randomUUID(), createdAt: existing?.createdAt || now, updatedAt: now,
    seasonId: target.id, date: date(cmd.date), text: text(cmd.text, 4000, true),
    area: choice(cmd.area, ["", "1", "2", "3", "4", "5", "6"]),
    category: choice(cmd.category, ["", ...categories]), source: choice(cmd.source, ["", ...sources]),
    ...(idp && { idp }),
  };
  if (!existing) return [...state.reflections, note];
  return state.reflections.map(row => row === existing ? note : row);
}

function activate(state, cmd, now) {
  const target = season(state, cmd.seasonId);
  check(Array.isArray(cmd.items) && cmd.items.length && cmd.items.length <= 100);
  const ids = new Set(state.document ? parseDocument(state.document.text).blocks.map(b => b.id) : []);
  const used = new Set(state.followUps.filter(f => f.seasonId === target.id)
    .flatMap(f => [...f.blockIds, f.reflectionId].filter(Boolean)));
  const additions = cmd.items.map(item => {
    check(item && Array.isArray(item.blockIds) && item.blockIds.length <= 100);
    const reflection = item.reflectionId && state.reflections.find(r => r.id === item.reflectionId && !r.archivedAt);
    if (item.reflectionId) {
      check(reflection && !item.blockIds.length && season(state, reflection.seasonId).startsOn <= target.startsOn);
    } else {
      check(item.blockIds.length && item.blockIds.every(id => ids.has(id)) && calendarYear(target, "2027"),
        "Choose a source and the full 2027 season.");
    }
    for (const key of reflection ? [reflection.id] : item.blockIds) {
      check(!used.has(key), "This selection already has a follow-up in that season.", 409);
      used.add(key);
    }
    return {
      id: crypto.randomUUID(), createdAt: now, updatedAt: now, status: "open", history: [],
      sourceSeasonId: reflection?.seasonId || state.document.seasonId, seasonId: target.id,
      blockIds: item.blockIds.slice(), reflectionId: reflection?.id || "",
      agreement: text(item.agreement, 1000, true), category: choice(item.category, ["", ...categories]),
      contact: text(item.contact, 160), dueDate: date(item.dueDate),
    };
  });
  return [...state.followUps, ...additions];
}

function checkIn(state, cmd, now) {
  const entry = state.followUps.find(row => row.id === cmd.id);
  check(entry?.status === "open", "Refresh to see the current follow-up.", 409);
  const close = cmd.decision === "close";
  const record = {
    id: crypto.randomUUID(), createdAt: now, date: date(cmd.date), scheduledFor: entry.dueDate,
    action: text(cmd.action, 2000, true), effect: text(cmd.effect, 2000),
    decision: choice(cmd.decision, ["keep", "adjust", "close"]), nextDate: close ? "" : date(cmd.nextDate),
    ...(cmd.link && { link: focusLink(cmd.link) }),
  };
  check(close || record.nextDate > record.date, "Choose a later follow-up date.");
  return state.followUps.map(row => row === entry ? {
    ...row, updatedAt: now, status: close ? "closed" : "open", dueDate: record.nextDate,
    history: [...row.history, record],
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
