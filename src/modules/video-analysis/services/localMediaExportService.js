import { getLocalVideoFile } from "./localVideoBridgeService.js";
import {
  encodeBridgeHeader,
  localVideoBridgeBaseUrl,
  openLocalBridgeSession,
  readBridgeResponse,
  waitForBridgePoll,
} from "./localPlaybackTranscodeService.js";
import {
  localPlayerClipSource,
  reuseLocalPlayerClipSource,
  verifyLocalPlayerClipSource,
  waitForPlayerClipRequest,
} from "./localPlayerClipSourceService.js";
import { manifestSha256 } from "./mediaProductionService.js";

export const playerClipExportPreset = "analysis-1080p";

function canReuseClipSource(connection, preset = playerClipExportPreset) {
  const capabilities = connection?.capabilities;
  if (!capabilities?.includes(reuseLocalPlayerClipSource)) return false;
  // Earlier Companions support Full HD only when sent the original file directly.
  return preset === "review-720p"
    || (preset === "analysis-1080p" && capabilities.includes("reuse-clip-export-source-1080p"));
}

const knownPlayerClipConnections = new WeakMap();
const pendingPlayerClipConnections = new WeakMap();
const localAppUnavailable = "Could not reach the Football Science local video app. Open it on this computer and try again.";

async function localCapabilities(baseUrl, sessionToken, options = {}) {
  const fetcher = options.fetcher || fetch;
  const response = await fetcher(`${baseUrl}/capabilities`, {
    headers: { "x-football-science-session": sessionToken },
    signal: options.signal,
  });
  const payload = await readBridgeResponse(response);
  if (!response.ok) {
    const error = new Error(payload.error || "The local media service is not ready.");
    error.status = response.status;
    throw error;
  }
  return Array.isArray(payload.capabilities) ? payload.capabilities : [];
}

function playerClipFetcher(fetcher) {
  return async (url, init) => {
    try {
      return await fetcher(url, { ...init, redirect: "error" });
    } catch (error) {
      if (error?.name === "NotReadableError") {
        throw new Error("This computer could not read the original video. Reconnect the file and try again.", { cause: error });
      }
      if (error instanceof TypeError) throw new Error(localAppUnavailable, { cause: error });
      throw error;
    }
  };
}

async function readPlayerClipConnection(baseUrl, fetcher) {
  try {
    let session = await openLocalBridgeSession(baseUrl, { fetcher });
    const readCapabilities = () => localCapabilities(baseUrl, session.sessionToken, {
      fetcher, signal: AbortSignal.timeout(10_000),
    });
    let capabilities;
    try {
      capabilities = await readCapabilities();
    } catch (error) {
      if (error.status !== 401) throw error;
      session = await openLocalBridgeSession(baseUrl, { fetcher, rejectedSession: session });
      capabilities = await readCapabilities();
    }
    return { baseUrl, session, capabilities };
  } catch (error) {
    if (["AbortError", "TimeoutError"].includes(error?.name)) throw new Error(localAppUnavailable, { cause: error });
    throw error;
  }
}

async function playerClipConnection(win, fetcher, { background = false, signal } = {}) {
  signal?.throwIfAborted();
  const baseUrl = localVideoBridgeBaseUrl(win);
  const request = playerClipFetcher(fetcher);
  if (background) {
    const known = knownPlayerClipConnections.get(win);
    if (known?.baseUrl !== baseUrl || !(Date.parse(known.session.expiresAt) > Date.now() + 60_000)) return null;
    return { ...known, fetcher: request };
  }
  let pending = pendingPlayerClipConnections.get(win);
  if (pending?.baseUrl !== baseUrl) {
    pending = { baseUrl, promise: readPlayerClipConnection(baseUrl, request) };
    pendingPlayerClipConnections.set(win, pending);
    const clear = () => {
      if (pendingPlayerClipConnections.get(win) === pending) pendingPlayerClipConnections.delete(win);
    };
    void pending.promise.then((connection) => {
      if (localVideoBridgeBaseUrl(win) === baseUrl) knownPlayerClipConnections.set(win, connection);
      clear();
    }, clear);
  }
  const connection = await waitForPlayerClipRequest(pending.promise, signal);
  return { ...connection, fetcher: request };
}

function localExportFileName(file, videoRef) {
  return encodeURIComponent(file.name || videoRef?.displayName || "match-video");
}

export async function prepareLocalPlayerClipSource(options = {}) {
  const win = options.win || window;
  const fetcher = options.fetcher || win.fetch?.bind(win) || fetch;
  const file = getLocalVideoFile(options.videoRef || {});
  if (!file) return false;
  try {
    const connection = await playerClipConnection(win, fetcher, options);
    if (!canReuseClipSource(connection, options.manifest?.preset)) return false;
    const identifier = await verifyLocalPlayerClipSource(file, options.videoRef);
    await localPlayerClipSource(connection, { ...options, file, identifier, fileName: localExportFileName(file, options.videoRef) });
    return true;
  } catch (error) {
    if (options.background) return false;
    throw error;
  }
}

async function pollJob(statusUrl, sessionToken, options = {}) {
  const win = options.win || window;
  const fetcher = options.fetcher || win.fetch?.bind(win) || fetch;
  const deadline = Date.now() + Math.max(60_000, Number(options.timeoutMs) || 3 * 60 * 60 * 1000);
  while (Date.now() < deadline) {
    if (options.signal?.aborted) throw new DOMException("Export was cancelled.", "AbortError");
    const response = await fetcher(statusUrl, {
      headers: { "x-football-science-session": sessionToken },
      signal: options.signal,
    });
    const payload = await readBridgeResponse(response);
    if (!response.ok) throw new Error(payload.error || "Could not read the local export job.");
    const job = payload.job || {};
    const stage = job.stage || job.status || "rendering";
    options.onProgress?.({
      stage: options.playerClip && stage === "processing" ? "rendering" : stage,
      ratio: Math.max(0, Math.min(1, Number(job.progress?.ratio) || 0)),
    });
    if (job.status === "succeeded") return job.result || {};
    if (["failed", "cancelled"].includes(job.status)) throw new Error(job.error || "Local export did not complete.");
    await waitForBridgePoll(450, win);
  }
  throw new Error("Local export timed out before rendering completed.");
}

async function uploadRenderOverlay(baseUrl, sessionToken, overlaySpec, options = {}) {
  if (!overlaySpec?.primitives?.length) return null;
  const fetcher = options.fetcher || fetch;
  const sha256 = await manifestSha256(overlaySpec, options.cryptoApi || globalThis.crypto);
  const response = await fetcher(`${baseUrl}/assets/render-overlay`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-football-science-session": sessionToken,
    },
    body: JSON.stringify(overlaySpec),
    signal: options.signal,
  });
  const payload = await readBridgeResponse(response);
  if (!response.ok || !payload.overlay?.id) throw new Error(payload.error || "The graphics overlay could not be prepared.");
  if (payload.overlay.sha256 !== sha256) throw new Error("The graphics overlay failed its local checksum verification.");
  return payload.overlay;
}

function localClipStatusUrl(statusUrl, baseUrl) {
  const url = new URL(statusUrl, `${baseUrl}/`);
  if (url.origin !== new URL(baseUrl).origin || url.username || url.password) {
    throw new Error("The local video app returned an invalid export status address.");
  }
  return url.href;
}

export async function renderLocalMediaExport(options = {}) {
  const win = options.win || window;
  const fetcher = options.fetcher || win.fetch?.bind(win) || fetch;
  const file = getLocalVideoFile(options.videoRef);
  if (!file) throw new Error("Reconnect this angle's original local video before exporting.");
  const manifest = options.manifest || {};
  const wantsOverlay = Boolean(options.overlaySpec?.primitives?.length);
  const playerClip = String(manifest.exportId || "").startsWith("player-clip-");
  const clipConnection = playerClip ? await playerClipConnection(win, fetcher, { signal: options.signal }) : null;
  const baseUrl = clipConnection?.baseUrl || localVideoBridgeBaseUrl(win);
  const session = clipConnection?.session || await openLocalBridgeSession(baseUrl, { fetcher });
  const capabilities = clipConnection?.capabilities || await localCapabilities(baseUrl, session.sessionToken, {
    fetcher,
    signal: options.signal,
  });
  if (!capabilities.includes("render-export")) {
    throw new Error("Update the Football Science local video app before rendering exports.");
  }
  if (playerClip && (wantsOverlay || manifest.range?.drawingPauseMs)
    && !(wantsOverlay && manifest.range?.drawingPauseMs && capabilities.includes("player-drawing-pauses-v1"))) {
    throw new Error("Update FS Companion to share this clip with drawings and pauses.");
  }
  if (wantsOverlay && !capabilities.includes("render-overlay")) {
    throw new Error("Update the Football Science local video app before rendering graphics into video.");
  }
  const overlay = await uploadRenderOverlay(baseUrl, session.sessionToken, options.overlaySpec, {
    cryptoApi: win.crypto || globalThis.crypto,
    fetcher,
    signal: options.signal,
  });
  if (playerClip && wantsOverlay && overlay?.sha256 !== manifest.range?.drawingSha256) {
    throw new Error("The drawings could not be verified. Reopen sharing.");
  }
  const specification = {
    ...(playerClip && wantsOverlay ? { drawingPauseMs: manifest.range.drawingPauseMs } : {}),
    exportId: manifest.exportId,
    title: manifest.title,
    startMs: manifest.range?.startMs,
    endMs: manifest.range?.endMs,
    preset: manifest.preset,
    sourceIdentifier: manifest.source?.localVideoIdentifier,
    angleId: manifest.source?.angleId,
    overlayAssetId: overlay?.id || "",
    overlaySha256: overlay?.sha256 || "",
    manifestSha256: await manifestSha256(manifest, win.crypto || globalThis.crypto),
    analysis: {
      matchId: manifest.source?.matchId,
      videoId: manifest.source?.videoId,
      sourceId: manifest.source?.sourceId,
      angleLabel: manifest.source?.angleLabel,
      angleRole: manifest.source?.angleRole,
      ...manifest.analysis,
    },
  };
  const request = clipConnection?.fetcher || fetcher;
  const fileName = localExportFileName(file, options.videoRef);
  const commonHeaders = {
    "x-football-science-export-spec": encodeBridgeHeader(specification, win),
    "x-football-science-session": session.sessionToken,
  };
  const binaryFile = {
    headers: { ...commonHeaders, "content-type": file.type || "application/octet-stream", "x-football-science-file-name": fileName },
    body: file,
  };
  const queueExport = (source) => request(`${baseUrl}/jobs/render-export`, {
    method: "POST",
    ...(source ? { headers: { ...commonHeaders, "x-football-science-source-id": source.id } } : binaryFile),
    signal: options.signal,
  });
  let response;
  const reuse = canReuseClipSource(clipConnection, specification.preset);
  const duration = specification.endMs - specification.startMs;
  const identifier = playerClip ? await verifyLocalPlayerClipSource(file, options.videoRef, manifest.source?.localVideoIdentifier || "") : "";
  if (reuse && (clipConnection.capabilities.includes("exact-player-clip-range") || (duration >= 20_000 && duration <= 30_000))) {
    const sourceOptions = { file, fileName, identifier, signal: options.signal, onProgress: options.onProgress };
    const source = await localPlayerClipSource(clipConnection, sourceOptions);
    options.onProgress?.({ stage: "waiting-to-render", ratio: 0 });
    response = await queueExport(source);
    if (response.status === 404) {
      await readBridgeResponse(response);
      const replacement = await localPlayerClipSource(clipConnection, sourceOptions, source);
      options.onProgress?.({ stage: "waiting-to-render", ratio: 0 });
      response = await queueExport(replacement);
    }
  } else {
    if (playerClip) options.onProgress?.({ stage: "preparing-source", ratio: 0 });
    response = await queueExport();
    if (playerClip && response.ok) options.onProgress?.({ stage: "waiting-to-render", ratio: 0 });
  }
  const queued = await readBridgeResponse(response);
  if (!response.ok || !queued.statusUrl) throw new Error(queued.error || "The local export job could not be started.");
  const statusUrl = playerClip ? localClipStatusUrl(queued.statusUrl, baseUrl) : queued.statusUrl;
  options.onQueued?.({
    jobId: queued.job?.id || "",
    statusUrl,
    sessionToken: session.sessionToken,
  });
  const result = await pollJob(statusUrl, session.sessionToken, {
    ...options,
    fetcher: request,
    playerClip,
    win,
  });
  if (playerClip && wantsOverlay && result.drawingPauseMs !== specification.drawingPauseMs) {
    throw new Error("The video did not include the expected drawing pauses. No clip was sent.");
  }
  return { ...result, manifest, manifestSha256: specification.manifestSha256 };
}

export function downloadLocalMediaExport(result = {}, win = window) {
  if (!result.downloadUrl) return false;
  const anchor = win.document?.createElement?.("a");
  if (!anchor) return false;
  anchor.href = result.downloadUrl;
  anchor.download = result.fileName || "football-science-review.mp4";
  anchor.rel = "noopener";
  anchor.click();
  return true;
}

export function downloadLocalMediaManifest(result = {}, win = window) {
  if (!result.manifestUrl) return false;
  const anchor = win.document?.createElement?.("a");
  if (!anchor) return false;
  anchor.href = result.manifestUrl;
  anchor.download = String(result.fileName || "football-science-review.mp4").replace(/\.mp4$/i, "-manifest.json");
  anchor.rel = "noopener";
  anchor.click();
  return true;
}

export { cancelLocalBridgeJob as cancelLocalMediaExport } from "./localPlaybackTranscodeService.js";
