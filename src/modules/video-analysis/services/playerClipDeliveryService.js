import { clipEndMs, clipStartMs, playerEntries } from "./clipLibraryService.js";
import { cancelLocalMediaExport, renderLocalMediaExport } from "./localMediaExportService.js";
import { publishLocalMediaExport } from "./localPortableMediaService.js";
import { getLocalVideoFile } from "./localVideoBridgeService.js";

const minimumDuration = 20_000;
const maximumDuration = 30_000;
const defaultDuration = 25_000;
const transferTimeoutMs = 180_000;
const verificationTimeoutMs = 8_000;
const verificationRetryDelaysMs = [400, 1200];
const retryableVerificationStatuses = new Set([425, 502, 503, 504]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function playerClipRecipients(clip = {}, roster = []) {
  if (![clip.id, clip.matchId, clip.videoId].every((value) => uuid.test(value))) return [];
  const tagged = new Set(playerEntries(clip).map(({ id }) => id));
  return (Array.isArray(roster) ? roster : []).filter(({ id, name }) => id && name && tagged.has(id));
}

export function playerClipDeliveryRange(clip, sourceDurationMs) {
  const durationMs = Math.floor(Number(sourceDurationMs));
  const start = clipStartMs(clip);
  const end = clipEndMs(clip);
  if (!Number.isFinite(durationMs) || durationMs < minimumDuration || !Number.isFinite(start)
    || !Number.isFinite(end) || start >= durationMs) return null;
  const length = end - start;
  if (length >= minimumDuration && length <= maximumDuration && end <= durationMs) {
    return { startMs: start, endMs: end };
  }
  const targetLength = Math.min(durationMs, defaultDuration);
  const center = (start + Math.min(durationMs, end)) / 2;
  const startMs = Math.min(durationMs - targetLength, Math.max(0, Math.round(center - targetLength / 2)));
  return { startMs, endMs: startMs + targetLength };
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

async function prepareExcerpt({ manifest, videoRef, win, onStage, render }) {
  let exportJob;
  onStage("Connecting to the local video app…");
  try {
    return await render({
      manifest, videoRef, win, signal: AbortSignal.timeout(transferTimeoutMs),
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

async function reserveExcerpt({ repository, clip, recipientId, manifest, delivery, onStage }) {
  onStage("Preparing private storage…");
  return repository.reservePortableMedia({
    delivery: "player-clip",
    matchId: clip.matchId,
    clipId: clip.id,
    exportManifestId: delivery.exportManifestId,
    title: manifest.title,
    fileName: delivery.rendered.fileName,
    sizeBytes: delivery.rendered.sizeBytes,
    sha256: delivery.rendered.sha256,
    sourceManifestSha256: delivery.rendered.manifestSha256,
    manifest,
    shareTargets: [{ targetType: "player", targetId: recipientId, accessLevel: "view" }],
  });
}

function confirmDelivery(response, clipId, assetId) {
  const { asset } = response || {};
  if (!assetId || asset?.id !== assetId || asset.status !== "ready" || asset.clipId !== clipId
    || asset.manifest?.delivery !== "player-clip" || asset.visibility !== "targets" || asset.targetCount !== 1) {
    throw new Error("The clip share could not be confirmed. Try again.");
  }
  return response;
}

async function finishDelivery(repository, delivery, assetId, clipId, onStage, retryDelays = []) {
  onStage("Verifying the share…");
  for (let attemptIndex = 0; ; attemptIndex++) {
    try {
      const result = await repository.completePortableMedia(assetId, { signal: AbortSignal.timeout(verificationTimeoutMs) });
      return confirmDelivery(result, clipId, assetId);
    } catch (error) {
      if ([404, 409, 410].includes(error?.status)) {
        delivery.reservation = null;
        delivery.uploadAttempted = false;
        delivery.uploadJob = null;
      }
      const delay = retryDelays[attemptIndex];
      const transient = retryableVerificationStatuses.has(error?.status) || error instanceof TypeError || error?.name === "TimeoutError";
      if (delay === undefined || !transient) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

export async function sharePlayerClip({
  clip, title, range, recipientId, videoRef, sourceId, win, repository, onStage,
  attempt = {}, render = renderLocalMediaExport, publish = publishLocalMediaExport,
}) {
  const manifest = {
    schema: "football-science-analysis-export-v1",
    exportId: `player-clip-${recipientId}`,
    title,
    range,
    preset: "review-720p",
    source: {
      matchId: clip.matchId, videoId: clip.videoId, sourceId,
      localVideoIdentifier: videoRef.localVideoIdentifier,
    },
    analysis: { clipId: clip.id, compositeMode: "source-only" },
  };
  const key = JSON.stringify(manifest);
  const delivery = attempt.current?.key === key ? attempt.current : { key };
  attempt.current = delivery;
  delivery.rendered ||= await prepareExcerpt({ manifest, videoRef, win, onStage, render });
  delivery.exportManifestId ||= await registerExcerpt({
    repository, clip, sourceId, manifest, rendered: delivery.rendered, onStage,
  });
  delivery.reservation ||= await reserveExcerpt({ repository, clip, recipientId, manifest, delivery, onStage });
  const { asset, upload } = delivery.reservation;
  if (asset?.status === "ready" && !upload) return confirmDelivery(delivery.reservation, clip.id, asset.id);
  const assetId = asset?.id || upload?.assetId;
  if (!assetId || !upload) {
    delivery.reservation = null;
    throw new Error("Could not prepare private clip storage.");
  }

  if (delivery.uploadAttempted) {
    try {
      return await finishDelivery(repository, delivery, assetId, clip.id, onStage);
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
  return finishDelivery(repository, delivery, assetId, clip.id, onStage, verificationRetryDelaysMs);
}
