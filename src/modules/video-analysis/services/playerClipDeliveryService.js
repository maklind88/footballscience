import { playerEntries } from "./clipLibraryService.js";
import { cancelLocalMediaExport, playerClipExportPreset, renderLocalMediaExport } from "./localMediaExportService.js";
import { publishLocalMediaExport } from "./localPortableMediaService.js";
import { getLocalVideoFile } from "./localVideoBridgeService.js";
import { manifestSha256 } from "./mediaProductionService.js";
import { drawingVersion, playerDrawingExport } from "./playerDrawingExport.js";

const minimumDuration = 1_000;
const maximumDuration = 120_000;
const transferTimeoutMs = 180_000;
const verificationTimeoutMs = 8_000;
const verificationRetryDelaysMs = [400, 1200];
const retryableVerificationStatuses = new Set([425, 502, 503, 504]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const maximumUnitClipPlayers = 28;
export const maximumCoachMessageLength = 1000;

function isSavedPlayerClip(clip) {
  return [clip?.id, clip?.matchId, clip?.videoId].every((value) => uuid.test(value));
}

export function playerClipRecipients(clip = {}, roster = []) {
  if (!isSavedPlayerClip(clip)) return [];
  const tagged = new Set(playerEntries(clip).map(({ id }) => id));
  return (Array.isArray(roster) ? roster : []).filter(({ id, name }) => id && name && tagged.has(id));
}

export function playerUnitClipRecipients(clip, roster = []) {
  if (!isSavedPlayerClip(clip)) return [];
  return (Array.isArray(roster) ? roster : []).filter(({ id, name, eligibleForUnit }) => id && name && eligibleForUnit === true);
}

export function playerClipDeliveryRange(clip = {}, sourceDurationMs) {
  const durationMs = Math.floor(Number(sourceDurationMs));
  const startMs = Number(clip.startMs ?? clip.start_ms ?? NaN);
  const endMs = Number(clip.endMs ?? clip.end_ms ?? NaN);
  if (!Number.isSafeInteger(durationMs) || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs)
    || startMs < 0 || endMs > durationMs || endMs - startMs < minimumDuration || endMs - startMs > maximumDuration) return null;
  return { startMs, endMs };
}

export function playerClipDeliveryTitle(clip) {
  if (clip.eventType === "training") return "Training clip";
  if (clip.eventType === "match" || clip.eventType === "game") return "Match clip";
  return "Video clip";
}

export function canRenderPlayerClip(videoRef) {
  return Boolean(videoRef && getLocalVideoFile(videoRef));
}

export function playerClipSourceId(state, clip, videoRef) {
  const match = state.library?.matches?.find((item) => item.id === clip.matchId);
  const candidates = [state.source, match?.latest_source || match?.latestSource];
  const source = candidates.find((item) => uuid.test(item?.id) &&
    (item.match_id || item.matchId) === clip.matchId &&
    (item.video_id || item.videoId) === clip.videoId &&
    (item.local_video_identifier || item.localVideoIdentifier) === videoRef?.localVideoIdentifier);
  return source?.id || "";
}

async function prepareExcerpt({ manifest, drawing, videoRef, win, onStage, render }) {
  let exportJob;
  onStage("Connecting to the local video app…");
  try {
    return await render({
      manifest, videoRef, win, signal: AbortSignal.timeout(transferTimeoutMs),
      ...(drawing ? { overlaySpec: drawing.overlaySpec } : {}),
      onQueued(job) {
        exportJob = job;
        onStage("Waiting to cut the clip…");
      },
      onProgress({ stage, ratio }) {
        if (stage === "preparing-source" || stage === "receiving") {
          onStage("Preparing the original video on this computer…");
        } else if (stage === "queued" || stage === "waiting-to-render") {
          onStage("Waiting to cut the clip…");
        } else if (stage === "rendering" || stage === "processing" || stage === "checksumming") {
          onStage(progressLabel("Cutting clip", ratio));
        }
      },
    });
  } catch (error) {
    if (exportJob) await cancelLocalMediaExport(exportJob, win).catch(() => {});
    throw error;
  }
}

function progressLabel(action, ratio) {
  const percentage = Math.min(99, Math.floor(Number(ratio) * 20) * 5);
  return percentage > 0 ? `${action}… ${percentage}%` : `${action}…`;
}

async function registerExcerpt({ repository, clip, sourceId, manifest, rendered, onStage }) {
  onStage("Registering the finished clip…");
  const saved = await repository.saveExportManifest({
    matchId: clip.matchId,
    videoId: clip.videoId,
    sourceId,
    clipId: clip.id,
    title: manifest.title,
    startMs: manifest.range.startMs,
    endMs: manifest.range.endMs,
    preset: manifest.preset,
    manifestSha256: rendered.manifestSha256,
    outputSha256: rendered.sha256,
    outputSizeBytes: rendered.sizeBytes,
    renderedAt: new Date().toISOString(),
    layerSummary: manifest.analysis,
  });
  const exportManifestId = saved.exportManifest?.id;
  if (!exportManifestId) throw new Error("The finished clip could not be registered.");
  return exportManifestId;
}

async function reserveExcerpt({ repository, clip, recipientIds, unit, manifest, coachMessage, delivery, onStage }) {
  onStage("Preparing private storage…");
  return repository.reservePortableMedia({
    delivery: "player-clip",
    ...(unit ? { shareMode: "unit" } : {}),
    ...(coachMessage ? { coachMessage } : {}),
    matchId: clip.matchId,
    clipId: clip.id,
    exportManifestId: delivery.exportManifestId,
    title: manifest.title,
    fileName: delivery.rendered.fileName,
    sizeBytes: delivery.rendered.sizeBytes,
    sha256: delivery.rendered.sha256,
    sourceManifestSha256: delivery.rendered.manifestSha256,
    // The range index describes the finished file, not the source export request.
    ...(delivery.rendered.adaptive ? { adaptive: delivery.rendered.adaptive } : {}),
    manifest,
    shareTargets: recipientIds.map((targetId) => ({ targetType: "player", targetId, accessLevel: "view" })),
  });
}

function confirmDelivery(response, clipId, assetId, { unit, targetCount }) {
  const { asset } = response || {};
  const countMatches = targetCount == null
    ? Number.isSafeInteger(asset?.targetCount) && asset.targetCount >= 1 && asset.targetCount <= maximumUnitClipPlayers
    : asset?.targetCount === targetCount;
  if (!assetId || asset?.id !== assetId || asset.status !== "ready" || asset.clipId !== clipId
    || asset.manifest?.delivery !== "player-clip" || asset.visibility !== "targets"
    || !countMatches || unit !== (asset.manifest.shareMode === "unit")) {
    throw new Error("The clip share could not be confirmed. Try again.");
  }
  return response;
}

export async function recoverPlayerClipDelivery({ clipId, recipientId, delivery, repository, onStage, targetCount }) {
  if (delivery?.clipId !== clipId || delivery.recipientId !== recipientId || !delivery.assetId
    || !["ready", "uploading"].includes(delivery.status)) return null;
  const unit = delivery.shareMode === "unit";
  if (unit && targetCount != null && delivery.targetCount !== targetCount) return null;
  onStage?.("Checking the previous share…");
  try {
    const result = await repository.resumePlayerClipDelivery(
      { clipId, recipientId, assetId: delivery.assetId }, { signal: AbortSignal.timeout(verificationTimeoutMs) },
    );
    return confirmDelivery(result, clipId, delivery.assetId, { unit, targetCount: unit ? targetCount : 1 });
  } catch (error) {
    if ([410, 425].includes(error?.status)) return null;
    throw error;
  }
}

async function finishDelivery(repository, delivery, assetId, clipId, confirmation, onStage, retryDelays = []) {
  onStage("Verifying the share…");
  for (let attemptIndex = 0; ; attemptIndex++) {
    try {
      const result = await repository.completePortableMedia(assetId, { signal: AbortSignal.timeout(verificationTimeoutMs) });
      return confirmDelivery(result, clipId, assetId, confirmation);
    } catch (error) {
      if ([404, 409, 410].includes(error?.status)) {
        delivery.reservation = null;
        delivery.uploadAttempted = false;
        delivery.uploadJob = null;
      }
      const delay = retryDelays[attemptIndex];
      const transient = retryableVerificationStatuses.has(error?.status) || error instanceof TypeError || error?.name === "TimeoutError";
      if (delay === undefined || !transient) throw error;
      await new Promise((resolve) => { setTimeout(resolve, delay); });
    }
  }
}

export async function sharePlayerClip({
  clip, title, range, recipientId, unitRecipientIds, coachMessage = "", videoRef, sourceId, win, repository, onStage, onReserved,
  attempt = {}, render = renderLocalMediaExport, publish = publishLocalMediaExport,
}) {
  const recipientIds = unitRecipientIds ? [...new Set(unitRecipientIds)].sort() : [recipientId];
  const unit = Boolean(unitRecipientIds);
  if (unit && (!recipientIds.length || recipientIds.length > maximumUnitClipPlayers
    || recipientIds.length !== unitRecipientIds.length)) {
    throw new Error(`Choose 1 to ${maximumUnitClipPlayers} distinct squad players.`);
  }
  const confirmation = { unit, targetCount: recipientIds.length };
  const message = coachMessage.replace(/\r\n?/g, "\n").trim();
  if (message.length > maximumCoachMessageLength) throw new Error(`Keep the message within ${maximumCoachMessageLength} characters.`);
  // Keep one-player squad exports distinct from tagged-player exports with the same message.
  const messageKey = unit && recipientIds.length === 1 ? { recipientIds, message, shareMode: "unit" } : { recipientIds, message };
  const exportId = message
    ? `player-clip-message-${await manifestSha256(messageKey, win?.crypto)}`
    : unit ? `player-clip-unit-${await manifestSha256(recipientIds, win?.crypto)}` : `player-clip-${recipientId}`;
  const drawing = playerDrawingExport(clip, range, videoRef.localVideoIdentifier);
  const drawingSha256 = await drawingVersion(drawing, win?.crypto);
  const manifest = {
    schema: "football-science-analysis-export-v1",
    exportId,
    title,
    range: drawing ? { ...range, drawingPauseMs: drawing.pauseMs, drawingSha256 } : range,
    preset: playerClipExportPreset,
    source: {
      matchId: clip.matchId, videoId: clip.videoId, sourceId,
      localVideoIdentifier: videoRef.localVideoIdentifier,
    },
    analysis: drawing ? { clipId: clip.id, compositeMode: "burn-in", drawingLayerCount: drawing.overlaySpec.primitives.length,
      compositePrimitiveCount: drawing.overlaySpec.primitives.length } : { clipId: clip.id, compositeMode: "source-only" },
  };
  const key = JSON.stringify(manifest);
  const delivery = attempt.current?.key === key ? attempt.current : { key };
  attempt.current = delivery;
  delivery.rendered ||= await prepareExcerpt({ manifest, drawing, videoRef, win, onStage, render });
  if (delivery.rendered.sizeBytes > 32 * 1024 * 1024) {
    attempt.current = null;
    throw new Error("The clip exceeds 32 MB. Choose a shorter interval and try again.");
  }
  delivery.exportManifestId ||= await registerExcerpt({
    repository, clip, sourceId, manifest, rendered: delivery.rendered, onStage,
  });
  delivery.reservation ||= await reserveExcerpt({ repository, clip, recipientIds, unit, manifest, coachMessage: message, delivery, onStage });
  const { asset, upload } = delivery.reservation;
  if (asset?.status === "ready" && !upload) return confirmDelivery(delivery.reservation, clip.id, asset.id, confirmation);
  const assetId = asset?.id || upload?.assetId;
  if (!assetId || !upload) {
    delivery.reservation = null;
    throw new Error("Could not prepare private clip storage.");
  }
  onReserved?.({ assetId, clipId: clip.id, status: "uploading", recipientIds, ...(unit ? { shareMode: "unit" } : {}) });

  if (delivery.uploadAttempted) {
    try {
      return await finishDelivery(repository, delivery, assetId, clip.id, confirmation, onStage);
    } catch (error) {
      if (error?.status !== 425) throw error;
    }
  }

  onStage("Uploading the short clip…");
  delivery.uploadAttempted = true;
  try {
    await publish(delivery.rendered, upload, {
      win, job: delivery.uploadJob, signal: AbortSignal.timeout(transferTimeoutMs),
      onQueued: (job) => { delivery.uploadJob = job; },
      onProgress: ({ ratio }) => onStage(progressLabel("Uploading the short clip", ratio)),
    });
    delivery.uploadJob = null;
  } catch (error) {
    if (error?.localPublishJobEnded) delivery.uploadJob = null;
    if (error?.localExportUnavailable) {
      attempt.current = null;
      throw new Error("The local clip export expired. Try again to cut it from the original video.");
    }
    throw error;
  }
  return finishDelivery(repository, delivery, assetId, clip.id, confirmation, onStage, verificationRetryDelaysMs);
}
