import { getLocalVideoFile } from "./localVideoBridgeService.js";
import { buildLocalVideoHandleIdentity } from "./localVideoSessionService.js";
import { recoverPlayerClipDelivery } from "./playerClipDeliveryService.js";
import { playlistDeliveryBatch } from "./playlistDeliveryService.js";

const accessError = "Team access or player selection changed. Reopen sharing.";

export function playerShareScope(getContext, getState) {
  const identity = () => {
    const context = getContext();
    const { userId, organizationId, teamId } = buildLocalVideoHandleIdentity({}, context);
    return JSON.stringify([userId, organizationId, teamId, context.team?.id]);
  };
  const original = identity();
  let revoked = false;
  return () => {
    if (identity() !== original || !getState().canEdit || getContext().canEdit?.() === false) revoked = true;
    return !revoked;
  };
}

// A share outlives the current editor, angle and object URL. Keep the original File
// by reference, not the video element or an in-memory copy of the movie.
function snapshot({ clip, range, videoRef, unitRecipientIds, ...rest }) {
  const file = getLocalVideoFile(videoRef);
  if (!file) throw new Error("Reconnect the original video before sharing.");
  return {
    ...rest, clip: structuredClone(clip), range: { ...range },
    videoRef: { ...videoRef, file },
    unitRecipientIds: unitRecipientIds?.slice(),
  };
}

export function createPlayerShareJob({
  plan, selection, win, repository, current, getState, previous, playlist = false,
}) {
  const ids = selection.map(player => player.id);
  const names = selection.map(player => player.name).join(", ");
  const unit = Boolean(plan[0].unitRecipientIds);
  const items = previous ? [] : plan.map(snapshot);
  const clipId = plan[0].clip.id;
  const targetCount = ids.length;
  const key = JSON.stringify([playlist, plan.map(({ clip }) => clip.id), [...ids].sort()]);
  const canSend = () => current() && ids.every(id => getState().players.some(
    player => player.id === id && (!unit || player.eligibleForUnit === true),
  ));
  function check() {
    if (!canSend()) throw new Error(accessError);
  }
  // Includes verification retries that can occur after an async export or upload.
  const guarded = {};
  for (const method of ["saveExportManifest", "reservePortableMedia", "completePortableMedia", "resumePlayerClipDelivery"]) {
    guarded[method] = (...args) => {
      check();
      return repository[method](...args);
    };
  }
  let progress;
  const batch = playlistDeliveryBatch(items, {
    win, repository: guarded, canSend,
    onProgress(index, total, stage) {
      check();
      progress(playlist ? `${index}/${total} · ${stage}` : stage);
    },
  });
  return {
    key, current, canSend, names,
    pause: playlist && items.length > 1 ? () => batch.pause() : null,
    get confirmed() { return batch.confirmed; },
    total: plan.length,
    async send(onProgress) {
      check();
      progress = onProgress;
      if (previous) {
        const recovered = await recoverPlayerClipDelivery({
          clipId, recipientId: ids[0], delivery: previous, repository: guarded, onStage: progress, targetCount,
        });
        if (!recovered) {
          throw Object.assign(new Error("Previous upload unavailable."), { reviewRequired: true });
        }
      } else {
        await batch.send();
        if (batch.confirmed !== items.length) return "";
      }
      return playlist ? `Shared ${items.length} of ${items.length} clips.`
        : `Delivered to ${targetCount > 2 ? targetCount + " players" : names}.`;
    },
  };
}
