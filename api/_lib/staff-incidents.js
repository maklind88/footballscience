const { createHash } = require("node:crypto");
const { isUuid } = require("./leaderboard-contract.js");
const { reserveAlert, reserved, dispatchAlert } = require("./staff-incident-alerts.js");

const key = "fs-staff-incidents-v1";
const mergePolicy = "staff-incidents-v1";
const moduleId = "home";
const capacity = 2000;
const error = (status = 503) => ({ ok: false, status });
const uuid = value => typeof value === "string" && value.trim() === value && isUuid(value);

// The authenticated caller and server-selected origin bind each incident.
// Clients cannot pick an owner's row, a peer's event or a server signal to resolve.
function eventFingerprint(origin, actor, body) {
  return createHash("sha256").update(JSON.stringify([
    origin, actor.id.toLowerCase(), actor.organizationId || "", actor.clubId || "", actor.teamId || "",
    body.eventId.toLowerCase(),
  ])).digest("hex");
}

function validRecord(entry, organizationId) {
  return entry?.key === key && entry.organizationId === organizationId && entry.moduleId === moduleId &&
    entry.mergePolicy === mergePolicy && !entry.removed && typeof entry.value === "string" &&
    Number.isSafeInteger(entry.revision) && entry.revision > 0;
}

// Keep evidence alongside the ledger in the same compare-and-swap. Older
// readers validate the exact shape of every row, including closed history.
function openRejections(rows, metadata) {
  const ids = new Set(Array.isArray(metadata?.libraryRejections) ? metadata.libraryRejections : []);
  return rows.filter(row => row.status === "attention" && row.source === "exercise-library" &&
    row.diagnosis === "conflict" && ids.has(row.id)).map(row => row.id);
}

function change(rows, method, body, id, libraryRejections) {
  const index = rows.findIndex(row => row.id === id);
  const prior = rows[index];
  const now = new Date().toISOString();
  const updatedAt = prior && prior.updatedAt > now ? prior.updatedAt : now;
  if (method === "POST" && body.status === "resolved") {
    // A confirmed replay can have had no conflict. Only transition this
    // actor's own exact library signal, never synthesize a history entry.
    if (!prior) return { ok: true };
    if (prior.source !== body.source || prior.diagnosis !== body.diagnosis) return error(409);
  }
  if (method === "PATCH" || body.status === "resolved") {
    if (!prior) return error(404);
    if (prior.status !== "attention") return { ok: true };
    rows[index] = { ...prior, updatedAt, status: "closed" };
    return;
  }

  if (prior) {
    if (prior.source !== body.source || prior.diagnosis !== body.diagnosis) return error(409);
    // A previous client may have reported the same operation on read. Record
    // its first actual rejection once, without backdating it or reopening it.
    if (prior.status === "attention" && body.evidence === "record-409" && !libraryRejections.includes(id)) {
      rows[index] = { ...prior, updatedAt };
      return;
    }
    // Late attention never reopens an incident. A recovery can arrive before
    // attention, or after the owner closed the case while the client was offline.
    if (body.status === "attention") return { ok: true };
    if (prior.status === "recovered") return prior.recovery === body.recovery ? { ok: true } : error(409);
    rows[index] = { ...prior, updatedAt, status: "recovered", recovery: body.recovery };
    return;
  }

  // Bound diagnostic history alone. Never evict an unresolved row.
  if (rows.length >= capacity) {
    let oldest = -1;
    for (const [i, row] of rows.entries()) {
      if (row.status !== "attention" && (oldest < 0 || row.updatedAt < rows[oldest].updatedAt)) oldest = i;
    }
    if (oldest < 0) return error();
    rows.splice(oldest, 1);
  }
  rows.unshift({ id, source: body.source, diagnosis: body.diagnosis, status: body.status,
    createdAt: now, updatedAt: now, ...(body.status === "recovered" && { recovery: body.recovery }) });
}

async function ledger({ ownerId, actor, method, body, readRecord, writeRecord, ownerActive,
  notifyIncident, summary = false }, origin) {
  const { validIncidentEvent, validIncidentRow } = await import("../../src/core/staff-incident-contract.mjs");
  const { prioritizeIncidents, technicalSummary } = await import("../../src/core/staff-incident-priority.mjs");
  if (!uuid(ownerId) || !uuid(actor?.id)) return error();
  if (method === "POST") {
    if (!validIncidentEvent(body)) return error(400);
    if (origin === "client" && !await ownerActive()) return error();
  } else if (method === "PATCH") {
    if (!body || Object.keys(body).length !== 1 || typeof body.id !== "string" ||
        !/^[0-9a-f]{64}$/.test(body.id)) return error(400);
  } else if (method !== "GET") return error(405);

  const organizationId = "staff-incidents:" + ownerId;
  const id = method === "POST" ? eventFingerprint(origin, actor, body) : body?.id;
  async function readLatest() {
    const result = await readRecord(key, organizationId);
    if (!result.ok) return null;
    const current = result.entry;
    if (current !== null && !validRecord(current, organizationId)) return null;
    const rows = current ? JSON.parse(current.value) : [];
    if (!Array.isArray(rows) || rows.length > capacity || !rows.every(validIncidentRow) ||
        new Set(rows.map(row => row.id)).size !== rows.length) return null;
    return { entry: current, rows, libraryRejections: openRejections(rows, current?.metadata) };
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const latest = await readLatest();
    if (!latest) return error();
    const { entry: current, rows, libraryRejections } = latest;
    if (method === "GET") {
      if (summary) return { ok: true, ...technicalSummary(rows, libraryRejections) };
      rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return { ok: true, incidents: rows, ...(libraryRejections.length && { libraryRejections }) };
    }
    const outcome = change(rows, method, body, id, libraryRejections);
    if (outcome) return outcome;
    const revision = current?.revision || 0;
    if (!Number.isSafeInteger(revision + 1)) return error();
    const value = JSON.stringify(rows);
    const metadata = { ...current?.metadata };
    if (body.evidence === "record-409") libraryRejections.push(id);
    const evidence = openRejections(rows, { libraryRejections });
    if (evidence.length) metadata.libraryRejections = evidence;
    else delete metadata.libraryRejections;
    const reservation = method === "POST" && body.status === "attention" && notifyIncident &&
      reserveAlert(metadata, prioritizeIncidents(rows, evidence).find(row => row.id === id), Date.now());
    const saved = await writeRecord({ key, organizationId, moduleId, mergePolicy, value,
      metadata: reservation?.metadata || metadata, updatedBy: actor.id, revision: revision + 1 }, revision);
    if (saved.ok) {
      if (!validRecord(saved.entry, organizationId) || saved.entry.revision !== revision + 1 ||
          saved.entry.value !== value ||
          JSON.stringify(openRejections(rows, saved.entry.metadata)) !== JSON.stringify(evidence)) return error();
      if (reservation && reserved(saved.entry, reservation.stamp)) {
        const pending = dispatchAlert({ stamp: reservation.stamp, ownerId,
          notifyIncident, ownerActive, readLatest, prioritizeIncidents });
        const context = globalThis[Symbol.for("@vercel/request-context")]?.get?.();
        if (origin === "client" && typeof context?.waitUntil === "function") {
          try { context.waitUntil(pending); } catch { await pending; }
        } else await pending;
      }
      return { ok: true };
    }
    if (!saved.conflict && saved.status !== 409) return error();
  }
  return error();
}

// Called only by the existing authenticated, owner-checked support handler.
async function handleIncidentRequest(options) {
  try { return await ledger(options, "client"); } catch { return error(); }
}

// Server-only failure hook. Its caller checks actor and owner before scheduling
// this work. Database imports stay lazy to avoid a cycle with API security.
async function recordStaffIncident({ ownerId, actor, body, readRecord, writeRecord, ownerActive, notifyIncident }) {
  try {
    if (body?.status !== "attention") return error(400);
    const db = require("./app-state-records-database.js");
    return await ledger({ ownerId, actor, method: "POST", body, notifyIncident, ownerActive,
      readRecord: readRecord || db.readAppStateRecord, writeRecord: writeRecord || db.writeAppStateRecord,
    }, "server");
  } catch { return error(); }
}

module.exports = { handleIncidentRequest, recordStaffIncident };
