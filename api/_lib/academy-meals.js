const { DateTime, IANAZone } = require("luxon");
const { isUuid } = require("./leaderboard-contract.js");
const { readAppStateRecord, writeAppStateRecord } = require("./app-state-records-database.js");
const { currentStaffTeam } = require("./schedule-agenda-staff.js");
const { agendaConfig } = require("./schedule-agenda.js");
const { readApprovedWindow, snapshotRequest, validSnapshot } = require("./schedule-agenda-snapshot.js");

const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const isDay = date => typeof date === "string" && /^20\d\d-\d\d-\d\d$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
// Older archives contain meal/meeting times without the original training slots.
// Keep them separate and preserve the existing Squad projection field on the wire.
const hoursPolicy = () => import("../../src/modules/academy/academy-training-hours.mjs");
const keyFor = source => "fs-academy-meals-v3:" + source.teamId;
const validSource = s => s?.type === "approved" && [s.organizationId, s.teamId, s.publisherId].every(isUuid)
  && /^[a-f0-9]{64}$/.test(s.calendarHash) && IANAZone.isValidZone(s.timeZone);

function agendaWindows(policy, entries, zone, first, last, elapsedBy = Infinity) {
  const slots = [];
  for (const row of entries) {
    if (row.start.length === 10 || !policy.isTrainingTitle(row.title)) continue;
    const start = DateTime.fromISO(row.start, { zone });
    const end = DateTime.fromISO(row.end, { zone });
    const date = start.toISODate();
    if (!date || date < first || date > last) continue;
    const arrival = start.minus({ minutes: policy.beforeTraining });
    const departure = end.plus({ minutes: policy.afterTraining });
    // The report represents one local day with minute precision. Suppress
    // incomplete or ambiguous days, including a second slot still in progress.
    if (date !== end.toISODate() || departure > elapsedBy || arrival.offset !== departure.offset ||
        +start % 60000 || +end % 60000) {
      slots.push({ date });
      continue;
    }
    slots.push({ date, start: start.hour * 60 + start.minute, end: end.hour * 60 + end.minute });
  }
  return policy.trainingWindows(slots);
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
  const elapsed = agendaWindows(await hoursPolicy(), body.entries, source.timeZone, ...days, capturedMs);
  for (let attempt = 0; attempt < 3; attempt++) {
    const previous = await history(source, readRecord);
    if (previous.capturedMs >= capturedMs) return;
    const windows = { ...previous.windows };
    for (const date of days) {
      if (elapsed[date]) windows[date] = elapsed[date];
      else delete windows[date];
    }
    if (JSON.stringify(windows) === JSON.stringify(previous.windows)) return;
    // An unchanged refresh skips writing history, so the history revision
    // alone cannot detect a delayed callback from an earlier publication.
    if ((await loadSnapshot(source))?.captured_ms !== capturedMs) return;
    const result = await writeRecord({
      key: keyFor(source), organizationId: source.organizationId, updatedBy: source.publisherId,
      moduleId: "player-profiles", mergePolicy: "academy-meals-v3", revision: previous.revision + 1,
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
  const policy = await hoursPolicy();
  const result = { rule: policy.hoursRule, timeZone, fromDate, validUntil: 0, windows: {} };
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
    Object.assign(result.windows, agendaWindows(policy, agenda.entries, timeZone, fromDate, end));
  } else result.unavailable = true;
  return result;
}

module.exports = { readAcademyMeals, recordAcademyMeals };
