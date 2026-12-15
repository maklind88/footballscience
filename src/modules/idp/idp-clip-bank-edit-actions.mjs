import { normalizeIdpClipBankItem } from "./domain/idp.models.mjs";
import { normalizeIdpClipClassification } from "./domain/idp-clip-classification.mjs";
import { canEditIdpClipPrinciples, normalizeIdpClipPrincipleIds } from "./idp-clip-principles.mjs";

export function createClipBankEditActions({ store, api, context }) {
  function applyUpdatedRow(updated) {
    const { ui, playerDetail } = store.getState();
    if (!updated.playerId || ui.selectedPlayerId !== updated.playerId || playerDetail?.profile?.playerId !== updated.playerId) return;
    const clip = playerDetail.clipBank.find((item) => item.id === updated.id);
    if (!clip || updated.rowVersion <= clip.rowVersion) return;
    const { idpPrincipleIds, idpClassification, linkedFocusId, status, rowVersion } = updated;
    store.setState({ playerDetail: { ...playerDetail, clipBank: playerDetail.clipBank.map((item) =>
      item === clip ? { ...item, idpPrincipleIds, idpClassification, linkedFocusId, status, rowVersion } : item) } });
  }

  async function save({ id, playerId, rowVersion }, { request, field, input, resultField, label, reopen }) {
    const { ui, playerDetail } = store.getState();
    const clip = playerDetail?.clipBank.find((item) => item.id === id && item.playerId === playerId);
    if (!context.canEdit?.() || ui.selectedPlayerId !== playerId || playerDetail?.profile?.playerId !== playerId
      || playerDetail.profile.status?.toLowerCase() === "none" || !clip?.rowVersion || !canEditIdpClipPrinciples(clip.status) || !input) {
      throw new Error(`The ${label} cannot be edited.`);
    }
    const conflict = `This clip changed. Reopen ${reopen} to review the latest details.`;
    if (clip.rowVersion !== rowVersion) throw new Error(conflict);
    try {
      const payload = await request({ id, playerId, rowVersion, [field]: input });
      const updated = normalizeIdpClipBankItem(payload.clipBankItem || {});
      if (updated.id !== id || updated.playerId !== playerId || updated.rowVersion <= rowVersion || updated[resultField] === null
        || (field === "focus" && updated.linkedFocusId !== input.id)) {
        throw new Error(`Could not confirm the saved ${label}.`);
      }
      applyUpdatedRow(updated);
    } catch (error) {
      if (error?.status !== 409) throw error;
      const latest = await api.loadPlayer(playerId).catch(() => null);
      const latestClip = latest?.clipBank?.find((item) => item.id === id);
      if (latestClip) applyUpdatedRow(normalizeIdpClipBankItem(latestClip));
      throw new Error(conflict);
    }
  }

  return {
    updateClipFocus: (edit) => save(edit, {
      request: ({ focus, ...clip }) => api.reviewClipBank({ ...clip, focusId: focus.id, status: focus.id ? "Linked To Focus" : "Reviewed" }),
      field: "focus", input: { id: edit.focusId }, resultField: "linkedFocusId", label: "focus", reopen: "Focus",
    }),
    updateClipBankPrinciples: (edit) => save(edit, {
      request: api.updateClipBankPrinciples, field: "principleIds", input: normalizeIdpClipPrincipleIds(edit.principleIds),
      resultField: "idpPrincipleIds", label: "principles", reopen: "Principles",
    }),
    updateClipBankClassification: (edit) => save(edit, {
      request: api.updateClipBankClassification, field: "classification", input: normalizeIdpClipClassification(edit.classification),
      resultField: "idpClassification", label: "clip tags", reopen: "Edit clip",
    }),
  };
}
