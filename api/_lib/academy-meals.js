const { DateTime, IANAZone } = require("luxon");
const { isUuid } = require("./leaderboard-contract.js");
const { readAppStateRecord, writeAppStateRecord } = require("./app-state-records-database.js");
const { currentStaffTeam } = require("./schedule-agenda-staff.js");
const { agendaConfig } = require("./schedule-agenda.js");
const { readApprovedWindow, snapshotRequest, validSnapshot } = require("./schedule-agenda-snapshot.js");

const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const isDay = date => typeof date === "string" && /^20\d\d-\d\d-\d\d$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
// The old archive holds breakfast times with no event identifiers to recalculate them.
const keyFor = source => "fs-academy-meals-v2:" + source.teamId;
const validSource = s => s?.type === "approved" && [s.organizationId, s.teamId, s.publisherId].every(isUuid)
  && /^[a-f0-9]{64}$/.test(s.calendarHash) && IANAZone.isValidZone(s.timeZone);

// Automatic sharing labels every approved activity STAFF. Identify the
// specific start meeting before applying the exclusions for player lunch.
function pbrBoundary(title) {
  if (/\b(cancelled|canceled|optional|idp|unit)\b/i.test(title) ||
      /\b(before|after|pre|post|no)[\s-]+(technical|lunch)\b/i.test(title)) return "";
  if (/\btechnical[\s-]+staff[\s-]+meeting\b/i.test(title) && !/\blunch\b/i.test(title)) return "meeting";
  if (!/\blunch\b/i.test(title) || /\b(meetings?|briefing|review|möte)\b/i.test(title)) return "";
  if (/\b(staff|coach(?:es)?|coaching|ledare)\b/i.test(title) && !/\b(players?|spelare)\b/i.test(title)) return "";
  return "lunch";
}

function mealWindows(entries, zone, first, last, elapsedBy = Infinity) {
  const days = new Map();
  for (const row of entries) {
    const kind = pbrBoundary(row.title);
    if (!kind || row.start.length === 10) continue;
    const start = DateTime.fromISO(row.start, { zone });
    const end = DateTime.fromISO(row.end, { zone });
    const date = start.toISODate();
    if (!date || date < first || date > last || date !== end.toISODate()) continue;
    if (!days.has(date)) days.set(date, {});
    const day = days.get(date);
    const previous = day[kind];
    // Identical copies are harmless. Two distinct slots need a staff decision.
    if (previous && (+previous.start !== +start || +previous.end !== +end)) day.ambiguous = true;
    day[kind] = { start, end };
  }
  const windows = {};
  for (const [date, { meeting, lunch, ambiguous }] of days) {
    if (!meeting || !lunch || ambiguous || meeting.end > lunch.start || lunch.end > elapsedBy) continue;
    const { start } = meeting, { end } = lunch;
    // An offset transition cannot be represented by a single pair of wall times.
    if (start.offset !== end.offset || +start % 60000 || +end % 60000) continue;
    windows[date] = { start: start.toFormat("HH:mm"), end: end.toFormat("HH:mm") };
  }
  return windows;
}

async function history(source, read) {
  const key = keyFor(source);
  const result = await read(key, source.organizationId);
  if (!result?.ok) throw Error("Academy hours unavailable.");
  const row = result.entry;
  if (!row) return { revision: 0, capturedMs: 0, windows: {} };
  if (row.removed || row.key !== key || row.organizationId !== source.organizationId ||
      !Number.isSafeInteger(row.revision) || row.revision < 1) throw Error("Invalid Academy record.");
  const { capturedMs, windows } = JSON.parse(row.value);
  if (!Number.isSafeInteger(capturedMs) || !windows || typeof windows !== "object" || Array.isArray(windows) ||
      !Object.entries(windows).every(([day, pair]) => isDay(day) && pair && Object.keys(pair).length === 2 &&
        typeof pair.start === "string" && typeof pair.end === "string" &&
        clock.test(pair.start) && clock.test(pair.end) && pair.start < pair.end)) throw Error("Invalid Academy hours.");
  return { revision: row.revision, capturedMs, windows };
}

// Invoked only after an approved publication has won the publisher's guarded
// update. Withdrawal can change yesterday and today. Once a date leaves the
// publication window, its absence says nothing about the hours on that day.
async function recordAcademyMeals(source, body, {
  readRecord = readAppStateRecord, writeRecord = writeAppStateRecord, loadSnapshot = snapshotRequest, now = Date.now,
} = {}) {
  if (!validSource(source) || !validSnapshot(body, source, now())) return;
  const { capturedMs } = body;
  const today = DateTime.fromMillis(capturedMs, { zone: source.timeZone });
  const days = [today.minus({ days: 1 }).toISODate(), today.toISODate()];
  const meals = mealWindows(body.entries, source.timeZone, ...days, capturedMs);
  for (let attempt = 0; attempt < 3; attempt++) {
    const previous = await history(source, readRecord);
    if (previous.capturedMs >= capturedMs) return;
    const windows = { ...previous.windows };
    for (const date of days) {
      if (meals[date]) windows[date] = meals[date];
      else delete windows[date];
    }
    if (JSON.stringify(windows) === JSON.stringify(previous.windows)) return;
    // An unchanged refresh skips writing history, so the history revision
    // alone cannot detect a delayed callback from an earlier publication.
    if ((await loadSnapshot(source))?.captured_ms !== capturedMs) return;
    const result = await writeRecord({
      key: keyFor(source), organizationId: source.organizationId, updatedBy: source.publisherId,
      moduleId: "player-profiles", mergePolicy: "academy-meals-v2", revision: previous.revision + 1,
      value: JSON.stringify({ capturedMs, windows }),
    }, previous.revision);
    if (result.ok || result.status !== 409) return;
  }
}

// The caller already verified Academy access. Recheck the Schedule pairing
// independently before reading either its current day ranges or the archive.
async function readAcademyMeals(ctx, dates, {
  config = agendaConfig, loadAgenda = readApprovedWindow, readRecord = ctx?.deps?.readRecord || readAppStateRecord,
  now = Date.now,
} = {}) {
  const { actor, platform, team } = ctx || {};
  if (actor?.status !== "active" || team?.status !== "active" || !platform?.ok || !ctx.canView?.("schedule")) return null;
  const sources = config();
  const source = sources.find(s => validSource(s) && s.organizationId === team.organizationId && s.teamId === team.id);
  if (!source || currentStaffTeam(actor, platform, sources)?.team.id !== team.id) return null;
  const { timeZone } = source;
  const stamp = now();
  const today = DateTime.fromMillis(stamp, { zone: timeZone });
  const fromDate = today.minus({ days: 1 }).toISODate();
  const scheduled = [...new Set(dates)].filter(date => date < fromDate && isDay(date)).sort();
  const result = { rule: "technical-staff-meeting", timeZone, fromDate, validUntil: 0, windows: {} };
  // Independent reads keep a feed outage from wiping a previous month's report.
  const [live, archive] = await Promise.allSettled([
    loadAgenda(source, { now: () => stamp }),
    scheduled.length ? history(source, readRecord) : null,
  ]);
  if (archive.status === "rejected" || archive.value?.capturedMs > stamp + 10000) result.unavailable = true;
  else for (const date of scheduled) {
    const pair = archive.value.windows[date];
    if (pair) result.windows[date] = pair;
  }
  const agenda = live.value;
  if (agenda?.timeZone === timeZone && Number.isSafeInteger(agenda.remainingMs) &&
      stamp + agenda.remainingMs > now() && Array.isArray(agenda.entries)) {
    result.validUntil = stamp + agenda.remainingMs;
    const end = today.plus({ days: 34 }).toISODate();
    Object.assign(result.windows, mealWindows(agenda.entries, timeZone, fromDate, end));
  } else result.unavailable = true;
  return result;
}

module.exports = { readAcademyMeals, recordAcademyMeals };
