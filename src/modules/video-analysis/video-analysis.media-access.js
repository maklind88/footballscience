import {
  isPreparedPlaybackUrl, buildLocalVideoHandleIdentity, persistLocalVideoHandle,
} from "./services/localVideoSessionService.js";

export function isAbortError(error) {
  return error?.name === "AbortError";
}

function isLocalStaticHost(context = {}) {
  const host = String((context.win || window).location?.hostname || "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
}

export function shouldLoadMetadata(context = {}, state = {}) {
  if (context.allowVideoAnalysisMetadataLoad) return true;
  if (state.match?.id || state.video?.id) return true;
  return !isLocalStaticHost(context);
}

export function shouldPreservePlaybackPreparation(state = {}) {
  return Boolean(
    state.playbackPreparation?.active
    || state.status === "preparing-playback"
    || state.bridgeFallbackRecommended
    || state.localFileStatus === "browser-unplayable"
    || state.localFileStatus === "bridge-not-running"
    || String(state.error || "").startsWith("Local video bridge")
  );
}

export function canPreparePlayableCopy(state = {}) {
  const compatibility = state.videoRef?.playbackCompatibility || {};
  return Boolean(
    state.videoRef?.objectUrl
    && !isPreparedPlaybackUrl(state.videoRef.objectUrl)
    && (
      state.bridgeFallbackRecommended
      || state.error
      || compatibility.warning
      || compatibility.status === "unsupported"
      || compatibility.status === "uncertain"
    )
  );
}

export function hasVideoAnalysisMetadata(state = {}) {
  return Boolean(state.match?.id && state.video?.id);
}

function localVideoSourcePayloadFromReference(reference = {}, state = {}) {
  const pendingSchedule = state.pendingScheduleLink || {};
  const activeMatch = state.match || {};
  return {
    displayName: reference.displayName,
    localVideoIdentifier: reference.localVideoIdentifier,
    fileSizeBytes: reference.fileSizeBytes,
    durationMs: reference.durationMs,
    matchId: activeMatch.id || "",
    matchTitle: activeMatch.title || pendingSchedule.title || reference.displayName,
    matchDate: activeMatch.match_date || activeMatch.matchDate || pendingSchedule.matchDate || "",
    eventType: activeMatch.event_type || activeMatch.eventType || pendingSchedule.eventType || "",
    scheduleEventId: activeMatch.schedule_event_id || activeMatch.scheduleEventId || pendingSchedule.scheduleEventId || "",
    scheduleDayKey: activeMatch.schedule_day_key || activeMatch.scheduleDayKey || pendingSchedule.scheduleDayKey || pendingSchedule.matchDate || "",
    opponent: activeMatch.opponent || pendingSchedule.opponent || "",
  };
}

export async function ensureMetadataForRestoredReference(run, context = {}, reference = {}, record = {}) {
  const state = run.store.getState();
  if (hasVideoAnalysisMetadata(state) || !reference?.localVideoIdentifier) return {};
  let payload = null;
  try {
    payload = await run.videos.createLocalVideoSource(localVideoSourcePayloadFromReference(reference, state));
  } catch {
    return {};
  }
  const fallbackMatch = payload.video?.match_id
    ? { ...(state.match || {}), id: payload.video.match_id, title: state.match?.title || reference.displayName }
    : state.match;
  const identity = buildLocalVideoHandleIdentity(state, context, {
    match: payload.match || fallbackMatch,
    video: payload.video,
    source: payload.source,
    reference,
  });
  if (record?.handle) {
    try {
      await persistLocalVideoHandle({
        state,
        context,
        handle: record.handle,
        reference,
        payload: { match: payload.match || fallbackMatch, video: payload.video, source: payload.source },
      });
    } catch {
      // Playback restore should not fail just because IndexedDB cannot backfill the richer identity.
    }
  }
  return {
    match: payload.match || fallbackMatch,
    video: payload.video || state.video,
    source: payload.source || state.source,
    pendingScheduleLink: null,
    localFileHandleIdentity: identity,
  };
}
