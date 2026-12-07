const { buildTeamParams, normalizeText, normalizeUuid, patchRows, selectRows } = require("./idp-database-core.js");

const clipBankTable = "idp_clip_bank_items";
const missing = { ok: false, status: 404, reason: "Clip bank item was not found." };
const conflict = { ok: false, status: 409, reason: "The clip changed elsewhere. Reload and try again." };

function isScopedItem(item, scope, id, playerId) {
  return item?.id === id && item.player_id === playerId && item.organization_id === scope.organizationId
    && item.team_id === scope.teamId && item.deleted_at === null;
}

async function saveClipBankEdit(payload, scope, { field, metadataKey, normalize, invalidReason, merge = (_, next) => next }) {
  const { id: rawId, playerId, rowVersion } = payload || {};
  const id = typeof rawId === "string" && rawId.length === 36 ? normalizeUuid(rawId).toLowerCase() : "";
  if (!id || typeof playerId !== "string" || !playerId || normalizeText(playerId, 160) !== playerId ||
    !Number.isInteger(rowVersion) || rowVersion < 1 || rowVersion >= 2147483647 || Object.keys(payload).length !== 4) {
    return { ok: false, status: 400, reason: "Choose a clip bank item and its current version." };
  }
  if (!scope.actorId) return { ok: false, status: 403, reason: "Active staff access is required." };
  const value = normalize(payload[field]);
  if (!value) return { ok: false, status: 400, reason: invalidReason };
  const { canEditIdpClipPrinciples } = await import("../../src/modules/idp/idp-clip-principles.mjs");

  const params = buildTeamParams(scope);
  params.set("id", `eq.${id}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("deleted_at", "is.null");
  params.set("status", "not.in.(Archived,Hidden)");
  const lookup = new URLSearchParams(params);
  lookup.set("select", "*");
  lookup.set("limit", "1");
  const existing = await selectRows(clipBankTable, lookup);
  if (!existing.ok) return existing;
  const before = existing.payload[0];
  if (!isScopedItem(before, scope, id, playerId) || !canEditIdpClipPrinciples(before.status)) return missing;
  if (before.row_version !== rowVersion) return conflict;
  if (!before.metadata || typeof before.metadata !== "object" || Array.isArray(before.metadata)) {
    return { ok: false, status: 409, reason: "The clip's existing details could not be preserved." };
  }

  params.set("row_version", `eq.${rowVersion}`);
  const updated = await patchRows(clipBankTable, params, {
    metadata: { ...before.metadata, [metadataKey]: merge(before.metadata[metadataKey], value) },
    updated_by: scope.actorId,
  });
  if (!updated.ok) return updated;
  const item = updated.payload?.[0];
  if (!isScopedItem(item, scope, id, playerId)) return conflict;
  return { ok: true, item, metadataKey };
}

async function saveClipBankPrinciples(payload, scope) {
  const { IDP_CLIP_PRINCIPLE_IDS_KEY, MAX_IDP_CLIP_PRINCIPLES, normalizeIdpClipPrincipleIds } =
    await import("../../src/modules/idp/idp-clip-principles.mjs");
  return saveClipBankEdit(payload, scope, {
    field: "principleIds", metadataKey: IDP_CLIP_PRINCIPLE_IDS_KEY, normalize: normalizeIdpClipPrincipleIds,
    invalidReason: `Choose up to ${MAX_IDP_CLIP_PRINCIPLES} valid MG Principles.`,
  });
}

async function saveClipBankClassification(payload, scope) {
  const { IDP_CLIP_CLASSIFICATION_KEY, normalizeIdpClipClassification } =
    await import("../../src/modules/idp/domain/idp-clip-classification.mjs");
  return saveClipBankEdit(payload, scope, {
    field: "classification", metadataKey: IDP_CLIP_CLASSIFICATION_KEY, normalize: normalizeIdpClipClassification,
    invalidReason: "Choose a valid phase, sub-phase or outcome.",
    merge: (current, update) => ({ ...normalizeIdpClipClassification(current), ...update }),
  });
}

module.exports = { saveClipBankPrinciples, saveClipBankClassification };
