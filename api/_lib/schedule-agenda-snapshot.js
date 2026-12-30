const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");
const { dayBounds, projectTime } = require("./schedule-agenda.js");

const maxAgeMs = 15 * 60_000;
const displayAgeMs = 24 * 60 * 60_000;
const maxAgendaEntries = 2500;
const exact = (obj, keys) => !!obj && Object.keys(obj).sort().join(",") === keys;

function validTime(value) {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d(?:T\d\d:\d\d:\d\d\.\d{3}Z)?$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value);
}

// Keep the publisher's optional venue field as narrow as calendarLocation_ in Code.gs.
function validEntryShape(row) {
  if (exact(row, "audience,end,start,title")) return true;
  if (!exact(row, "audience,end,location,start,title") || row.audience !== "STAFF") return false;
  const { location } = row;
  return typeof location === "string" && location.trim() === location && location.length <= 120
    && /^[\p{L}\p{M}\p{N}\p{Zs}\p{Pd}.,'’()#&]+$/u.test(location)
    && !/\.[\p{L}\p{N}]{2,}|(?:\p{N}[\p{Zs}\p{Pd}().]*){7}/u.test(location);
}

function validEntries(entries) {
  return Array.isArray(entries) && entries.length <= maxAgendaEntries && entries.every(row =>
    validEntryShape(row) && ["TEAM", "STAFF", "ORG"].includes(row.audience)
    && typeof row.title === "string" && row.title.trim() === row.title && row.title.length > 0
    && row.title.length <= 180 && !/[\p{Cc}\p{Cf}<>@]|:\/\/|www\./iu.test(row.title)
    && validTime(row.start) && validTime(row.end) && row.start.length === row.end.length && row.start < row.end);
}

function validSnapshot(body, source, now) {
  return (exact(body, "calendarHash,capturedMs,entries,timeZone")
      || (exact(body, "allowDelayedDisplay,calendarHash,capturedMs,entries,timeZone")
        && typeof body.allowDelayedDisplay === "boolean"))
    && source.calendarHash === body.calendarHash && source.timeZone === body.timeZone
    && Number.isSafeInteger(body.capturedMs) && now - body.capturedMs <= 120_000
    && body.capturedMs <= now + 10_000 && validEntries(body.entries)
    && (!body.allowDelayedDisplay || body.entries.every(row => row.audience === "STAFF"));
}

async function snapshotRequest(source, body, { request = fetch, credentials = readConfig() } = {}) {
  const { url, serviceRoleKey } = credentials;
  if (!url || !serviceRoleKey) throw new Error("Snapshot unavailable.");
  const query = new URLSearchParams({
    organization_id: "eq." + source.organizationId, team_id: "eq." + source.teamId,
    publisher_id: "eq." + source.publisherId, calendar_hash: "eq." + source.calendarHash,
    select: body ? "captured_ms" : "captured_ms,entries,allow_delayed_display",
  });
  // This conditional UPDATE is atomic even if two Google executions arrive out of order.
  if (body) query.set("captured_ms", "lt." + body.capturedMs);
  const response = await request(url + "/rest/v1/schedule_approved_agendas?" + query, {
    method: body ? "PATCH" : "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { ...buildSupabaseKeyHeaders(serviceRoleKey, { contentType: "application/json" }), Prefer: "return=representation" },
    body: body ? JSON.stringify({
      captured_ms: body.capturedMs, entries: body.entries, allow_delayed_display: body.allowDelayedDisplay === true,
    }) : undefined,
  });
  if (!response.ok) throw new Error("Snapshot unavailable.");
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length > 1) throw new Error("Invalid snapshot response.");
  return rows[0];
}

async function readWindow(source, { load = snapshotRequest, now = Date.now } = {}, display = false) {
  const snapshot = await load(source);
  const age = now() - snapshot?.captured_ms;
  const allowDelay = display && snapshot?.allow_delayed_display === true;
  const remainingMs = (allowDelay ? displayAgeMs : maxAgeMs) - age;
  if (!Number.isSafeInteger(snapshot?.captured_ms) || !(remainingMs > 0 && age >= -10_000)
    || !validEntries(snapshot.entries)) throw new Error("No recent agenda.");
  return { entries: snapshot.entries, timeZone: source.timeZone, remainingMs,
    ...(allowDelay && { capturedMs: snapshot.captured_ms, freshForMs: Math.max(0, maxAgeMs - age) }) };
}

// Operational consumers (Academy, notices) must never act on delayed data.
function readApprovedWindow(source, deps) {
  return readWindow(source, deps);
}

async function readApprovedAgenda(source, date, deps) {
  const { entries: all, timeZone, ...freshness } = await readWindow(source, deps, deps?.delayedDisplay === true);
  const day = dayBounds(date, timeZone);
  const stamp = value => value.length === 10 ? { date: value } : { dateTime: value };
  const entries = all
    .map(({ title, audience, start, end, location }) => projectTime(
      { title, audience, ...(location ? { location } : {}) }, stamp(start), stamp(end), day))
    .filter(Boolean).sort((a, b) => a.sort - b.sort).map(({ sort, ...row }) => row);
  return { entries, ...freshness };
}

module.exports = { maxAgendaEntries, validSnapshot, snapshotRequest, readApprovedAgenda, readApprovedWindow };
