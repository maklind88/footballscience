import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createSpatialRepository(context = {}) {
  const requestJson = createVideoRequest("Spatial analysis", context.getAuthToken, { includeStatus: true });
  return {
    getCalibration(videoId = "", sourceId = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("pitch-calibration", { videoId, sourceId }),
        { method: "GET" },
      );
    },
    saveCalibration(calibration = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-pitch-calibration"),
        { method: "POST", body: JSON.stringify({ action: "save-pitch-calibration", calibration }) },
      );
    },
  };
}
