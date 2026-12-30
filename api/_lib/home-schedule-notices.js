const { createHmac } = require("node:crypto");
const { DateTime } = require("luxon");
const { isUuid } = require("./leaderboard-contract.js");
const { maxAgendaEntries } = require("./schedule-agenda-snapshot.js");
const { readAppStateRecord, writeAppStateRecord } = require("./app-state-records-database.js");

const digest = /^[a-f0-9]{64}$/;
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const keyFor = source => "fs-home-agenda-v1:" + source.teamId;
const validSource = source => source?.type === "approved" && isUuid(source.organizationId)
  && isUuid(source.teamId) && isUuid(source.publisherId) && digest.test(source.calendarHash);
const sign = (source, ...parts) => createHmac("sha256", source.calendarHash)
  .update(JSON.stringify([source.organizationId, source.teamId, source.publisherId, source.timeZone, ...parts]))
  .digest("hex");

// The approved feed deliberately has no event IDs. Never guess between two
// sessions with the same title, audience and local date, or infer cancellations.
function uniqueEvents(source, entries) {
  const events = new Map();
  for (const row of entries) {
    const start = DateTime.fromISO(row.start, { zone: source.timeZone });
    if (!start.isValid) continue;
    const date = start.toISODate();
    const id = sign(source, date, row.audience, row.title);
    if (events.has(id) || row.start.length === 10) {
      events.set(id, null);
      continue;
    }
    const venue = row.location ? sign(source, id, row.location) : "";
    events.set(id, { id, date, start: start.toFormat("HH:mm"), venue, row });
  }
  return [...events.values()].filter(Boolean).sort((a, b) => a.id.localeCompare(b.id));
}

async function readState(source, read) {
  const key = keyFor(source);
  const result = await read(key, source.organizationId);
  if (!result?.ok) throw new Error("Schedule notices unavailable.");
  const entry = result.entry;
  if (!entry) return { revision: 0, capturedMs: 0, rows: [] };
  if (entry.removed || entry.key !== key || entry.organizationId !== source.organizationId
    || !Number.isSafeInteger(entry.revision) || entry.revision < 1) return null;
  const { capturedMs, rows } = JSON.parse(entry.value);
  if (!Number.isSafeInteger(capturedMs) || !Array.isArray(rows) || rows.length > maxAgendaEntries
    || !rows.every(r => digest.test(r.id) && clock.test(r.start) && (!r.venue || digest.test(r.venue))
      && (!r.previous || clock.test(r.previous)) && (!r.changedMs ||
        (Number.isSafeInteger(r.changedMs) && r.changedMs > 0 && r.changedMs <= capturedMs)))) return null;
  return { revision: entry.revision, capturedMs, rows };
}

function updateRow({ id, start, venue }, last, capturedMs) {
  const row = { id, start, venue };
  if (!last) return row;
  const moved = start !== last.start;
  // The calendar owner can turn venue sharing on or off for the entire feed.
  const venueChanged = venue && last.venue && venue !== last.venue;
  if (moved || venueChanged) return {
    ...row, changedMs: capturedMs, ...(moved && { previous: last.start }), ...(venueChanged && { venueChanged: true }),
  };
  if (!last.changedMs || (!last.previous && venue !== last.venue)) return row;
  return { ...row, changedMs: last.changedMs, ...(last.previous && { previous: last.previous }),
    ...(last.venueChanged && venue === last.venue && { venueChanged: true }) };
}

// Called only after the paired publisher won the approved snapshot's atomic
// update. The private record holds keyed signatures and times, never event text.
async function recordScheduleChanges(source, body, {
  readRecord = readAppStateRecord, writeRecord = writeAppStateRecord,
} = {}) {
  if (!validSource(source) || body.calendarHash !== source.calendarHash || body.timeZone !== source.timeZone) return;
  const events = uniqueEvents(source, body.entries);
  const { organizationId } = source;
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await readState(source, readRecord);
    if (!current || current.capturedMs >= body.capturedMs) return;
    const old = new Map(current.rows.map(row => [row.id, row]));
    const rows = events.map(event => updateRow(event, old.get(event.id), body.capturedMs));
    if (JSON.stringify(current.rows) === JSON.stringify(rows)) return;
    const result = await writeRecord({
      key: keyFor(source), organizationId, moduleId: "home", mergePolicy: "home-agenda-v1",
      updatedBy: source.publisherId, revision: current.revision + 1,
      value: JSON.stringify({ capturedMs: body.capturedMs, rows }),
    }, current.revision);
    if (result.ok || result.status !== 409) return;
  }
}

// staffContext grants access to fresh approved events. Read the actual title
// and venue only from those events and only when the current signature matches.
async function scheduleNotices({ actor, source, team, agenda, zone, now, date, deps = {} }) {
  if (!validSource(source) || !actor || actor.playerOnly || actor.status !== "active"
    || team?.status !== "active" || team.id !== source.teamId || team.organizationId !== source.organizationId
    || zone !== source.timeZone || agenda?.timeZone !== zone || !(agenda.remainingMs > 0)
    || !Array.isArray(agenda.entries) || !agenda.entries.length) return [];
  const state = await readState(source, deps.readRecord || readAppStateRecord);
  if (!state?.rows.length || state.capturedMs > now + 10000) return [];
  const stored = new Map(state.rows.filter(row => row.changedMs).map(row => [row.id, row]));
  const notices = [];
  for (const event of uniqueEvents(source, agenda.entries)) {
    const { id, row, start, venue } = event;
    const saved = stored.get(id);
    if (!saved || saved.start !== start || saved.venue !== venue || event.date < date || Date.parse(row.end) <= now) continue;
    const time = DateTime.fromMillis(saved.changedMs, { zone }).toFormat("HH:mm");
    notices.push({
      kind: "schedule-change", date: event.date, start, time, title: row.title,
      revision: sign(source, id, start, venue, saved.changedMs),
      ...(saved.previous && { previous: saved.previous }), ...(row.location && { location: row.location }),
      ...(saved.venueChanged && { venueChanged: true }),
    });
  }
  return notices.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

module.exports = { scheduleNotices, recordScheduleChanges };
