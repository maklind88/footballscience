const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const { delegatedScope } = require("./_lib/staff-department.js");
const {
  getCurrentActor, getRawAuthUserById, normalizePlatformUser, getStaffDirectoryRestriction, parseJsonBody,
} = require("./_lib/supabase-admin.js");
const { appendAuditLog } = require("./_lib/audit-log.js");
const { guardApiRequest, finishApiRequest } = require("./_lib/platform-security.js");
const { recover, unavailable } = require("./_lib/staff-password-recovery.js");

const fields = new Map([
  ["request", ["action", "email"]],
  ["verify", ["action", "email", "code"]],
  ["complete", ["action", "ticket", "password"]],
]);
const route = "/api/send-reset";
const denied = "This account is not available for a Staff reset.";

function reply(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  finishApiRequest(res, status, data);
  res.end(JSON.stringify(data));
}

function canSend(actor, target) {
  if (actor.role === "admin") return true;
  if (!delegatedScope(actor, target) || ["admin", "club-admin"].includes(target.role)) return false;
  return actor.role === "club-admin" || (actor.role === "team-admin" && target.role !== "team-admin");
}

async function adminRequest(req, res, body) {
  const actor = await getCurrentActor(req.headers?.authorization || req.headers?.Authorization, { fresh: true });
  if (!actor) return reply(res, 401, { ok: false, reason: "You must be signed in." });
  if (!guardApiRequest(req, res, { route, moduleId: "admin-users", actor, action: "admin" }).ok) return;
  const { userId } = body;
  if (typeof userId !== "string" || !userId || userId.length > 80) {
    return reply(res, 400, { ok: false, reason: "Choose an account." });
  }
  if (actor.status !== "active" || actor.role !== actor.appMetadataRole) {
    return reply(res, 403, { ok: false, reason: denied });
  }
  if (userId !== actor.id && !await guardStaffWorkspace(req, res, actor, "staff")) return;
  const raw = await getRawAuthUserById(userId);
  const target = raw && normalizePlatformUser(raw);
  if (!target || target.id !== userId || !canSend(actor, target) || target.status !== "active") {
    return reply(res, 403, { ok: false, reason: denied });
  }
  const restriction = await getStaffDirectoryRestriction(target);
  if (restriction) return reply(res, restriction.status, { ok: false, reason: restriction.reason });
  if (Object.keys(body).some(key => !["userId", "expectedEmail"].includes(key))) {
    return reply(res, 400, { ok: false, reason: "Refresh before sending a code." });
  }
  const result = await recover(req, body, target);
  if (result.data.ok) {
    await appendAuditLog(actor, {
      action: "user.reset_email_sent", target: { id: target.id },
      summary: "Sent a Staff password reset code", details: { targetUserId: target.id },
    });
  }
  return reply(res, result.status, result.data);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method !== "POST") return reply(res, 405, { ok: false, reason: "Method not allowed." });
  const headers = req.headers || {};
  const { origin, host } = headers;
  // Only the Staff origin can start or complete a production reset.
  if (origin !== "https://footballscience.xyz" || host !== "footballscience.xyz" ||
      (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")) {
    return reply(res, 403, { ok: false, reason: "Open Football Science to request a code." });
  }
  if (!/^application\/json(?:;|$)/i.test(headers["content-type"] || "")) {
    return reply(res, 415, { ok: false, reason: "Invalid request." });
  }
  try {
    const body = await parseJsonBody(req, { maxBytes: 4096 });
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply(res, 400, { ok: false });
    if (!Object.hasOwn(body, "action")) return await adminRequest(req, res, body);
    const allowed = fields.get(body.action);
    if (!allowed || Object.keys(body).some(key => !allowed.includes(key))) {
      return reply(res, 400, { ok: false, reason: "Invalid request." });
    }
    if (!guardApiRequest(req, res, { route, moduleId: "auth", action: "write", rateLimitBucket: body.action }).ok) return;
    const result = await recover(req, body);
    return reply(res, result.status, result.data);
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") return reply(res, 413, { ok: false, reason: "Request too large." });
    console.warn("staff.recovery.unavailable");
    return reply(res, unavailable.status, unavailable.data);
  }
};
