import { createClipReviewSources } from "../timeline/timeline.clip-source.js";
import { playerClipRecipients, playerClipSourceId, playerUnitClipRecipients } from "../services/playerClipDeliveryService.js";
import { openPlayerClipShare } from "./playerClipShareController.js";

// Older library records may lack a duration. Probe only the verified local source.
async function originalDuration(doc, ref) {
  if (!ref?.objectUrl?.startsWith("blob:")) return 0;
  const video = doc.createElement("video");
  video.preload = "metadata";
  let timer;
  try {
    return await new Promise(resolve => {
      timer = setTimeout(() => resolve(0), 6000);
      video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? Math.floor(video.duration * 1000) : 0);
      video.onerror = () => resolve(0);
      video.src = ref.objectUrl;
    });
  } finally {
    clearTimeout(timer);
    video.onloadedmetadata = video.onerror = null;
    video.removeAttribute("src");
    video.load();
  }
}

export function openClipLibraryPlayerShare({ clip, trigger, repository, getState, getContext }) {
  const state = getState();
  if (!clip || !state.canEdit || !repository) return false;
  const recipients = playerClipRecipients(clip, state.players);
  const unitRecipients = playerUnitClipRecipients(clip, state.players);
  if (!recipients.length && !unitRecipients.length) return false;

  openPlayerClipShare({ clip, trigger, repository, recipients, unitRecipients, getState, getContext,
    ...createClipShareSource({ clip, trigger, repository, getState, getContext }) });
  return true;
}

export function createClipShareSource({ clip, trigger, repository, getState, getContext }) {
  const sources = createClipReviewSources(trigger.ownerDocument.defaultView, getState, getContext, { requireFile: true });
  let angles = [];
  function readSource() {
    const current = getState();
    const videoRef = sources.playbackState(current, clip, true).videoRef;
    const angle = videoRef?.localVideoIdentifier && angles.find(item => item.matchId === clip.matchId && item.videoId === clip.videoId
      && item.localVideoIdentifier === videoRef.localVideoIdentifier);
    return {
      videoRef,
      sourceId: videoRef ? playerClipSourceId(current, clip, videoRef) || angle?.sourceId || "" : "",
      sourceDurationMs: videoRef?.durationMs || clip.videoDurationMs || angle?.durationMs || 0,
    };
  }

  async function resolveAngle(isCurrent) {
    const registered = clip.videoSourceIdentifier && playerClipSourceId(getState(), clip, { localVideoIdentifier: clip.videoSourceIdentifier });
    if (registered || readSource().sourceId) return;
    const result = await repository.workspace(clip.matchId).catch(() => null);
    if (isCurrent()) angles = result?.angles || [];
  }

  return { ...readSource(), sourceSession: {
    async read() {
      const source = readSource();
      if (source.videoRef && source.sourceDurationMs < clip.endMs) {
        source.sourceDurationMs = await originalDuration(trigger.ownerDocument, source.videoRef);
      }
      return source;
    },
    canReconnect: () => sources.canConnect(clip),
    async restore(isCurrent) {
      await Promise.all([sources.restore(clip, isCurrent).catch(() => {}), resolveAngle(isCurrent)]);
    },
    pick(input, isCurrent) { return sources.pick(clip, isCurrent, input); },
    connect(file, isCurrent) { return sources.connect(file, clip, isCurrent); },
    dispose: sources.dispose,
  } };
}
