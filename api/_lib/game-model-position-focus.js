const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { readGameModelCatalog } = require("./game-model-catalog.js");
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

async function projectPositionFocus(value) {
  const { gameModelPositions } = await import("../../src/modules/game-model/catalog.mjs");
  if (!gameModelPositions.some(({ id }) => id === value?.positionId) || !validRevision(value.revision, 1)) {
    throw new Error(unavailable);
  }
  return { positionId: value.positionId, revision: value.revision, items: projectPublishedItems(value.items) };
}

async function readGameModelPositionFocuses(scope, { rpc = callCheckinRpc } = {}) {
  if (!scope?.ok || !hasModulePermission(scope.actor, "game-model", "read")) {
    return fail(403, "Active staff membership for this team is required.");
  }
  const rows = await rpc("read_staff_game_model_position_focuses", scopeFields(scope));
  if (!Array.isArray(rows)) return fail(503, unavailable);
  return { ok: true, positionFocuses: await Promise.all(rows.map(projectPositionFocus)) };
}

async function saveGameModelPositionFocus(scope, value, {
  rpc = callCheckinRpc, readCatalog = readGameModelCatalog,
} = {}) {
  if (!scope?.ok || !hasModulePermission(scope.actor, "game-model", "write")) {
    return fail(403, "You do not have permission to publish position focus.");
  }
  const { gameModelPositions, gameModelActionForFocus } = await import("../../src/modules/game-model/catalog.mjs");
  if (!record(value) || Object.keys(value).length !== 3
    || !gameModelPositions.some(({ id }) => id === value.positionId)
    || !validRevision(value.revision) || value.revision === maxRevision
    || !Array.isArray(value.items) || value.items.length > 2 || !value.items.every(validItemReference)
    || new Set(value.items.map(({ id }) => id)).size !== value.items.length) {
    return fail(400, "Choose up to two different Game Model actions for the position.");
  }

  let snapshots = [];
  if (value.items.length) {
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

  const result = await rpc("save_game_model_position_focus", {
    ...scopeFields(scope), p_position_id: value.positionId, p_expected_revision: value.revision, p_items: snapshots,
  });
  if (result?.state === "conflict") return fail(409, "Position focus changed. Reload Game Model before publishing.");
  if (result?.state === "source-conflict") {
    return fail(409, "A selected action changed or is unavailable. Reload Game Model before publishing.");
  }
  if (result?.state !== "saved") return fail(503, unavailable);
  return { ok: true, positionFocus: await projectPositionFocus(result.positionFocus) };
}

function positionForSquadPlayer(player = {}) {
  const value = player.primaryRole ?? player.primary_role;
  const role = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (["6", "8", "10"].includes(role)) return `CMF-${role}`;
  return role === "ST" ? "9" : role;
}

async function readPlayerPositionFocus({ actor, player }, { rpc = callCheckinRpc } = {}) {
  const { defaultGameModelItems, gameModelActionForFocus, gameModelPositions } = await import("../../src/modules/game-model/catalog.mjs");
  const positionId = positionForSquadPlayer(player);
  const position = gameModelPositions.find(({ id }) => id === positionId);
  if (!position) return null;
  const result = await rpc("read_player_game_model_position_focus", {
    p_user_id: actor.id, p_player_id: player.id, p_position_id: position.id,
  });
  if (result === null) return null;
  const items = projectPublishedItems(result)
    .filter((item) => item.revision > 0 || gameModelActionForFocus(defaultGameModelItems, item.id, position.id))
    .map(({ title, when }) => ({ title, when }));
  return items.length ? { positionLabel: position.label, items } : null;
}

module.exports = { readGameModelPositionFocuses, saveGameModelPositionFocus, readPlayerPositionFocus };
