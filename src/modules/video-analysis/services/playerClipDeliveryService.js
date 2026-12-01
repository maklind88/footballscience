import { clipEndMs, clipStartMs, playerEntries } from "./clipLibraryService.js";
import { cancelLocalMediaExport, renderLocalMediaExport } from "./localMediaExportService.js";
import { publishLocalMediaExport } from "./localPortableMediaService.js";
import { getLocalVideoFile } from "./localVideoBridgeService.js";

const minimumDuration = 20_000;
const maximumDuration = 30_000;
const defaultDuration = 25_000;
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

export async function sharePlayerClip({
  clip, title, range, recipientId, videoRef, sourceId, win, repository, onStage,
  render = renderLocalMediaExport, publish = publishLocalMediaExport,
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
  let exportJob;
  onStage("Preparing the clip on this computer…");
  let result;
  try {
    result = await render({
      manifest, videoRef, win, signal: AbortSignal.timeout(180_000),
      onQueued: (job) => { exportJob = job; },
    });
  } catch (error) {
    if (exportJob) await cancelLocalMediaExport(exportJob, win).catch(() => {});
    throw error;
  }

  onStage("Registering the finished clip…");
  const saved = await repository.saveExportManifest({
    matchId: clip.matchId,
    videoId: clip.videoId,
    sourceId,
    clipId: clip.id,
    title,
    startMs: range.startMs,
    endMs: range.endMs,
    preset: manifest.preset,
    manifestSha256: result.manifestSha256,
    outputSha256: result.sha256,
    outputSizeBytes: result.sizeBytes,
    renderedAt: new Date().toISOString(),
    layerSummary: manifest.analysis,
  });
  const exportManifestId = saved.exportManifest?.id;
  if (!exportManifestId) throw new Error("The finished clip could not be registered.");

  onStage("Preparing private storage…");
  const reservation = await repository.reservePortableMedia({
    delivery: "player-clip",
    matchId: clip.matchId,
    clipId: clip.id,
    exportManifestId,
    title,
    fileName: result.fileName,
    sizeBytes: result.sizeBytes,
    sha256: result.sha256,
    sourceManifestSha256: result.manifestSha256,
    manifest,
    shareTargets: [{ targetType: "player", targetId: recipientId, accessLevel: "view" }],
  });
  if (reservation.asset?.status === "ready" && !reservation.upload) return reservation;
  const assetId = reservation.asset?.id || reservation.upload?.assetId;
  if (!assetId || !reservation.upload) throw new Error("Could not prepare private clip storage.");

  onStage("Uploading the short clip…");
  try {
    await publish(result, reservation.upload, { win, signal: AbortSignal.timeout(180_000) });
  } catch (error) {
    await repository.revokePortableMedia(assetId).catch(() => {});
    throw error;
  }

  onStage("Verifying the share…");
  // A network error after completion can leave a successfully published clip.
  return repository.completePortableMedia(assetId);
}
