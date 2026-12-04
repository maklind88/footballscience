import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";

async function requestJson(url, options = {}, getAuthToken = () => "") {
  const headers = { "Content-Type": "application/json" };
  const token = await getAuthToken?.();
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  options.signal?.throwIfAborted();
  if (!response.ok || payload?.ok === false) {
    const error = new Error(payload?.reason || `Media production request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

export function createMediaProductionRepository(context = {}) {
  const getAuthToken = context.getAuthToken || (() => "");
  return {
    workspace(matchId = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("media-workspace", { matchId }),
        { method: "GET" },
        getAuthToken,
      );
    },
    saveAngle(angle = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-media-angle"),
        { method: "POST", body: JSON.stringify({ action: "save-media-angle", angle }) },
        getAuthToken,
      );
    },
    saveExportManifest(exportManifest = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-export-manifest"),
        { method: "POST", body: JSON.stringify({ action: "save-export-manifest", exportManifest }) },
        getAuthToken,
      );
    },
    portableMedia(matchId = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("portable-media", { matchId }),
        { method: "GET" },
        getAuthToken,
      );
    },
    reservePortableMedia(portableMedia = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("reserve-portable-media"),
        { method: "POST", body: JSON.stringify({ action: "reserve-portable-media", portableMedia }) },
        getAuthToken,
      );
    },
    completePortableMedia(assetId = "", { signal } = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("complete-portable-media"),
        { method: "POST", body: JSON.stringify({ action: "complete-portable-media", assetId }), signal },
        getAuthToken,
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
          getAuthToken,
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
        getAuthToken,
      );
    },
    openPortableMedia(assetId = "", download = false) {
      return requestJson(
        buildVideoAnalysisApiUrl("open-portable-media"),
        { method: "POST", body: JSON.stringify({ action: "open-portable-media", assetId, download }) },
        getAuthToken,
      );
    },
    revokePortableMedia(assetId = "") {
      return requestJson(
        buildVideoAnalysisApiUrl("revoke-portable-media"),
        { method: "POST", body: JSON.stringify({ action: "revoke-portable-media", assetId }) },
        getAuthToken,
      );
    },
  };
}
