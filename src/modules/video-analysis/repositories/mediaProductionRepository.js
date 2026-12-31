import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createMediaProductionRepository(context = {}) {
  const requestJson = createVideoRequest("Media production", context.getAuthToken, { includeStatus: true, checkAbort: true });
  return {
    workspace(matchId = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("media-workspace", { matchId }),
        { method: "GET" },
      );
    },
    saveAngle(angle = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-media-angle"),
        { method: "POST", body: JSON.stringify({ action: "save-media-angle", angle }) },
      );
    },
    saveExportManifest(exportManifest = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-export-manifest"),
        { method: "POST", body: JSON.stringify({ action: "save-export-manifest", exportManifest }) },
      );
    },
    portableMedia(matchId = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("portable-media", { matchId }),
        { method: "GET" },
      );
    },
    reservePortableMedia(portableMedia = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("reserve-portable-media"),
        { method: "POST", body: JSON.stringify({ action: "reserve-portable-media", portableMedia }) },
      );
    },
    completePortableMedia(assetId = "", { signal } = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("complete-portable-media"),
        { method: "POST", body: JSON.stringify({ action: "complete-portable-media", assetId }), signal },
      );
    },
    async playerClipDeliveryStatuses(clipIds, recipientId, { signal, unitPlayerIds, includeTeamShared = false } = {}) {
      const ids = [...new Set(clipIds)];
      const deliveries = [];
      for (let offset = 0; offset < ids.length; offset += 40) {
        const payload = await requestJson(
          buildVideoAnalysisApiUrl("player-clip-delivery-status", {
            clipIds: ids.slice(offset, offset + 40).join(","), recipientId, unitPlayerIds: unitPlayerIds?.join(","),
            includeTeamShared: includeTeamShared ? "true" : undefined,
          }),
          { method: "GET", signal },
        );
        if (!Array.isArray(payload.deliveries)) throw new Error("Clip delivery status is unavailable.");
        deliveries.push(...payload.deliveries);
      }
      return { deliveries };
    },
    resumePlayerClipDelivery({ clipId, recipientId, assetId }, { signal } = {}) {
      const action = "resume-player-clip-delivery";
      return requestJson(
        buildVideoAnalysisApiUrl(action),
        { method: "POST", body: JSON.stringify({ action, clipId, recipientId, assetId }), signal },
      );
    },
    openPortableMedia(assetId = "", download = false) {
      return requestJson(
        buildVideoAnalysisApiUrl("open-portable-media"),
        { method: "POST", body: JSON.stringify({ action: "open-portable-media", assetId, download }) },
      );
    },
    setPlayerVideoArchive(assetId, recipientId, archived) {
      const action = "archive-player-video";
      return requestJson(buildVideoAnalysisApiUrl(action), {
        method: "POST", body: JSON.stringify({ action, assetId, recipientId, archived }),
      });
    },
    revokePortableMedia(assetId = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("revoke-portable-media"),
        { method: "POST", body: JSON.stringify({ action: "revoke-portable-media", assetId }) },
      );
    },
  };
}
