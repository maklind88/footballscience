const { isUuid } = require("./leaderboard-contract.js");
const { projectLeadershipCoach } = require("./idp-leadership-coach.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");

const publisherRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);
const kinds = new Set(["focus", "goal", "observation", "exercise"]);
const focusLevels = new Set(["main", "secondary", "personal"]);
const publicationFields = new Set(["operation", "kind", "id", "sourceVersion", "revision", "nextStep", "standalone"]);
const unavailable = "Player sharing is temporarily unavailable.";
const accessRequired = "Coaching access is required to share with players.";
const boundedText = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const result = (status, payload) => ({ status, payload });
const fail = (status, reason) => result(status, { ok: false, reason });
const revisionNumber = (value, minimum) => Number.isInteger(value) && value >= minimum && value < 2147483647;

function visiblePublication(item, kind) {
  return item?.kind === kind && item.visible === true && item.published === true;
}

async function playerViewsByVersion(items, kind, rpc, scope) {
  const byVersion = new Map();
  if (!items.some((item) => visiblePublication(item, kind))) return byVersion;
  try {
    const receipts = await rpc(kind === "goal" ? "read_staff_idp_goal_views" : "read_staff_idp_observation_views", scope);
    if (!Array.isArray(receipts)) return byVersion;
    for (const receipt of receipts) {
      if (!isUuid(receipt?.id) || !revisionNumber(receipt.revision, 1)) continue;
      const { id, revision, seenAt } = receipt;
      if ((kind === "goal" && seenAt === null) || (typeof seenAt === "string" && Number.isFinite(Date.parse(seenAt)))) {
        byVersion.set(`${id}:${revision}`, seenAt);
      }
    }
  } catch {
    // Receipt lookup failures do not change sharing or imply the card is unseen.
  }
  return byVersion;
}

async function withPlayerCardViews(items, rpc, scope) {
  const [goals, observations] = await Promise.all([
    playerViewsByVersion(items, "goal", rpc, scope), playerViewsByVersion(items, "observation", rpc, scope),
  ]);
  return items.map((item) => {
    const kind = item?.kind;
    if (!["goal", "observation"].includes(kind) || !visiblePublication(item, kind)) return item;
    const receipts = kind === "goal" ? goals : observations;
    const key = `${item.id}:${item.revision}`;
    return receipts.has(key) ? { ...item, playerSeenAt: receipts.get(key) } : item;
  });
}

async function exerciseStatuses(rpc, scope, sourceId = null) {
  try {
    const rows = await rpc("read_staff_idp_exercise_statuses", { ...scope, p_source_id: sourceId });
    if (!Array.isArray(rows) || rows.some((row) => row?.kind !== "exercise" || !isUuid(row.id)
      || typeof row.published !== "boolean" || typeof row.visible !== "boolean" || (row.visible && !row.published)
      || !revisionNumber(row.revision, 1) || !revisionNumber(row.publishedSourceVersion, 1))) return null;
    return rows.map((row) => {
      const { id, published, visible, revision, publishedSourceVersion } = row;
      const { playerSeenAt } = visible ? projectPublicationReceipt(row) : {};
      return { kind: "exercise", id, published, visible, revision, publishedSourceVersion,
        ...(playerSeenAt !== undefined ? { playerSeenAt } : {}) };
    });
  } catch {
    return null;
  }
}

function sharingFields(query, body) {
  if (body === null) {
    const kind = query.get("kind");
    const id = query.get("id");
    if ((kind !== null || id !== null) && (!kinds.has(kind) || !isUuid(id))) return null;
    return { operation: "read", kind, id };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).some((key) => !publicationFields.has(key))) return null;
  const { operation, kind, id, sourceVersion, revision, nextStep, standalone } = body;
  if (!["publish", "withdraw"].includes(operation) || !kinds.has(kind) || !isUuid(id)
    || !revisionNumber(revision, 0)
    || (operation === "publish" && !revisionNumber(sourceVersion, 1))
    || (sourceVersion !== undefined && !revisionNumber(sourceVersion, 1))
    || (nextStep !== undefined && (kind !== "focus" || typeof nextStep !== "string" || nextStep.trim().length > 800))
    || (standalone !== undefined && (kind !== "observation" || typeof standalone !== "boolean"))) return null;
  return { operation, kind, id, sourceVersion, revision, nextStep, standalone };
}

async function handleIdpPlayerSharing({ actor, query, body }, {
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam, rpc = callCheckinRpc,
} = {}) {
  if (actor?.status !== "active" || !publisherRoles.has(actor.role)) return fail(403, accessRequired);
  const playerId = query.get("playerId")?.trim();
  const fields = sharingFields(query, body);
  if (!playerId || playerId.length > 160 || !fields) return fail(400, "Choose a valid player and saved IDP record.");

  try {
    const platform = await readScope(actor);
    if (!platform.ok) return fail(platform.status >= 500 ? 503 : 403, "Active team access is required.");
    const scope = await resolveTeam(platform, "read");
    if (!scope) return fail(403, "Player sharing is unavailable for this team.");
    const actorScope = {
      p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId,
      p_player_id: playerId,
    };
    const source = {
      ...actorScope, p_operation: fields.operation, p_source_id: fields.id,
      p_source_version: fields.sourceVersion ?? null, p_revision: fields.revision ?? null,
    };
    const payload = fields.kind === "exercise"
      ? await rpc("manage_idp_player_exercise_sharing", source)
      : await rpc("manage_idp_player_sharing", {
        ...source, p_kind: fields.kind, p_next_step: fields.nextStep?.trim() ?? null, p_standalone: fields.standalone ?? false,
      });
    if (payload?.state === "unlinked") return fail(404, "Ask a team administrator to link this player's account.");
    if (payload?.state === "not-found") return fail(404, "This IDP record is unavailable for player sharing.");
    if (payload?.state === "source-conflict") return fail(409, "The IDP record changed. Preview it again before sharing.");
    if (payload?.state === "conflict") return fail(409, "Sharing changed. Reload the player preview and try again.");
    if (payload?.state === "focus-not-shared") return fail(409, "Share the linked focus first.");
    if (payload?.state !== "ready") return fail(503, unavailable);
    if (fields.id && payload.item) {
      let item = payload.item;
      if (fields.operation === "read" && fields.kind === "exercise" && item.published === true) {
        const statuses = await exerciseStatuses(rpc, actorScope, fields.id);
        const current = statuses?.find((status) => status.id === item.id && status.revision === item.revision);
        if (current) item = { ...item, ...current };
      } else if (fields.operation === "read") {
        [item] = await withPlayerCardViews([item], rpc, actorScope);
      }
      return result(200, { ok: true, sharing: { item } });
    }
    if (!fields.id && Array.isArray(payload.items)) {
      const shareCards = payload.items.filter((item) => item.kind !== "exercise");
      const [items, exercises] = await Promise.all([
        withPlayerCardViews(shareCards, rpc, actorScope), exerciseStatuses(rpc, actorScope),
      ]);
      return result(200, { ok: true, sharing: { items: [...items, ...(exercises || [])],
        ...(exercises === null ? { unavailableKinds: ["exercise"] } : {}) } });
    }
    return fail(503, unavailable);
  } catch (error) {
    if (error?.code === "42501") return fail(403, accessRequired);
    if (error?.code === "22023") return fail(400, "Choose a valid player and saved IDP record.");
    return fail(503, unavailable);
  }
}

function projectSharingCard(value) {
  const title = boundedText(value?.title, 180);
  const publishedAt = boundedText(value?.publishedAt, 40);
  return isUuid(value?.id) && title && publishedAt ? {
    id: value.id, title, description: boundedText(value.description, 1200), publishedAt,
  } : null;
}

function projectPublicationReceipt(item) {
  if (!revisionNumber(item.revision, 1)) return {};
  const details = { revision: item.revision };
  const seenAt = item.playerSeenAt;
  if (seenAt === null || (typeof seenAt === "string" &&
      /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(seenAt) &&
      Number.isFinite(Date.parse(seenAt)) &&
      new Date(`${seenAt.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) === seenAt.slice(0, 10))) {
    details.playerSeenAt = seenAt;
  }
  return details;
}

function projectSharingRecords(value, focusIds, kind) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 48).flatMap(item => {
    const card = projectSharingCard(item);
    if (!card || (item.focusId !== null && !focusIds.has(item.focusId))) return [];
    const details = kind === "goal"
      ? { dueOn: /^\d{4}-\d{2}-\d{2}$/.test(item.dueOn || "") ? item.dueOn : null, isLeadership: item.isLeadership === true }
      : { observedAt: boundedText(item.observedAt, 40) };
    if (details.isLeadership) {
      const coach = projectLeadershipCoach(item.leadershipCoach);
      const creator = boundedText(item.assignedBy?.name,180);
      const prompt = boundedText(item.reflectionPrompt,400);
      if (coach) details.leadershipCoach = coach;
      if (creator && !creator.includes("@")) details.assignedBy = { name:creator };
      if (prompt) details.reflectionPrompt = prompt;
      if (typeof item.completed === "boolean") details.completed = item.completed;
      if (typeof item.isMain === "boolean") details.isMain = item.isMain;
      if (typeof item.latestCoachReplyAt === "string" && Number.isFinite(Date.parse(item.latestCoachReplyAt))) {
        details.latestCoachReplyAt = new Date(item.latestCoachReplyAt).toISOString();
      }
    }
    return [{ ...card, ...details, ...projectPublicationReceipt(item), focusId: item.focusId }];
  });
}

function projectIdpPlayerSharing(value) {
  const sharedFocuses = Array.isArray(value?.focuses) ? value.focuses : [value?.focus];
  const focuses = sharedFocuses.slice(0, 3).flatMap((item) => {
    const card = projectSharingCard(item);
    if (!card) return [];
    return [{
      ...card,
      nextStep: boundedText(item.nextStep, 800),
      isLeadership: item.isLeadership === true,
      ...(focusLevels.has(item.focusLevel) ? { focusLevel: item.focusLevel } : {}),
    }];
  });
  const focusIds = new Set(focuses.map(({ id }) => id));
  const primary = focuses[0];
  const focus = primary ? { ...projectSharingCard(primary), nextStep: primary.nextStep } : null;
  const coachName = boundedText(value?.coach?.name, 180);
  return {
    useLegacyFocus: value?.useLegacyFocus === true && !focus,
    coach: coachName && !coachName.includes("@") ? { name: coachName } : null,
    focus,
    focuses,
    goals: projectSharingRecords(value?.goals, focusIds, "goal"),
    observations: projectSharingRecords(value?.observations, focusIds, "observation"),
  };
}

module.exports = { handleIdpPlayerSharing, projectIdpPlayerSharing, projectPublicationReceipt };
