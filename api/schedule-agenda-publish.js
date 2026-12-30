const { createHash } = require("node:crypto");
const { OAuth2Client } = require("google-auth-library");
const { guardApiRequest, enforceApiPermission } = require("./_lib/platform-security.js");
const { resolvePlatformActorScope } = require("./_lib/platform-identity.js");
const { parseJsonBody, sendJson } = require("./_lib/supabase-admin.js");
const { agendaConfig } = require("./_lib/schedule-agenda.js");
const { currentStaffTeam } = require("./_lib/schedule-agenda-staff.js");
const { validSnapshot, snapshotRequest } = require("./_lib/schedule-agenda-snapshot.js");
const { recordScheduleChanges } = require("./_lib/home-schedule-notices.js");
const { recordAcademyMeals } = require("./_lib/academy-meals.js");

const notifyConsumers = (source, body) => Promise.allSettled([
  recordScheduleChanges(source, body), recordAcademyMeals(source, body),
]);

const google = new OAuth2Client();
const access = { route: "/api/schedule-agenda-publish", moduleId: "schedule", action: "write" };

async function identifyPublisher(header, sources, verifier = google) {
  const idToken = /^Bearer ([a-zA-Z0-9_.-]{1,8192})$/.exec(header)?.[1];
  const allowed = sources.filter(source => source.type === "approved");
  if (!idToken || !allowed.length) return null;
  try {
    const ticket = await verifier.verifyIdToken({ idToken, audience: allowed.map(s => s.clientId) });
    const { aud, sub, exp } = ticket.getPayload();
    if (!sub || typeof sub !== "string" || !Number.isInteger(exp) || exp * 1000 <= Date.now()) return null;
    const hash = createHash("sha256").update(sub).digest("hex");
    return allowed.find(s => s.clientId === aud && s.publisherHash === hash) || null;
  } catch {
    return null;
  }
}

function createAgendaPublisher({
  config = agendaConfig, identify = identifyPublisher, readScope = resolvePlatformActorScope,
  save = snapshotRequest, now = Date.now, onSaved = save === snapshotRequest ? notifyConsumers : null,
} = {}) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const fail = status => sendJson(res, status, { ok: false, reason: "Agenda not published." });
    if (req.method !== "POST") return fail(405);
    try {
      const source = await identify(req.headers?.authorization, config());
      const principal = source ? { id: source.publisherId } : null;
      if (!guardApiRequest(req, res, { ...access, actor: principal, requireAuth: true, enforcePermission: false }).ok) return;
      const body = await parseJsonBody(req, { maxBytes: 4 * 1024 * 1024 });
      if (!validSnapshot(body, source, now())) return fail(400);

      // The Google subject is paired out of band. Never take a club, user or team from the request.
      const { id } = principal;
      const identity = await readScope(principal);
      if (!identity.ok) return fail(403);
      const actor = { id, role: identity.actor?.bootstrapRole };
      const staff = currentStaffTeam(actor, identity, [source]);
      if (!staff || staff.team.id !== source.teamId || staff.team.organizationId !== source.organizationId) return fail(403);
      if (!enforceApiPermission(req, res, { ...access, actor }).ok) return;
      if (!enforceApiPermission(req, res, { ...access, actor: { id, role: staff.role } }).ok) return;
      const row = await save(source, body);
      if (row?.captured_ms !== body.capturedMs) return fail(409);
      // Home and Academy are best-effort consumers. Never turn a successful sync into a
      // failed delivery or wait for a full database timeout on its behalf.
      if (onSaved) {
        let timer;
        try {
          await Promise.race([
            Promise.resolve().then(() => onSaved(source, body)),
            new Promise(resolve => { timer = setTimeout(resolve, 1500); }),
          ]);
        } catch { /* The next approved snapshot can reconcile the change. */ }
        finally { clearTimeout(timer); }
      }
      return sendJson(res, 200, { ok: true });
    } catch (error) {
      return fail(error?.code === "BODY_TOO_LARGE" ? 413 : 503);
    }
  };
}

module.exports = createAgendaPublisher();
module.exports.identifyPublisher = identifyPublisher;
module.exports.createAgendaPublisher = createAgendaPublisher;
