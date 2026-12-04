import { miniGamePrinciples } from "../video-analysis/constants/miniGamePrinciples.js";

export const MAX_IDP_CLIP_PRINCIPLES = 12;
export const IDP_CLIP_PRINCIPLE_IDS_KEY = "idp_clip_principle_ids";
export const idpClipPrinciples = miniGamePrinciples;
export const idpClipPrincipleActiveStatuses = Object.freeze(["New", "Reviewed", "Linked To Focus", "Marked As Evidence"]);

const principlesById = new Map(idpClipPrinciples.map((principle) => [principle.id, principle]));

export function canEditIdpClipPrinciples(status) {
  return idpClipPrincipleActiveStatuses.includes(status);
}

export function normalizeIdpClipPrincipleIds(value) {
  if (!Array.isArray(value) || value.length > MAX_IDP_CLIP_PRINCIPLES) return null;
  const ids = new Set();
  for (const id of value) {
    if (!principlesById.has(id)) return null;
    ids.add(id);
  }
  return [...ids];
}

export function idpClipPrincipleTitles(value) {
  return (normalizeIdpClipPrincipleIds(value) || []).map((id) => principlesById.get(id).label);
}
