const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { buildTeamParams, selectRows } = require("./idp-database-core.js");
const { handleStaffPlayerFeedback } = require("./idp-staff-player-feedback.js");
const { isUuid } = require("./leaderboard-contract.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");

const pageSize = 40;
const feedbackLimit = 50;
// resolvePerformanceTeam verifies membership in the canonical tenant mapped to these legacy IDP table keys.
const idpScope = { organizationId: "club-ncc", teamId: "team-ncc-first" };
const auditTitles = new Map([
  ["focus.updated", "IDP focus updated"],
  ["focus.archived", "IDP focus archived"],
  ["focus.deleted", "IDP focus removed"],
  ["clip_bank.principles_updated", "Clip principles updated"],
  ["clip_bank.removed", "Clip removed from IDP"],
  ["development_goal.created", "Development goal created"],
  ["development_goal.updated", "Development goal updated"],
  ["development_goal.archived", "Development goal archived"],
  ["development_goal.checkin_added", "Development goal check-in added"],
  ["development_intervention.created", "Development exercise created"],
  ["development_intervention.updated", "Development exercise updated"],
  ["development_intervention.archived", "Development exercise archived"],
]);
const milestoneTypes = new Map([
  ["Current Focus Created", ["focus.created", "IDP focus created"]],
  ["First Evidence Added", ["evidence.added", "IDP evidence added"]],
  ["First Review Completed", ["review.completed", "IDP review completed"]],
]);
const sources = [
  { table: "idp_audit_events", prefix: "audit", field: "action", actor: "actor_id", labels: auditTitles },
  { table: "idp_milestones", prefix: "milestone", field: "milestone_type", actor: "created_by", labels: milestoneTypes },
];
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/;
const accessRequired = "Active IDP access for this team is required.";
const unavailable = "IDP activity is temporarily unavailable.";
const badRequest = "Choose a single player and a valid activity cursor.";
const fail = (status, reason) => ({ status, payload: { ok: false, reason } });

function timestampParts(value) {
  const match = typeof value === "string" && timestampPattern.exec(value);
  if (!match) return null;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return null;
  const micros = Number((match[1] || "").padEnd(6, "0").slice(3));
  return { milliseconds, micros };
}

function eventOrder(left, right) {
  const a = timestampParts(left.createdAt);
  const b = timestampParts(right.createdAt);
  return b.milliseconds - a.milliseconds || b.micros - a.micros
    || (left.id === right.id ? 0 : left.id < right.id ? 1 : -1);
}

function decodeCursor(value, playerId) {
  if (!/^[A-Za-z0-9_-]{1,512}$/.test(value)) return null;
  try {
    const [version, player, createdAt, id, ...extra] = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    const [prefix, uuid, ...idParts] = String(id).split(":");
    if (version !== 1 || player !== playerId || extra.length || idParts.length || !isUuid(uuid)
      || !["audit", "milestone", "feedback"].includes(prefix) || !timestampParts(createdAt)) return null;
    return { createdAt, id, prefix, uuid };
  } catch {
    return null;
  }
}

function readSource(source, playerId, cursor, readRows) {
  const params = buildTeamParams(idpScope);
  params.set("player_id", `eq.${playerId}`);
  params.set("select", `id,created_at,${source.field},${source.actor}`);
  params.set(source.field, `in.(${[...source.labels.keys()].map((label) => `"${label}"`).join(",")})`);
  params.set("order", "created_at.desc,id.desc");
  params.set("limit", String(pageSize + 1));
  if (cursor?.prefix === source.prefix) {
    params.set("or", `(created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.uuid}))`);
  } else if (cursor) {
    params.set("created_at", `${source.prefix < cursor.prefix ? "lte" : "lt"}.${cursor.createdAt}`);
  }
  return readRows(source.table, params);
}

function projectSourceRow(row, source) {
  const action = row?.[source.field];
  const label = source.labels.get(action);
  if (!label || !isUuid(row.id) || !timestampParts(row.created_at)) return [];
  const [kind, title] = typeof label === "string" ? [action, label] : label;
  return [{
    id: `${source.prefix}:${row.id}`, source: "idp", kind, title, createdAt: row.created_at,
    ...(isUuid(row[source.actor]) ? { actorId: row[source.actor] } : {}),
  }];
}

function projectFeedback(response) {
  const status = response?.status === 200 ? "ready" : response?.status === 403 ? "forbidden" : "unavailable";
  const rows = status === "ready" ? response.payload.feedback : [];
  return {
    coverage: { status, limit: feedbackLimit, limited: rows.length >= feedbackLimit },
    events: rows.filter((row) => isUuid(row.id) && timestampParts(row.createdAt)).map((row) => ({
      id: `feedback:${row.id}`, source: "player-app", kind: "feedback.submitted",
      title: "Player App feedback submitted", createdAt: row.createdAt,
    })),
  };
}

function matchesPrimaryTeam(platform, team) {
  const primary = platform.scope?.primary;
  const profile = platform.actor?.profile;
  return [primary?.teamId, profile?.primaryTeamId].every((id) => !id || id === team.teamId)
    && [primary?.organizationId, profile?.primaryOrganizationId].every((id) => !id || id === team.organizationId);
}

async function handleIdpPlayerHistory({ actor, query }, {
  readScope = resolvePlatformActorScope,
  resolveTeam = resolvePerformanceTeam,
  readRows = selectRows,
  readFeedback = handleStaffPlayerFeedback,
} = {}) {
  if (actor?.status !== "active" || !isUuid(actor.id) || actor.playerOnly || !hasModulePermission(actor, "idp", "read")) {
    return fail(403, accessRequired);
  }
  const playerIds = query.getAll("playerId");
  const playerId = playerIds[0];
  const cursors = query.getAll("cursor");
  const cursor = cursors.length ? decodeCursor(cursors[0], playerId) : null;
  if (playerIds.length !== 1 || !playerId || playerId !== playerId.trim() || playerId.length > 160
    || /[\x00-\x1f\x7f]/.test(playerId) || cursors.length > 1 || (cursors.length && !cursor)
    || query.getAll("action").length !== 1 || [...query.keys()].some((key) => !["action", "playerId", "cursor"].includes(key))) {
    return fail(400, badRequest);
  }
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? fail(503, unavailable) : fail(403, accessRequired);
    if (platform.actor?.id !== actor.id || platform.actor?.status !== "active") return fail(403, accessRequired);
    const team = await resolveTeam(platform, "read");
    if (!team || !isUuid(team.teamId) || !isUuid(team.organizationId) || !matchesPrimaryTeam(platform, team)
      || !hasModulePermission(team.actor, "idp", "read")) return fail(403, accessRequired);

    const feedbackQuery = new URLSearchParams({ action: "player-feedback", playerId });
    const [responses, feedbackResponse] = await Promise.all([
      Promise.all(sources.map((source) => readSource(source, playerId, cursor, readRows))),
      readFeedback({ actor, query: feedbackQuery }, { readScope: async () => platform, resolveTeam: async () => team }),
    ]);
    if (responses.some((response) => !response.ok || !Array.isArray(response.payload))) return fail(503, unavailable);
    const feedback = projectFeedback(feedbackResponse);
    const events = responses.flatMap((response, index) =>
      response.payload.flatMap((row) => projectSourceRow(row, sources[index]))
    ).concat(feedback.events).filter((event) => !cursor || eventOrder(event, cursor) > 0).sort(eventOrder);
    const page = events.slice(0, pageSize);
    const last = page.at(-1);
    const nextCursor = events.length > pageSize && last
      ? Buffer.from(JSON.stringify([1, playerId, last.createdAt, last.id])).toString("base64url")
      : null;
    return { status: 200, payload: { ok: true, events: page, nextCursor, feedback: feedback.coverage } };
  } catch {
    return fail(503, unavailable);
  }
}

module.exports = { handleIdpPlayerHistory };
