import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";

async function requestJson(url, options = {}, getAuthToken = () => "") {
  const headers = { "Content-Type": "application/json" };
  const token = await getAuthToken?.();
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.reason || `Clip request failed (${response.status}).`);
  }
  return payload;
}

export function createClipRepository(context = {}) {
  const getAuthToken = context.getAuthToken || (() => "");
  const withCollaboration = (payload = {}) => ({
    ...payload,
    ...(context.getCollaborationContext?.() || {}),
  });
  const post = (clip, autoPhase, retryViewer = "") => {
    const action = autoPhase ? "save-tag" : "save-clip";
    return requestJson(buildVideoAnalysisApiUrl(action), {
      method: "POST", body: JSON.stringify({ action, clip: withCollaboration({ ...clip, ...(retryViewer ? { retryViewer } : {}) }) }),
    }, getAuthToken);
  };
  return {
    list(filters = {}, { signal } = {}) {
      return requestJson(buildVideoAnalysisApiUrl("clips", filters), { method: "GET", signal }, getAuthToken);
    },
    listSavedSearches(limit = 40) {
      return requestJson(buildVideoAnalysisApiUrl("saved-searches", { limit }), { method: "GET" }, getAuthToken);
    },
    saveTrainingSetup(payload) {
      const action = "save-training-setup";
      return requestJson(buildVideoAnalysisApiUrl(action), {
        method: "POST", body: JSON.stringify({ ...payload, action }),
      }, getAuthToken);
    },
    saveSearch(search = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-search"),
        { method: "POST", body: JSON.stringify({ action: "save-search", search }) },
        getAuthToken
      );
    },
    save(clip = {}, { autoPhase = false } = {}) {
      if (!clip.id && context.prepareNewTag) clip = context.prepareNewTag(clip);
      return context.recovery ? context.recovery.send(clip, autoPhase, draft => post(draft, autoPhase)) : post(clip, autoPhase);
    },
    retryTag({ clip, autoPhase }, viewerId) {
      return post(clip, autoPhase, viewerId);
    },
    trim(clip = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("trim-clip"),
        { method: "PATCH", body: JSON.stringify({ action: "trim-clip", clip: withCollaboration(clip) }) },
        getAuthToken
      );
    },
    share(id, visibility = "team") {
      return requestJson(
        buildVideoAnalysisApiUrl("share-clip"),
        { method: "PATCH", body: JSON.stringify({ action: "share-clip", clip: withCollaboration({ id, visibility }) }) },
        getAuthToken
      );
    },
    archive(id) {
      return requestJson(
        buildVideoAnalysisApiUrl("archive-clip"),
        { method: "PATCH", body: JSON.stringify({ action: "archive-clip", ...withCollaboration({ id }) }) },
        getAuthToken
      );
    },
    archiveMany(ids = []) {
      return requestJson(
        buildVideoAnalysisApiUrl("archive-clips"),
        { method: "PATCH", body: JSON.stringify({ action: "archive-clips", ...withCollaboration({ ids }) }) },
        getAuthToken
      );
    },
    restoreMany(ids = []) {
      return requestJson(
        buildVideoAnalysisApiUrl("restore-clips"),
        { method: "PATCH", body: JSON.stringify({ action: "restore-clips", ...withCollaboration({ ids }) }) },
        getAuthToken
      );
    },
  };
}
