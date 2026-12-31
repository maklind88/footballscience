const { randomUUID } = require("node:crypto");
const { isDay } = require("./medical-player-participation.js");

const shift = (day, delta) => new Date(Date.parse(day) + delta * 86400000).toISOString().slice(0, 10);
const weekday = day => (new Date(day).getUTCDay() + 6) % 7;
const id = s => typeof s === "string" && /^[A-Za-z0-9_:-]{1,193}$/.test(s);
const problems = new Set(["Could not start", "Could not finish", "Equipment unavailable", "Other"]);

function check(ok, reason = "Invalid schedule.", status = 400) {
  if (!ok) throw Object.assign(new Error(reason), { rehabStatus: status });
}
function line(value, max, required = false) {
  check(typeof value === "string" && value.length <= max && !value.includes("\0") && (!required || value.trim()));
  return value.trim();
}
function version(row, expected) {
  check((row?.revision ?? 0) === expected, "This day changed. Refresh before editing.", 409);
}

function validIds(ids) {
  return Array.isArray(ids) && ids.length > 0 && ids.length <= 32 &&
    ids.every(id) && new Set(ids).size === ids.length;
}

function pasteIds(body) {
  if (body.exerciseIds !== undefined) {
    check(body.exerciseId === undefined && validIds(body.exerciseIds));
    return body.exerciseIds;
  }
  check(body.exerciseId === null || id(body.exerciseId));
  return body.exerciseId === null ? null : [body.exerciseId];
}

function prescription(input, library, media) {
  const name = line(input?.name, 90, true);
  const catalog = input.catalog || "";
  if (catalog) check(library.get(catalog)?.name === name, "Choose a matching exercise from the bank.");
  return { name, catalog, dose: line(input.dose, 90, true), note: line(input.note ?? "", 180),
    area: line(input.area ?? "", 48), ...(media ? { media } : {}) };
}

function planWindow(body, today) {
  const { day, until = day, action } = body;
  check(isDay(day) && isDay(until) && day <= until && until <= shift(day, 90));
  check(day >= today && day <= shift(today, 730), "Only today and future dates can be planned.");
  if (action === "paste") {
    check(isDay(body.source) && body.source !== day && until === day && Number.isInteger(body.sourceRevision));
    pasteIds(body);
    return [day, day];
  }
  if (action === "reorder") {
    check(until === day && validIds(body.exerciseIds));
    return [day, day];
  }
  if (action === "copy") {
    check(isDay(body.source) && [1, 7].includes(body.span));
    check(body.span === 1 || (!weekday(body.source) && !weekday(day)), "Choose a Monday.");
    return [day, shift(day, body.span - 1)];
  }
  return [day, until];
}

function checkExercise(next, item, match) {
  check(!next.rest, "A selected day is marked for rest. Remove rest first or change the repeat days.");
  check(match || next.exercises.length < 32, "A day can have up to 32 exercises.");
  check(!next.exercises.some(x => x.id !== item.id && x.name.toLowerCase() === item.name.toLowerCase()),
    "Exercise already scheduled on " + next.day + ". Edit it instead.");
}

// Only apply typed commands. Incoming form data can never supply response fields.
function changeSchedule(body, snapshot, library, source = [], media) {
  const { day, action, until = day, exerciseId } = body;
  const rows = new Map(snapshot.days.map(row => [row.day, row]));
  const read = key => {
    const old = rows.get(key);
    return { day: key, revision: old?.revision ?? 0, exercises: old?.exercises || [], rest: old?.rest || false };
  };
  if (action === "paste") {
    const original = source.find(row => row.day === body.source && row.playerId === body.playerId && row.planId === body.planId);
    check(original && original.revision === body.sourceRevision, "The original day changed. Copy it again.", 409);
    version(rows.get(day), body.revision);
    const ids = pasteIds(body);
    if (ids) {
      const selected = original.exercises.filter(item => ids.includes(item.id));
      check(selected.length === ids.length, "Exercise not found. Copy it again.", 409);
      const next = read(day);
      next.exercises = [...next.exercises];
      for (const exercise of selected) {
        const item = { id: randomUUID(), ...prescription(exercise, library, exercise.media) };
        checkExercise(next, item);
        next.exercises.push(item);
      }
      return [next];
    }
    source = [original];
  }
  if (action === "copy" || action === "paste") {
    const repeated = new Map();
    const changes = [];
    for (const row of source) {
      const offset = (Date.parse(row.day) - Date.parse(body.source)) / 86400000;
      check(offset >= 0 && offset < (action === "paste" ? 1 : body.span));
      const next = read(shift(day, offset));
      if (next.rest || next.exercises.length || rows.get(next.day)?.drawing || (!row.rest && !row.exercises.length && !row.drawing)) continue;
      next.exercises = row.exercises.map(item => {
        if (!repeated.has(item.id)) repeated.set(item.id, randomUUID());
        return { id: repeated.get(item.id), ...prescription(item, library, item.media) };
      });
      changes.push({ ...next, rest: row.rest, drawing: row.drawing });
    }
    check(changes.length, "No empty destination dates. Nothing was overwritten.", 409);
    return changes;
  }

  version(rows.get(day), body.revision);
  const current = read(day);
  if (action === "reorder") {
    const ids = body.exerciseIds;
    const byId = new Map(current.exercises.map(item => [item.id, item]));
    check(!current.rest && validIds(ids) && ids.length === current.exercises.length && ids.every(key => byId.has(key)),
      "Exercise list changed. Reload the day.", 409);
    check(current.exercises.every((item, i) => !item.response || ids[i] === item.id),
      "Reported exercises cannot be moved.", 409);
    return [{ ...current, exercises: ids.map(key => byId.get(key)) }];
  }
  const existing = current.exercises.find(x => x.id === exerciseId);
  if (action === "board") {
    const b = body.drawing;
    check(!current.rest && b?.version === 1 && Array.isArray(b.tacticalFrames) &&
      Buffer.byteLength(JSON.stringify(b)) <= 160 * 1024, "Invalid or oversized drawing.");
    return [{ ...current, drawing: b }];
  }
  if (action === "rest" || action === "unset") {
    check(!current.exercises.length && !rows.get(day)?.drawing, "Remove the planned work before choosing rest.");
    return [{ ...current, rest: action === "rest" }];
  }
  if (action === "remove") {
    check(existing && !existing.response, "Reported work cannot be removed.", 409);
    return [{ ...current, exercises: current.exercises.filter(x => x.id !== exerciseId) }];
  }
  check(action === "add" || (action === "edit" && existing));
  const demo = action === "edit" && media === undefined ? existing.media : media;
  const item = { ...prescription(body.exercise, library, demo), id: action === "edit" ? exerciseId : randomUUID() };
  const repeat = body.weekdays ?? [weekday(day)];
  check(Array.isArray(repeat) && repeat.length && repeat.every(n => Number.isInteger(n) && n >= 0 && n < 7));
  const changes = [];
  for (let d = day; d <= until; d = shift(d, 1)) {
    const next = read(d);
    const match = next.exercises.find(x => x.id === item.id);
    if (match?.response) continue;
    if (!repeat.includes(weekday(d))) {
      if (match) changes.push({ ...next, exercises: next.exercises.filter(x => x.id !== item.id) });
      continue;
    }
    checkExercise(next, item, match);
    next.exercises = match ? next.exercises.map(x => x === match ? item : x) : [...next.exercises, item];
    changes.push(next);
  }
  check(changes.some(x => x.exercises.includes(item)), "Choose an available day. Reported work cannot be edited.");
  return changes;
}

function respond(body, snapshot, review = false, now = new Date().toISOString()) {
  const row = snapshot.days.find(x => x.day === body.day && x.planId === body.planId);
  check(row && (review || row.day === snapshot.today), "This exercise is not available.", 409);
  version(row, body.revision);
  const exercise = row.exercises.find(x => x.id === body.exerciseId);
  check(exercise, "Exercise not found.", 404);
  let response;
  if (review) {
    check(body.action === "review" && exercise.response?.state === "issue" && !exercise.response.reviewedAt);
    response = { ...exercise.response, reviewedAt: now };
  } else {
    check(exercise.response?.state !== "issue", "Problem already sent to Medical.", 409);
    if (body.action === "undo") check(exercise.response?.state === "done");
    else if (body.action === "complete") response = { state: "done", at: now };
    else {
      check(body.action === "issue" && problems.has(body.reason) && !exercise.response);
      response = { state: "issue", reason: body.reason, note: line(body.note ?? "", 500), at: now };
    }
  }
  return [{ day: row.day, revision: row.revision, rest: false,
    exercises: row.exercises.map(x => x === exercise ? { ...x, response } : x) }];
}

function playerView(snapshot, library) {
  return { ok: true, today: snapshot.today, days: snapshot.days.filter(r => r.rest || r.exercises.length)
    .map(({ day, planId, revision, rest, exercises }) => ({ day, planId, revision, rest,
      exercises: exercises.map(({ id, name, dose, area, note, response, catalog, media }) => ({
        id, name, dose, area, note, state: response?.state || "planned",
        video: media ? media.video || null : library.get(catalog)?.name === name ? library.get(catalog).video : null,
        ...(media?.image ? { image: true } : {}),
      })) })) };
}
module.exports = { check, shift, weekday, id, changeSchedule, planWindow, respond, playerView };
