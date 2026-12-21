import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createPlaylistRepository(context = {}) {
  const requestJson = createVideoRequest("Review", context.getAuthToken);
  return {
    saveReviewList(items = []) {
      return Promise.resolve({ items });
    },
    saveReviewSession(reviewSession = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-review-session"),
        { method: "POST", body: JSON.stringify({ action: "save-review-session", reviewSession }) }
      );
    },
  };
}
