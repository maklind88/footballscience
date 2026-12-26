import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createPresentationRepository(context = {}) {
  const requestJson = createVideoRequest("Presentation", context.getAuthToken, { includeStatus: true });
  return {
    list(limit = 40, offset = 0) {
      return requestJson(buildVideoAnalysisApiUrl("list-presentations", { limit, offset }), { method: "GET" });
    },
    get(id = "") {
      return requestJson(buildVideoAnalysisApiUrl("get-presentation", { id }), { method: "GET" });
    },
    playlistStaff() {
      return requestJson(buildVideoAnalysisApiUrl("playlist-staff"), { method: "GET" });
    },
    playlistInbox() {
      return requestJson(buildVideoAnalysisApiUrl("playlist-inbox"), { method: "GET" });
    },
    playlistReview(id) {
      return requestJson(buildVideoAnalysisApiUrl("playlist-review", { id }), { method: "GET" });
    },
    sharePlaylist({ reference, rowId, recipientIds, requestId, includeOwnPrivate }) {
      return requestJson(buildVideoAnalysisApiUrl("share-playlist"), {
        method: "POST", body: JSON.stringify({ action: "share-playlist", reference, rowId, recipientIds, requestId, includeOwnPrivate }),
      });
    },
    listClips(filters = {}) {
      return requestJson(buildVideoAnalysisApiUrl("list-presentation-clips", filters), { method: "GET" });
    },
    save(presentation = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-presentation"),
        { method: "POST", body: JSON.stringify({ action: "save-presentation", presentation }) }
      );
    },
    addClip(clipId, destination) {
      return requestJson(buildVideoAnalysisApiUrl("add-presentation-clip"), {
        method: "POST", body: JSON.stringify({ action: "add-presentation-clip", clipId, ...destination }),
      });
    },
    archive(id = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("archive-presentation"),
        { method: "PATCH", body: JSON.stringify({ action: "archive-presentation", id }) }
      );
    },
    saveSmartCollection(smartCollection = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-smart-collection"),
        { method: "POST", body: JSON.stringify({ action: "save-smart-collection", smartCollection }) }
      );
    },
    saveDrawingLayer(drawingLayer = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-drawing-layer"),
        { method: "POST", body: JSON.stringify({ action: "save-drawing-layer", drawingLayer }) }
      );
    },
    saveShareTargets(presentationId = "", targets = []) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-share-targets"),
        { method: "POST", body: JSON.stringify({ action: "save-share-targets", presentationId, targets }) }
      );
    },
    saveSmartCollectionShareTargets(collectionId = "", targets = []) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-smart-collection-share-targets"),
        { method: "POST", body: JSON.stringify({ action: "save-smart-collection-share-targets", collectionId, targets }) }
      );
    },
  };
}
