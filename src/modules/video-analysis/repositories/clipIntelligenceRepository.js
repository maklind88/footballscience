import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createClipIntelligenceRepository(context = {}) {
  const requestJson = createVideoRequest("Clip intelligence", context.getAuthToken);
  return {
    listFacts(filters = {}) {
      return requestJson(buildVideoAnalysisApiUrl("analysis-facts", filters), { method: "GET" });
    },
  };
}
