const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { readGameModelCatalog } = require("./game-model-catalog.js");
const { validActivityId } = require("./player-home-schedule.js");
const { callCheckinRpc } = require("./performance-checkins.js");

const itemIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const maxRevision = 2147483647;
const unavailable = "Position focus is temporarily unavailable.";
const fail = (status, reason) => ({ ok: false, status, reason });
const record = (value) => value && typeof value === "object" && !Array.isArray(value);
const validRevision = (value, minimum = 0) => Number.isInteger(value) && value >= minimum && value <= maxRevision;
const validItemId = (value) => typeof value === "string" && value.length <= 180 && itemIdPattern.test(value);

function validItemReference(value) {
  return record(value) && Object.keys(value).length === 2 && validItemId(value.id) && validRevision(value.revision);
}

function projectPublishedItems(items) {
  if (!Array.isArray(items) || items.length > 2) throw new Error(unavailable);
  return items.map((item) => {
    if (!validItemId(item?.id) || !validRevision(item.revision)
      || typeof item.title !== "string" || !item.title.trim() || item.title.length > 360
      || typeof item.when !== "string" || !item.when.trim() || item.when.length > 800) {
      throw new Error(unavailable);
    }
    return { id: item.id, revision: item.revision, title: item.title, when: item.when };
  });
}

const scopeFields = (scope) => ({
  p_actor_id: scope.actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId,
});

async function focusPosition(positionId, { sessionScoped }) {
  if (positionId === "GK" && sessionScoped) {
    const { goalkeeperPosition } = await import("../../src/modules/session-planner/session-goalkeeper-focus.mjs");
    return goalkeeperPosition;
  }
  const { gameModelPositions } = await import("../../src/modules/game-model/catalog.mjs");
  return gameModelPositions.find(({ id }) => id === positionId);
}

async function projectPositionFocus(value, activityId) {
  if (!await focusPosition(value?.positionId, { sessionScoped: Boolean(activityId) }) || !validRevision(value.revision, 1)) {
    throw new Error(unavailable);
  }
  return { positionId: value.positionId, revision: value.revision, items: projectPublishedItems(value.items) };
}

async function readGameModelPositionFocuses(scope, { activityId, rpc = callCheckinRpc } = {}) {
  if (!scope?.ok || !hasModulePermission(scope.actor, "game-model", "read")) {
    return fail(403, "Active staff membership for this team is required.");
  }
  const rows = activityId
    ? await rpc("read_staff_game_model_session_focuses", { ...scopeFields(scope), p_activity_id: activityId })
    : await rpc("read_staff_game_model_position_focuses", scopeFields(scope));
  if (!Array.isArray(rows)) return fail(503, unavailable);
  return { ok: true, positionFocuses: await Promise.all(rows.map((row) => projectPositionFocus(row, activityId))) };
}

async function saveGameModelPositionFocus(scope, value, {
  activityId, rpc = callCheckinRpc, readCatalog = readGameModelCatalog,
} = {}) {
  if (!scope?.ok || !hasModulePermission(scope.actor, "game-model", "write")) {
    return fail(403, "You do not have permission to publish position focus.");
  }
  const { gameModelActionForFocus } = await import("../../src/modules/game-model/catalog.mjs");
  if (!record(value) || Object.keys(value).length !== 3
    || !await focusPosition(value.positionId, { sessionScoped: Boolean(activityId) })
    || !validRevision(value.revision) || value.revision === maxRevision
    || !Array.isArray(value.items) || value.items.length > 2 || !value.items.every(validItemReference)
    || new Set(value.items.map(({ id }) => id)).size !== value.items.length) {
    return fail(400, "Choose up to two different Game Model actions for the position.");
  }

  let snapshots = [];
  if (value.positionId === "GK") {
    const { goalkeeperFocusActions } = await import("../../src/modules/session-planner/session-goalkeeper-focus.mjs");
    for (const reference of value.items) {
      const action = goalkeeperFocusActions.find(({ id, revision }) => id === reference.id && revision === reference.revision);
      if (!action) return fail(409, "Choose a current goalkeeper focus for this session.");
      snapshots.push({ ...reference, title: action.title, when: action.when });
    }
  } else if (value.items.length) {
    const catalog = await readCatalog(scope);
    if (!catalog.ok) return catalog;
    snapshots = value.items.flatMap((reference) => {
      const action = gameModelActionForFocus(catalog.items, reference.id, value.positionId);
      const source = catalog.items.find(({ id }) => id === reference.id);
      return action && source?.revision === reference.revision
        ? [{ ...reference, title: action.title, when: action.when }] : [];
    });
    if (snapshots.length !== value.items.length) {
      return fail(409, "A selected action changed or is unavailable. Reload Game Model before publishing.");
    }
  }

  const result = await rpc(activityId ? "save_game_model_session_focus" : "save_game_model_position_focus", {
    ...scopeFields(scope), ...(activityId ? { p_activity_id: activityId } : {}),
    p_position_id: value.positionId, p_expected_revision: value.revision, p_items: snapshots,
  });
  if (result?.state === "conflict") return fail(409, "Position focus changed. Reload Game Model before publishing.");
  if (result?.state === "source-conflict") {
    return fail(409, "A selected action changed or is unavailable. Reload Game Model before publishing.");
  }
  if (result?.state !== "saved") return fail(503, unavailable);
  return { ok: true, positionFocus: await projectPositionFocus(result.positionFocus, activityId) };
}

function positionForSquadPlayer(player = {}) {
  const value = player.primaryRole ?? player.primary_role;
  const role = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (["6", "8", "10"].includes(role)) return `CMF-${role}`;
  return role === "ST" ? "9" : role;
}

async function readPlayerPositionFocus({ actor, player, date, activities }, { rpc = callCheckinRpc } = {}) {
  if (!activities.length) return null;
  const { defaultGameModelItems, gameModelActionForFocus } = await import("../../src/modules/game-model/catalog.mjs");
  const positionId = positionForSquadPlayer(player);
  const position = await focusPosition(positionId, { sessionScoped: true });
  if (!position) return null;
  const { goalkeeperFocusActions } = await import("../../src/modules/session-planner/session-goalkeeper-focus.mjs");
  const byActivity = new Map(activities.map((activity) => [activity.id, activity]));
  const result = await rpc("read_player_game_model_session_focuses", {
    p_user_id: actor.id, p_player_id: player.id, p_position_id: position.id, p_activity_ids: [...byActivity.keys()],
  });
  if (result === null) return null;
  if (!Array.isArray(result)) throw new Error(unavailable);
  const sessions = result.flatMap(({ activityId, items: raw }) => {
    if (!validActivityId(activityId) || !byActivity.has(activityId)) throw new Error(unavailable);
    const { title, time } = byActivity.get(activityId);
    byActivity.delete(activityId);
    const items = projectPublishedItems(raw)
      .filter((item) => position.id === "GK"
        ? goalkeeperFocusActions.some(({ id, revision }) => item.id === id && item.revision === revision)
        : item.revision > 0 || gameModelActionForFocus(defaultGameModelItems, item.id, position.id))
      .map(({ title, when }) => ({ title, when }));
    return items.length ? [{ activityId, title, time, items }] : [];
  });
  return sessions.length ? { date, positionLabel: position.label, sessions } : null;
}

module.exports = { readGameModelPositionFocuses, saveGameModelPositionFocus, readPlayerPositionFocus };
