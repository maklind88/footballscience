import { createClipReviewSources } from "../timeline/timeline.clip-source.js";
import { playerClipRecipients, playerClipSourceId, playerUnitClipRecipients } from "../services/playerClipDeliveryService.js";
import { openPlayerClipShare } from "./playerClipShareController.js";

export function openClipLibraryPlayerShare({ clip, trigger, repository, getState, getContext }) {
  const state = getState();
  if (!clip || !state.canEdit || !repository) return false;
  const recipients = playerClipRecipients(clip, state.players);
  const unitRecipients = playerUnitClipRecipients(clip, state.players);
  if (!recipients.length && !unitRecipients.length) return false;

  const sources = createClipReviewSources(trigger.ownerDocument.defaultView, getState, getContext);
  let angles = [];
  function readSource() {
    const current = getState();
    const videoRef = sources.playbackState(current, clip, true).videoRef;
    const angle = videoRef?.localVideoIdentifier && angles.find(item => item.matchId === clip.matchId && item.videoId === clip.videoId
      && item.localVideoIdentifier === videoRef.localVideoIdentifier);
    return {
      videoRef,
      sourceId: videoRef ? playerClipSourceId(current, clip, videoRef) || angle?.sourceId || "" : "",
      sourceDurationMs: clip.videoDurationMs || videoRef?.durationMs || angle?.durationMs || 0,
    };
  }

  async function resolveAngle(isCurrent) {
    const registered = clip.videoSourceIdentifier && playerClipSourceId(getState(), clip, { localVideoIdentifier: clip.videoSourceIdentifier });
    if (registered || readSource().sourceId) return;
    const result = await repository.workspace(clip.matchId).catch(() => null);
    if (isCurrent()) angles = result?.angles || [];
  }

  openPlayerClipShare({ clip, trigger, repository, recipients, unitRecipients, ...readSource(), sourceSession: {
    read: readSource,
    canReconnect: () => sources.canConnect(clip),
    async restore(isCurrent) {
      await Promise.all([sources.restore(clip, isCurrent).catch(() => {}), resolveAngle(isCurrent)]);
    },
    pick(input, isCurrent) { return sources.pick(clip, isCurrent, input); },
    connect(file, isCurrent) { return sources.connect(file, clip, isCurrent); },
    dispose: sources.dispose,
  } });
  return true;
}
