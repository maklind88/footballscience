const { isUuid } = require("./leaderboard-contract.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const { isWellnessDay } = require("./wellness-body-report.cjs");

const view = "wellness-body-review";
const actions = new Set(["acknowledge", "review", "follow-up"]);
const states = new Set(["acknowledged", "reviewed", "follow-up"]);
const links = { medicalCaseId: "medical_case", medicalPlanId: "medical_plan" };
const fields = new Set(["action", "expectedRevision", "note", "followUpOn", ...Object.keys(links)]);
const caseTypes = new Set(["injury", "illness", "load-management", "return-to-play", "other"]);
const forbidden = "Active Medical team membership required.";
const unavailable = "Medical review is temporarily unavailable.";
const boundRevision = (value) => Number.isSafeInteger(value) && value >= 0 && value < 2147483647;
const validNote = (note) => typeof note === "string" && Array.from(note).length <= 1200
  && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(note);
const validLink = (value) => value === null || (typeof value === "string" && isUuid(value) && value === value.toLowerCase());

function requestFields(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !fields.has(key))
    || !actions.has(body.action) || !boundRevision(body.expectedRevision)
    || (Object.hasOwn(body, "note") && !validNote(body.note))
    || Object.keys(links).some((key) => Object.hasOwn(body, key) && !validLink(body[key]))
    || (body.action === "follow-up" ? !isWellnessDay(body.followUpOn) : Object.hasOwn(body, "followUpOn"))) return null;
  return {
    p_action: body.action, p_expected_revision: body.expectedRevision,
    ...(Object.hasOwn(body, "note") ? { p_note: body.note.replace(/\r\n?/g, "\n").trim() } : {}),
    ...(body.action === "follow-up" ? { p_follow_up_on: body.followUpOn } : {}),
    ...Object.fromEntries(Object.entries(links).filter(([key]) => Object.hasOwn(body, key))
      .flatMap(([key, column]) => [[`p_set_${column}`, true], [`p_${column}_id`, body[key]]])),
  };
}

function projectCase(entry) {
  if (!entry || typeof entry.id !== "string" || !isUuid(entry.id)
    || !caseTypes.has(entry.caseType) || !isWellnessDay(entry.openedOn)) throw new Error("Invalid Medical case reference");
  return { id: entry.id, caseType: entry.caseType, openedOn: entry.openedOn };
}

function projectPlan(entry) {
  if (!entry || typeof entry.id !== "string" || !isUuid(entry.id) || !isWellnessDay(entry.startsOn)
    || !isWellnessDay(entry.endsOn) || entry.startsOn > entry.endsOn) throw new Error("Invalid Medical plan reference");
  return { id: entry.id, startsOn: entry.startsOn, endsOn: entry.endsOn };
}

function projectReview(row) {
  if (row === null) return null;
  if (!row || !states.has(row.status) || !boundRevision(row.revision) || row.revision < 1
    || typeof row.updatedAt !== "string" || !Number.isFinite(Date.parse(row.updatedAt))
    || (row.note !== undefined && !validNote(row.note))
    || (row.status === "follow-up" && !isWellnessDay(row.followUpOn))) throw new Error("Invalid Medical review receipt");
  return {
    status: row.status, revision: row.revision, updatedAt: row.updatedAt,
    ...(row.note !== undefined ? { note: row.note } : {}),
    ...(row.status === "follow-up" ? { followUpOn: row.followUpOn } : {}),
    ...(row.medicalCase !== undefined ? { medicalCase: projectCase(row.medicalCase) } : {}),
    ...(row.medicalPlan !== undefined ? { medicalPlan: projectPlan(row.medicalPlan) } : {}),
  };
}

async function handleMedicalWellnessReview(req, res, actor, {
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam, rpc = callCheckinRpc,
} = {}) {
  res.setHeader("Cache-Control", "private, no-store");
  const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return fail(405, "Method not allowed.");
  }
  if (!actor?.id || actor.playerOnly || actor.status !== "active") return fail(403, forbidden);
  const params = new URL(req.url, "http://localhost").searchParams;
  const teamId = params.get("teamId");
  const playerId = params.get("player");
  const date = params.get("date");
  if (params.size !== 4 || params.get("view") !== view || !isUuid(teamId) || teamId !== teamId.toLowerCase()
    || !playerId || playerId.length > 193 || playerId !== playerId.trim() || /[\u0000-\u001f\u007f]/.test(playerId)
    || !isWellnessDay(date)) return fail(400, "Choose one verified team, Squad player, and report date.");

  const write = req.method === "POST";
  try {
    if (write && !/^application\/json(?:\s*;|$)/i.test(req.headers?.["content-type"] || "")) {
      return fail(415, "Send a JSON review request.");
    }
    const input = write ? requestFields(await parseJsonBody(req, { maxBytes: 8192 })) : {};
    if (!input) return fail(400, "Choose a valid Medical action and note.");
    const identity = await readScope(actor);
    if (!identity.ok) return identity.status >= 500 ? fail(503, unavailable) : fail(403, forbidden);
    const memberships = (identity.scope?.memberships ?? []).filter(({ role, status }) => role === "medical" && status === "active");
    const teams = (identity.scope?.teams ?? []).filter(({ id }) => id === teamId);
    if (!memberships.length || teams.length !== 1) return fail(403, forbidden);
    const scope = await resolveTeam({ ...identity, scope: { ...identity.scope, memberships, teams } }, "read");
    if (!scope || scope.teamId !== teamId || scope.actor.role !== "medical" || scope.actor.id !== actor.id) return fail(403, forbidden);

    const result = await rpc("access_medical_wellness_body_review", {
      p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: teamId, p_player_id: playerId, p_day: date, ...input,
    });
    if (result?.state === "invalid") return fail(400, "Choose a valid Medical action and date.");
    if (result?.state === "unavailable") return fail(404, "Medical review is not available for this report.");
    if (result?.state === "case-unavailable") return fail(409, "The selected Medical case is no longer available for this player.");
    if (result?.state === "plan-unavailable") return fail(409, "The selected Medical plan is no longer available for this player.");
    if (result?.state === "conflict") return fail(409, "This review changed. Load the current review before saving again.");
    if (result?.state !== "ready" || (write && !result.review)) return fail(503, unavailable);
    if (![result.caseOptions, result.planOptions].every((options) => Array.isArray(options) && options.length <= 20)) {
      return fail(503, unavailable);
    }
    return sendJson(res, 200, { ok: true, review: projectReview(result.review),
      caseOptions: result.caseOptions.map(projectCase), planOptions: result.planOptions.map(projectPlan),
    });
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") return fail(413, "The review is too large.");
    return error?.code === "42501" ? fail(403, forbidden) : fail(503, unavailable);
  }
}

module.exports = { handleMedicalWellnessReview };
