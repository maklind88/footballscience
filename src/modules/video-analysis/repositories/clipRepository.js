import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createClipRepository(context = {}) {
  const requestJson = createVideoRequest("Clip", context.getAuthToken);
  const requestImport = createVideoRequest("Import", context.getAuthToken, { includeStatus: true });
  const withCollaboration = (payload = {}) => ({
    ...payload,
    ...(context.getCollaborationContext?.() || {}),
  });
  const post = (clip, autoPhase, retryViewer = "") => {
    const action = autoPhase ? "save-tag" : "save-clip";
    return requestJson(buildVideoAnalysisApiUrl(action), {
      method: "POST", body: JSON.stringify({ action, clip: withCollaboration({ ...clip, ...(retryViewer ? { retryViewer } : {}) }) }),
    });
  };
  return {
    list(filters = {}, { signal } = {}) {
      return requestJson(buildVideoAnalysisApiUrl("clips", filters), { method: "GET", signal });
    },
    listSavedSearches(limit = 40) {
      return requestJson(buildVideoAnalysisApiUrl("saved-searches", { limit }), { method: "GET" });
    },
    saveTrainingSetup(payload) {
      const action = "save-training-setup";
      return requestJson(buildVideoAnalysisApiUrl(action), {
        method: "POST", body: JSON.stringify({ ...payload, action }),
      });
    },
    saveSearch(search = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-search"),
        { method: "POST", body: JSON.stringify({ action: "save-search", search }) }
      );
    },
    save(clip = {}, { autoPhase = false } = {}) {
      if (!clip.id && context.prepareNewTag) clip = context.prepareNewTag(clip);
      return context.recovery ? context.recovery.send(clip, autoPhase, draft => post(draft, autoPhase)) : post(clip, autoPhase);
    },
    importEvents(events, viewerId) {
      const clips = events.map(clip => withCollaboration(context.prepareNewTag ? context.prepareNewTag(clip) : clip));
      const action = "import-events";
      return requestImport(buildVideoAnalysisApiUrl(action), {
        method: "POST", body: JSON.stringify({ action, viewerId, clips }),
      });
    },
    retryTag({ clip, autoPhase }, viewerId) {
      return post(clip, autoPhase, viewerId);
    },
    trim(clip = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("trim-clip"),
        { method: "PATCH", body: JSON.stringify({ action: "trim-clip", clip: withCollaboration(clip) }) }
      );
    },
    share(id, visibility = "team") {
      return requestJson(
        buildVideoAnalysisApiUrl("share-clip"),
        { method: "PATCH", body: JSON.stringify({ action: "share-clip", clip: withCollaboration({ id, visibility }) }) }
      );
    },
    archive(id, expectedRevision) {
      return requestJson(
        buildVideoAnalysisApiUrl("archive-clip"),
        { method: "PATCH", body: JSON.stringify({ action: "archive-clip", ...withCollaboration({ id, expectedRevision }) }) }
      );
    },
    archiveMany(ids = []) {
      return requestJson(
        buildVideoAnalysisApiUrl("archive-clips"),
        { method: "PATCH", body: JSON.stringify({ action: "archive-clips", ...withCollaboration({ ids }) }) }
      );
    },
    restoreMany(ids = []) {
      return requestJson(
        buildVideoAnalysisApiUrl("restore-clips"),
        { method: "PATCH", body: JSON.stringify({ action: "restore-clips", ...withCollaboration({ ids }) }) }
      );
    },
  };
}
