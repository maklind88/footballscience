import { videoAnalysisPhases } from "../constants/phases.js";
import { videoAnalysisSubPhases } from "../constants/subPhases.js";
import { phaseForSubPhase } from "../services/footballLanguageService.js";

const classificationKey = value => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
const tacticalSubPhases = [
  ...videoAnalysisSubPhases,
  ...videoAnalysisPhases.filter(phase => phaseForSubPhase(phase) === phase),
];
const phaseOrLabelKeys = new Set([
  ...videoAnalysisPhases.map(classificationKey),
  "phase", "player", "unit", "outcome", "mg principle", "mini-game principle",
]);

export function clipEditorClassification(clip = {}) {
  const storedSubPhase = String(clip.subPhase || clip.sub_phase || "").trim();
  const mappedPhase = phaseForSubPhase(storedSubPhase);
  const phase = mappedPhase || String(clip.phase || "").trim();
  const key = classificationKey(storedSubPhase);
  // Phase-only and label-only clips can store a classification marker in the sub-phase column.
  const subPhase = !mappedPhase && (phaseOrLabelKeys.has(key) || key === classificationKey(phase))
    ? "" : storedSubPhase;
  return { phase, subPhase };
}

export function clipEditorSubPhases(phase, clip) {
  const original = clipEditorClassification(clip);
  const choices = tacticalSubPhases.filter(value => phaseForSubPhase(value) === phase);
  if (original.phase === phase && original.subPhase && !choices.includes(original.subPhase)) {
    choices.push(original.subPhase);
  }
  return choices;
}

export function clipEditorClassificationIssue(clip, { phase, subPhase }) {
  if (!subPhase) return clipEditorClassification(clip).subPhase ? "Choose a sub-phase" : "";
  return clipEditorSubPhases(phase, clip).includes(subPhase) ? "" : "Choose a sub-phase for this phase";
}

export function clipEditorClassificationEdits(clip, { phase, subPhase }) {
  const original = clipEditorClassification(clip);
  if (phase === original.phase && subPhase === original.subPhase) return {};
  return { phase, subPhase: subPhase || "Phase" };
}
