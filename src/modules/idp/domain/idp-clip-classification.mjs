import { videoAnalysisOutcomes } from "../../video-analysis/constants/outcomes.js";
import { videoAnalysisPhases } from "../../video-analysis/constants/phases.js";
import { clipEditorClassification, clipEditorSubPhases } from "../../video-analysis/timeline/timeline.clip-classification.js";

export const IDP_CLIP_CLASSIFICATION_KEY = "idp_clip_classification";

export function normalizeIdpClipClassification(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (!keys.length || keys.some((key) => !["phase", "subPhase", "outcome"].includes(key))) return null;
  const { phase, subPhase, outcome } = value;
  if (Object.hasOwn(value, "phase") && (!Object.hasOwn(value, "subPhase") ||
    (phase !== "" && !videoAnalysisPhases.includes(phase)))) return null;
  if (Object.hasOwn(value, "subPhase") && subPhase !== "" &&
    (!Object.hasOwn(value, "phase") || !clipEditorSubPhases(phase).includes(subPhase))) return null;
  if (Object.hasOwn(value, "outcome") && outcome !== "" && !videoAnalysisOutcomes.includes(outcome)) return null;
  return { ...value };
}

export function idpClipClassification(clip = {}) {
  return { ...clipEditorClassification(clip), outcome: clip.outcome || "", ...clip.idpClassification };
}
