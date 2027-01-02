const { createHash } = require("node:crypto");
const {
  getCurrentActor, getRawAuthUserById, normalizeRole, parseJsonBody, sendCorsHeaders, sendJson,
} = require("./_lib/supabase-admin.js");
const { guardApiRequest, readStaffAuth } = require("./_lib/platform-security.js");
const { isOwner } = require("./_lib/reflection-readers.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { readAppStateRecord, writeAppStateRecord } = require("./_lib/app-state-records-database.js");
const { createSupportPush } = require("./_lib/support-mac-push.js");
const { handleIncidentRequest } = require("./_lib/staff-incidents.js");
const push = createSupportPush();

const route = "/api/support-reports";
const moduleId = "home";
const key = "fs-support-reports-v1";
const categories = ["save", "sync", "periodReview", "libraryReview", "offline"];
const diagnoses = new Set(["offline", "network", "busy", "session", "denied", "conflict", "quota", "storage", "unverified", "unknown"]);
const inboxLimit = 2000;
const uuid = value => typeof value === "string" && value.trim() === value && isUuid(value);
const validId = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const isTest = list => Array.isArray(list) && list.length === 1 && list[0] === "test";
const validIssues = list => isTest(list) || (Array.isArray(list) && list.length > 0 && list.length <= categories.length
  && new Set(list).size === list.length && list.every(issue => categories.includes(issue)));
const validReport = row => row && Object.keys(row).length === 4 && validId(row.id) && validIssues(row.issues)
  && typeof row.read === "boolean" && typeof row.createdAt === "string"
  && new Date(row.createdAt).toISOString() === row.createdAt;

// Keep v1's four-field records readable by previous deployments. Diagnostic hints
// share the same atomic write, are optional, and never outlive their report.
function reportDiagnoses(entry, rows) {
  const prior = entry?.metadata?.diagnoses;
  const result = {};
  if (!prior || typeof prior !== "object" || Array.isArray(prior)) return result;
  for (const row of rows.slice(0, inboxLimit)) {
    if (!isTest(row.issues) && Object.hasOwn(prior, row.id) && diagnoses.has(prior[row.id]))
      result[row.id] = prior[row.id];
  }
  return result;
}

function activeOwner(raw, id) {
  const role = raw?.app_metadata?.role;
  return raw?.id === id && typeof role === "string" && normalizeRole(role) === "admin" && !raw.deleted_at
    && (!raw.app_metadata.status || raw.app_metadata.status === "active")
    && (!raw.banned_until || Date.parse(raw.banned_until) <= Date.now());
}

// Server-only destination. Neither a team nor the shared global feed can address this inbox.
async function inbox({ ownerId, actor, method, body, readRecord, writeRecord }) {
  const organizationId = "staff-support:" + ownerId;
  const id = method === "POST" ? createHash("sha256")
    .update(JSON.stringify([actor.id, body.requestId.toLowerCase()])).digest("hex") : body?.id;
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await readRecord(key, organizationId);
    if (!result.ok) return null;
    const current = result.entry;
    if (current && (current.removed || current.key !== key || current.organizationId !== organizationId
      || !Number.isSafeInteger(current.revision) || current.revision < 1)) return null;
    const rows = current ? JSON.parse(current.value) : [];
    if (!Array.isArray(rows) || !rows.every(validReport)) return null;
    const codes = reportDiagnoses(current, rows);
    if (method === "GET") {
      return { reports: rows.map(row => codes[row.id] ? { ...row, diagnosis: codes[row.id] } : row) };
    }
    let report = rows.find(row => row.id === id);
    if (method === "PATCH") {
      if (!report) return { error: 404 };
      if (report.read) return { report };
      report.read = true;
    } else {
      // A retry after a lost response must not create a duplicate or reset the owner's read state.
      if (report) return JSON.stringify(report.issues) === JSON.stringify(body.issues) ? { report } : { error: 409 };
      if (rows.length >= inboxLimit) {
        if (isTest(body.issues)) return null;
        const oldestRead = rows.findLastIndex(row => row.read);
        if (oldestRead < 0) return null;
        delete codes[rows[oldestRead].id];
        rows.splice(oldestRead, 1);
      }
      report = { id, issues: body.issues, createdAt: new Date().toISOString(), read: false };
      rows.unshift(report);
      if (Object.hasOwn(body, "diagnosis")) codes[id] = body.diagnosis;
    }
    const revision = current?.revision || 0;
    const value = JSON.stringify(rows);
    const saved = await writeRecord({
      key, organizationId, moduleId, mergePolicy: "staff-support-v1",
      metadata: { diagnoses: codes },
      value, updatedBy: actor.id, revision: revision + 1,
    }, revision);
    if (saved.ok && saved.entry?.key === key && !saved.entry.removed && saved.entry.organizationId === organizationId
      && saved.entry.revision === revision + 1 && saved.entry.value === value) return { report, created: method === "POST" };
    if (!saved.conflict && saved.status !== 409) return null;
  }
  return null;
}

function createSupportReportsHandler({
  readActor = getCurrentActor, readOwner = getRawAuthUserById,
  getOwnerId = () => process.env.PLATFORM_PREVIEW_OWNER_USER_ID?.trim().toLowerCase(),
  readRecord = readAppStateRecord, writeRecord = writeAppStateRecord,
  preference = push.preference, notify = push.notify, notifyIncident = push.notifyIncident,
} = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    const method = req.method;
    if (method === "OPTIONS") { res.statusCode = 200; return res.end(); }
    const fail = (status, reason = "Support unavailable.") => sendJson(res, status, { ok: false, reason });
    if (!["GET", "POST", "PATCH"].includes(method)) return fail(405, "Method not allowed.");
    try {
      const { actor, authFailureStatus } = await readStaffAuth(req, readActor, { fresh: true });
      const action = method === "POST" ? "write" : "admin";
      const params = new URL(req.url, "https://footballscience.xyz").searchParams;
      const incidents = params.has("incidents");
      if (!guardApiRequest(req, res, { route, moduleId, action, actor, authFailureStatus, requireAuth: true,
        ...(incidents && { rateLimitBucket: "staff-incidents" }),
      }).ok) return;
      if (!uuid(actor.id) || actor.status !== "active" || actor.role !== actor.appMetadataRole
        || actor.playerOnly || actor.role === "guest") return fail(403, "Active staff required.");
      const ownerId = getOwnerId();
      if (method !== "POST" && (!isOwner(actor) || actor.id !== ownerId)) return fail(403, "Owner required.");
      if (!uuid(ownerId)) return fail(503);
      const body = method === "GET" ? null : await parseJsonBody(req, { maxBytes: 1024 });
      if (incidents) {
        const summary = method === "GET" && params.get("incidents") === "summary";
        if ((!summary && params.get("incidents") !== "1") || params.size !== 1) return fail(400);
        const ownerActive = async () => activeOwner(await readOwner(ownerId), ownerId);
        if (method === "POST" && body && Object.hasOwn(body, "testAlert")) {
          if (!isOwner(actor) || actor.id !== ownerId) return fail(403, "Owner required.");
          if (Object.keys(body).length !== 1 || !uuid(body.testAlert)) return fail(400);
          if (!await ownerActive()) return fail(503);
          // An explicit test never creates a fake incident or consumes the real alert budget.
          const id = createHash("sha256").update("test:" + ownerId + ":" + body.testAlert).digest("hex");
          const sent = await notifyIncident({ ownerId, alert: { id, priority: "high", test: true }, stillCurrent: ownerActive });
          return sendJson(res, 200, { ok: true, macPush: ["accepted", "disabled"].includes(sent) ? sent : "unavailable" });
        }
        const result = await handleIncidentRequest({
          ownerId, actor, method, body, readRecord, writeRecord, summary, notifyIncident, ownerActive,
        });
        return result.ok ? sendJson(res, 200, result) : fail(result.status);
      }
      if (method === "POST" && body && Object.hasOwn(body, "macAlerts")) {
        if (!isOwner(actor) || actor.id !== ownerId) return fail(403, "Owner required.");
        if (Object.keys(body).length !== 2 || !validId(body.device) || !["enable", "disable", "status"].includes(body.macAlerts))
          return fail(400, "Invalid preference.");
        const enabled = await preference({ ownerId, device: body.device, action: body.macAlerts });
        return sendJson(res, 200, { ok: true, enabled });
      }
      if (method === "POST") {
        if (!body || !uuid(body.requestId) || !validIssues(body.issues))
          return fail(400, "Invalid report.");
        const hasDiagnosis = Object.hasOwn(body, "diagnosis");
        if (Object.keys(body).length !== (hasDiagnosis ? 3 : 2) ||
            (hasDiagnosis && (isTest(body.issues) || !diagnoses.has(body.diagnosis))))
          return fail(400, "Invalid report.");
        if (isTest(body.issues) && (!isOwner(actor) || actor.id !== ownerId)) return fail(403, "Owner required.");
        if (!activeOwner(await readOwner(ownerId), ownerId)) return fail(503);
      }
      if (method === "PATCH" && (!body || Object.keys(body).length !== 1 || !validId(body.id)))
        return fail(400, "Invalid report.");
      const result = await inbox({ ownerId, actor, method, body, readRecord, writeRecord });
      if (!result || result.error) return fail(result?.error || 503);
      // Older open tabs reject an entire inbox if one report category is unfamiliar.
      if (method === "GET" && new URL(req.url, "https://footballscience.xyz").searchParams.get("includeTests") !== "1")
        result.reports = result.reports.filter(row => !isTest(row.issues));
      if (method === "POST") {
        // Retrying a delivery must not reveal when the owner read it.
        const { id, issues, createdAt } = result.report;
        const receipt = { ok: true, report: { id, issues, createdAt } };
        const test = isTest(issues);
        if (result.created) {
          // Only the winner of the inbox revision can notify. Delivery failure must
          // never undo a saved report or expose the owner's device to a sender.
          const delivery = Promise.resolve().then(() => notify({ ownerId, report: receipt.report }))
            .then(status => ["accepted", "disabled"].includes(status) ? status : "unavailable")
            .catch(() => "unavailable");
          if (test) receipt.macPush = await delivery;
          else {
            const pending = delivery.then(status => {
              if (status === "unavailable") console.warn("Staff support notification unavailable.");
            });
            try { require("@vercel/functions").waitUntil(pending); } catch { await pending; }
          }
        } else if (test) receipt.macPush = "already-received";
        return sendJson(res, 200, receipt);
      }
      return sendJson(res, 200, { ok: true, ...(method === "GET" ? result : { report: result.report }) });
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") return fail(413, "Request too large.");
      return fail(503);
    }
  };
}

module.exports = createSupportReportsHandler();
module.exports.createSupportReportsHandler = createSupportReportsHandler;
