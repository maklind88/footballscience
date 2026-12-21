import { restoreTrackingPreannotationReviewDecisions } from "./trackingPreannotationReviewDraftController.js";
import {
  createTrackingPreannotationReviewBatch,
} from "../services/trackingPreannotationReviewPriorityService.js";

export function restoreReviewSession({ latestItem, imported, entries, identity, restored }) {
  const { scope } = restored;
  let restoredDraft = restored.draft;
  let draftError = restored.error;
  const savedTracks = (latestItem.objectTracks || []).filter((track) => (
    track.metadata?.preannotationWorkspaceSha256 === imported.workspaceSha256
    && track.metadata?.preannotationCaseId === imported.caseId
    && track.metadata?.preannotationReviewState === "saved-review"
  ));
  const savedSuggestionIds = new Set(savedTracks.map((track) => track.metadata?.preannotationSuggestionId));
  const existingSavedIds = new Set(entries.filter((entry) => (
    savedTracks.some((track) => track.id === entry.track.id)
    || savedSuggestionIds.has(entry.track.metadata?.preannotationSuggestionId)
  )).map((entry) => entry.track.id));
  let decisionRestore;
  try {
    decisionRestore = restoreTrackingPreannotationReviewDecisions(entries, existingSavedIds, restoredDraft);
  } catch (error) {
    restoredDraft = null;
    decisionRestore = restoreTrackingPreannotationReviewDecisions(entries, existingSavedIds, null);
    draftError = error?.message || "Saved review progress could not be matched to this workspace.";
  }
  const batch = createTrackingPreannotationReviewBatch(entries, decisionRestore.decisions);
  const session = {
    ...identity,
    scope,
    campaign: imported.campaign || null,
    entries,
    decisions: decisionRestore.decisions,
    history: decisionRestore.history,
    ...batch,
    currentId: "",
    draftRevision: 0,
  };
  return { session, restoredDraft, draftError, restoredDecisionCount: decisionRestore.restoredDecisionCount };
}
