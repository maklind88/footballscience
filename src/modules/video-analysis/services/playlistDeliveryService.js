import {
  canRenderPlayerClip, maximumUnitClipPlayers, playerClipDeliveryRange, playerUnitClipRecipients, sharePlayerClip,
} from "./playerClipDeliveryService.js";
import { playerDrawingExport } from "./playerDrawingExport.js";

export const sourceKey = clip => JSON.stringify([clip.matchId, clip.videoId, clip.videoSourceIdentifier]);

export function playlistDeliverySources(items, roster) {
  const videos = new Map();
  for (const [index, { clip, edits }] of items.entries()) {
    const label = `Clip ${index + 1}`;
    if (!playerUnitClipRecipients(clip, roster).length) throw new Error(`${label} is unavailable for player sharing.`);
    if ((edits?.startMs ?? clip.startMs) !== clip.startMs || (edits?.endMs ?? clip.endMs) !== clip.endMs) {
      throw new Error(`${label} has custom timing. Player sharing requires the original saved clip times.`);
    }
    if (!playerClipDeliveryRange(clip, clip.endMs)) throw new Error(`${label} must be 1 to 120 seconds long.`);
    const key = sourceKey(clip);
    if (!videos.has(key) || videos.get(key).endMs < clip.endMs) videos.set(key, clip);
  }
  return videos;
}

export function preparePlaylistDelivery({ title, items }, sources, selection, message) {
  const ids = [...new Set(selection.map(player => player.id))];
  if (!items.length || !ids.length || ids.length !== selection.length || ids.length > maximumUnitClipPlayers) {
    throw new Error(`Choose 1 to ${maximumUnitClipPlayers} players.`);
  }
  return items.map(({ clip, edits }, index) => {
    const source = sources.get(sourceKey(clip));
    const range = playerClipDeliveryRange(clip, source?.sourceDurationMs);
    if (!source?.sourceId || !canRenderPlayerClip(source.videoRef) || !range
      || (clip.videoSourceIdentifier && source.videoRef.localVideoIdentifier !== clip.videoSourceIdentifier)) {
      throw new Error(`Check the original video and timing for clip ${index + 1}.`);
    }
    const version = edits?.drawings?.length ? { ...clip, playlistEdits: { drawings: edits.drawings } } : clip;
    const drawing = playerDrawingExport(version, range, source.videoRef.localVideoIdentifier);
    return {
      clip: version, range, sourceId: source.sourceId, videoRef: source.videoRef,
      ...(drawing ? { pauseMs: drawing.pauseMs } : {}),
      title: `${index + 1}/${items.length} · ${title}`.slice(0, 120), coachMessage: message,
      recipientId: ids[0], unitRecipientIds: ids,
    };
  });
}

// Retain the current reservation for a retry, never start again from clip one.
export function playlistDeliveryBatch(plan, { win, repository, canSend, onProgress }, deliver = sharePlayerClip) {
  let confirmed = 0;
  let attempt = {};
  let busy = false;
  let paused = false;
  return {
    get confirmed() { return confirmed; },
    pause() { paused = true; },
    async send() {
      if (busy) return;
      busy = true;
      paused = false;
      try {
        while (!paused && confirmed < plan.length) {
          const item = plan[confirmed];
          if (!canSend(item.unitRecipientIds)) throw new Error("Team access or player selection changed. Reopen sharing.");
          const onStage = stage => onProgress(confirmed + 1, plan.length, stage);
          await deliver({ ...item, win, repository, onStage, attempt });
          confirmed++;
          attempt = {};
        }
      } finally { busy = false; }
    },
  };
}
