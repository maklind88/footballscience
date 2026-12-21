import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createTrackingRepository(context = {}) {
  const requestJson = createVideoRequest("Tracking", context.getAuthToken, { includeStatus: true });
  return {
    getWorkspace(clipId = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("tracking-workspace", { clipId }),
        { method: "GET" },
      );
    },
    saveObjectTrack(objectTrack = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-object-track"),
        { method: "POST", body: JSON.stringify({ action: "save-object-track", objectTrack }) },
      );
    },
    saveCorrection(correction = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-track-correction"),
        { method: "POST", body: JSON.stringify({ action: "save-track-correction", correction }) },
      );
    },
    saveDynamicGraphic(dynamicGraphic = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-dynamic-graphic"),
        { method: "POST", body: JSON.stringify({ action: "save-dynamic-graphic", dynamicGraphic }) },
      );
    },
  };
}
