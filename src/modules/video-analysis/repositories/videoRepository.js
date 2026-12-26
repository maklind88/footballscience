import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createVideoRepository(context = {}) {
  const requestJson = createVideoRequest("Video Analysis", context.getAuthToken);
  return {
    status() {
      return requestJson(buildVideoAnalysisApiUrl("status"), { method: "GET" });
    },
    localPlaybackTicket({ device, challenge, matchId, videoId }, signal) {
      return requestJson(buildVideoAnalysisApiUrl("local-playback-ticket", { device, challenge, matchId, videoId }),
        { method: "GET", cache: "no-store", signal });
    },
    createIdpSession(date, name) {
      const action = "create-idp-session";
      return requestJson(buildVideoAnalysisApiUrl(action), {
        method: "POST",
        body: JSON.stringify({ action, date, name }),
      });
    },
    createLocalVideoSource(reference = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("create-local-video-source"),
        {
          method: "POST",
          body: JSON.stringify({ action: "create-local-video-source", ...reference }),
        }
      );
    },
    listMatches(options = {}) {
      const params = typeof options === "number" ? { limit: options } : options;
      return requestJson(buildVideoAnalysisApiUrl("matches", params), { method: "GET" });
    },
    disconnectVideoLink({ matchId, videoId }) {
      const action = "disconnect-video-link";
      return requestJson(buildVideoAnalysisApiUrl(action), {
        method: "POST",
        body: JSON.stringify({ action, matchId, videoId }),
      });
    },
    updateMatchLink(payload = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("update-match-link"),
        {
          method: "POST",
          body: JSON.stringify({ action: "update-match-link", ...payload }),
        }
      );
    },
  };
}
