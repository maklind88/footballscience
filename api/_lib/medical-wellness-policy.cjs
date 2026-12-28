const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { isUuid } = require("./leaderboard-contract.js");
const { isWellnessDay, normalizeBodyReportContext } = require("./wellness-body-report.cjs");
const { evaluateWellnessReviewRules, normalizeWellnessReviewRules } = require("./wellness-body-review-rules.cjs");
const { readReportQueue } = require("./medical-wellness-inbox.cjs");

const unavailable = "Wellness alert settings are temporarily unavailable.";
const denied = "Active Medical team membership is required.";
const fields = new Set(["teamId", "revision", "alerts", "context"]);

function validatedPolicy(value) {
  if (!value || typeof value !== "object" || !Number.isInteger(value.revision) ||
      value.revision < 0 || value.revision >= 2147483646) return null;
  const alerts = normalizeWellnessReviewRules(value.alerts);
  if (!alerts || !value.context || Array.isArray(value.context) || typeof value.context !== "object") return null;
  const context = normalizeBodyReportContext(value.context);
  if (Object.keys(context).length !== Object.keys(value.context).length) return null;
  return { revision: value.revision, alerts, context };
}

async function readMedicalTeam(actor, teamId, readScope, resolveTeam, mode) {
  const platform = await readScope(actor);
  if (!platform.ok) {
    if (platform.status >= 500) throw new Error(unavailable);
    return null;
  }
  const memberships = (platform.scope?.memberships ?? []).filter(({ role }) => role === "medical");
  const teams = (platform.scope?.teams ?? []).filter(({ id }) => id === teamId);
  if (!memberships.length || teams.length !== 1) return null;
  const scope = await resolveTeam({ ...platform, scope: { ...platform.scope, memberships, teams } }, mode);
  if (!scope || scope.teamId !== teamId || scope.actor.role !== "medical") return null;
  return scope;
}

async function readMedicalWellnessPolicy(scope, rpc = callCheckinRpc) {
  const result = await rpc("access_medical_wellness_policy", {
    p_actor_id: scope.actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId,
  });
  const policy = validatedPolicy(result);
  if (!policy) throw new Error(unavailable);
  return policy;
}

function createMedicalWellnessPolicyHandler({
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam, rpc = callCheckinRpc,
} = {}) {
  return async (req, res, actor, params) => {
    res.setHeader("Cache-Control", "private, no-store");
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    const write = req.method === "PUT";
    if (!(req.method === "GET" || write)) {
      res.setHeader("Allow", "GET, PUT");
      return fail(405, "Method not allowed.");
    }
    try {
      const body = write ? await parseJsonBody(req, { maxBytes: 16384 }) : null;
      if (write && (!body || Object.keys(body).some(key => !fields.has(key)))) return fail(400, "Invalid Wellness settings.");
      const teamId = write ? body.teamId : params.get("teamId");
      if (!isUuid(teamId) || teamId !== teamId.toLowerCase() || params.size !== (write ? 1 : 2)) {
        return fail(400, "Choose one verified team.");
      }
      const scope = await readMedicalTeam(actor, teamId, readScope, resolveTeam, write ? "write" : "read");
      if (!scope) return fail(403, denied);
      if (!write) return sendJson(res, 200, { ok: true, policy: await readMedicalWellnessPolicy(scope, rpc) });
      const next = validatedPolicy(body);
      if (!next) return fail(400, "Invalid Wellness settings.");
      const { revision, ...policy } = next;
      const result = await rpc("access_medical_wellness_policy", {
        p_actor_id: scope.actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId,
        p_expected_revision: revision, p_policy: policy,
      });
      if (result?.state === "conflict") return fail(409, "Wellness settings changed. Reload and try again.");
      const saved = validatedPolicy(result);
      if (!saved) return fail(503, unavailable);
      return sendJson(res, 200, { ok: true, policy: saved });
    } catch (error) {
      if (error?.code === "42501") return fail(403, denied);
      if (error?.code === "BODY_TOO_LARGE" || error?.status === 413) return fail(413, "The request is too large.");
      return fail(503, unavailable);
    }
  };
}

function createMedicalWellnessInboxHandler({
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam, rpc = callCheckinRpc,
  loadQueue = readReportQueue,
} = {}) {
  return async (req, res, actor, params) => {
    res.setHeader("Cache-Control", "private, no-store");
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return fail(405, "Method not allowed.");
    }
    const teamId = params.get("teamId");
    const offset = params.get("offset") ?? "0";
    const withQueue = params.get("queue") === "1" && offset === "0";
    if (!isUuid(teamId) || teamId !== teamId.toLowerCase() || !/^\d{1,3}$/.test(offset) || Number(offset) > 500 ||
      params.size !== (params.has("offset") ? 3 : 2) + Number(withQueue)) return fail(400, "Choose a verified team.");
    try {
      const scope = await readMedicalTeam(actor, teamId, readScope, resolveTeam, "read");
      if (!scope) return fail(403, denied);
      const fields = { p_actor_id: scope.actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId };
      const [policy, payload] = await Promise.all([
        readMedicalWellnessPolicy(scope, rpc),
        rpc("read_medical_wellness_alert_groups", { ...fields, p_offset: Number(offset) }),
      ]);
      if (!isWellnessDay(payload?.firstDay) || !isWellnessDay(payload.lastDay) || !Array.isArray(payload.groups) ||
          payload.groups.length > 12) throw new Error(unavailable);
      const entries = payload.groups.flatMap(group => {
        const pending = new Set(group.handled);
        const linked = new Set(group.linkedDays);
        const linkedInjuries = new Set(group.reports.filter(report => linked.has(report.date))
          .flatMap(report => report.bodyReport.sensations.map(item => item.id)));
        const alerts = evaluateWellnessReviewRules(group.reports, policy.alerts, { linkedInjuries })
          .filter(alert => alert.date >= payload.firstDay && alert.date <= payload.lastDay && !pending.has(alert.date));
        const days = new Map();
        for (const { date, reasons } of alerts) {
          const existing = days.get(date) ?? new Set();
          reasons.forEach(reason => existing.add(reason));
          days.set(date, existing);
        }
        return [...days].map(([date, reasons]) => ({
          date, playerId: group.playerId, playerName: group.displayName, reasons: [...reasons],
        }));
      });
      const work = withQueue ? { today: payload.lastDay, queue: await loadQueue(scope, payload.lastDay) } : {};
      return sendJson(res, 200, { ok: true, entries, nextOffset: payload.nextOffset, ...work });
    } catch (error) {
      return error?.code === "42501" ? fail(403, denied) : fail(503, "Wellness review alerts are unavailable.");
    }
  };
}

module.exports = {
  readMedicalTeam, readMedicalWellnessPolicy, createMedicalWellnessPolicyHandler, createMedicalWellnessInboxHandler,
  handleMedicalWellnessPolicy: createMedicalWellnessPolicyHandler(),
  handleMedicalWellnessInbox: createMedicalWellnessInboxHandler(),
};
