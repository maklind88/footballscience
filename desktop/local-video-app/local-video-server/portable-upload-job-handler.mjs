import { createHash } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import { pinCacheEntry } from "./cache-manager.mjs";

const PORTABLE_MEDIA_BUCKET = "football-science-video-reviews";
const resumableUploadPath = "/storage/v1/upload/resumable";
const signedResumableUploadPath = `${resumableUploadPath}/sign`;

async function readJson(request, maximumBytes = 16 * 1024) {
  const chunks = [];
  let received = 0;
  for await (const chunk of request) {
    received += chunk.length;
    if (received > maximumBytes) throw Object.assign(new Error("Portable upload request is too large."), { statusCode: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {
    throw Object.assign(new Error("Portable upload request is invalid JSON."), { statusCode: 400 });
  }
}

function allowedStorageHost(hostname = "", configured = []) {
  return configured.includes(hostname)
    || /^[a-z0-9-]+\.storage\.supabase\.co$/i.test(hostname)
    || /^[a-z0-9-]+\.supabase\.co$/i.test(hostname);
}

function normalizeReservation(value = {}, config = {}) {
  let endpoint;
  try { endpoint = new URL(String(value.endpoint || "")); } catch {
    throw Object.assign(new Error("Portable storage endpoint is invalid."), { statusCode: 400 });
  }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
    || ![resumableUploadPath, signedResumableUploadPath].includes(endpoint.pathname)
    || !allowedStorageHost(endpoint.hostname, config.portableStorageHosts || [])) {
    throw Object.assign(new Error("Portable storage endpoint is not approved."), { statusCode: 400 });
  }
  // Older reservations returned the generic TUS URL. Our token is a signed object upload, not a Supabase session.
  endpoint.pathname = signedResumableUploadPath;
  const result = {
    exportArtifactId: String(value.exportArtifactId || ""),
    assetId: String(value.assetId || ""),
    endpoint: endpoint.toString(),
    token: String(value.token || ""),
    bucket: String(value.bucket || ""),
    objectPath: String(value.objectPath || ""),
    expectedBytes: Math.round(Number(value.expectedBytes) || 0),
    sha256: String(value.sha256 || "").toLowerCase(),
  };
  if (!/^[a-f0-9-]{36}$/i.test(result.exportArtifactId) || !/^[a-f0-9-]{36}$/i.test(result.assetId)
    || result.bucket !== PORTABLE_MEDIA_BUCKET
    || !/^[a-f0-9]{24}\/[a-f0-9]{24}\/[a-f0-9-]{36}\.mp4$/i.test(result.objectPath)
    || !/^[a-f0-9]{64}$/.test(result.sha256)
    || !result.expectedBytes || result.expectedBytes > 20 * 1024 * 1024 * 1024
    || !/^[a-zA-Z0-9._~-]{32,4096}$/.test(result.token)) {
    throw Object.assign(new Error("Portable upload reservation failed validation."), { statusCode: 400 });
  }
  return result;
}

function fileSha256(filePath, signal) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    const abort = () => stream.destroy(Object.assign(new Error("Portable review verification was cancelled."), { code: "ABORT_ERR" }));
    signal?.addEventListener?.("abort", abort, { once: true });
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", (error) => {
      signal?.removeEventListener?.("abort", abort);
      reject(error);
    });
    stream.on("end", () => {
      signal?.removeEventListener?.("abort", abort);
      resolve(hash.digest("hex"));
    });
  });
}

function unavailableExport() {
  return Object.assign(new Error("Rendered export is unavailable in this secure session."), { statusCode: 404 });
}

async function verifiedExport(reservation, options, session) {
  const sourceJob = options.jobs.get(reservation.exportArtifactId);
  if (!sourceJob || sourceJob.type !== "render-export" || sourceJob.status !== "succeeded"
    || options.jobOwners.get(sourceJob.id) !== session.token) {
    throw unavailableExport();
  }
  const workDir = path.join(options.config.cacheDir, sourceJob.id);
  const videoPath = path.join(workDir, "render.mp4");
  const manifestPath = path.join(workDir, "manifest.json");
  const [stat, manifest] = await Promise.all([
    fs.stat(videoPath),
    fs.readFile(manifestPath, "utf8").then(JSON.parse),
  ]).catch((error) => {
    if (error?.code === "ENOENT") throw unavailableExport();
    throw error;
  });
  if (!stat.isFile() || stat.size !== reservation.expectedBytes
    || manifest.output?.sha256 !== reservation.sha256 || Number(manifest.output?.sizeBytes) !== stat.size) {
    throw Object.assign(new Error("Rendered export failed portable integrity verification."), { statusCode: 409 });
  }
  return { videoPath, stat };
}

export function createPortableUploadJobHandler(options = {}) {
  const uploadsByAsset = new Map();
  const retentionMs = Math.max(60_000, Number(options.config.completedJobRetentionMs) || 24 * 60 * 60 * 1000);
  let nextCleanupAt = 0;

  function removeExpiredUploads() {
    const now = Date.now();
    if (now < nextCleanupAt) return;
    nextCleanupAt = now + 60_000;
    for (const [key, upload] of uploadsByAsset) {
      if (upload.expiresAt <= now) uploadsByAsset.delete(key);
    }
  }

  function assertQueueSpace() {
    if (options.jobs.stats().queued >= options.config.maxQueuedJobs) {
      throw Object.assign(new Error("The local processing queue is full."), { statusCode: 429 });
    }
  }

  async function enqueueUpload(reservation, session, key, upload) {
    const release = pinCacheEntry(options.config.cacheDir, reservation.exportArtifactId);
    let enqueued = false;
    try {
      const source = await verifiedExport(reservation, options, session);
      assertQueueSpace();
      const job = options.jobs.create("publish-export", {
        assetId: reservation.assetId,
        exportArtifactId: reservation.exportArtifactId,
        sizeBytes: source.stat.size,
      });
      options.jobOwners.set(job.id, session.token);
      options.jobs.enqueue(job.id, async ({ signal, reportProgress }) => {
        reportProgress({ stage: "verifying portable review", ratio: 0.02 });
        const digest = await fileSha256(source.videoPath, signal);
        if (digest !== reservation.sha256) throw new Error("Rendered review checksum changed before upload.");
        reportProgress({ stage: "uploading portable review", ratio: 0.05 });
        const uploaded = await options.uploader.upload(source.videoPath, reservation, {
          signal,
          onProgress: (progress) => reportProgress({
            ...progress,
            ratio: 0.05 + Math.max(0, Math.min(1, Number(progress.ratio) || 0)) * 0.95,
          }),
        });
        return {
          assetId: reservation.assetId,
          sizeBytes: source.stat.size,
          sha256: digest,
          uploadedBytes: uploaded.uploadedBytes,
        };
      });
      upload.jobId = job.id;
      // A queued cancellation never runs the upload task. Release its cached input on job completion.
      void options.jobs.wait(job.id).then((finished) => {
        release();
        if (finished?.status === "succeeded") upload.expiresAt = Date.now() + retentionMs;
        else if (uploadsByAsset.get(key) === upload) uploadsByAsset.delete(key);
      });
      enqueued = true;
      return job.id;
    } finally {
      if (!enqueued) release();
    }
  }

  async function createJob(request, response) {
    const session = options.authorizeSession(request, response);
    if (!session) return null;
    try {
      const reservation = normalizeReservation(await readJson(request), options.config);
      removeExpiredUploads();
      const key = `${session.token}:${reservation.assetId.toLowerCase()}`;
      const fingerprint = createHash("sha256").update(JSON.stringify(reservation)).digest("hex");
      const existing = uploadsByAsset.get(key);
      const job = existing?.jobId && options.jobs.get(existing.jobId);
      if (existing && (!existing.jobId || ["queued", "running", "succeeded"].includes(job?.status))) {
        if (existing.fingerprint !== fingerprint) {
          throw Object.assign(new Error("This asset already has a different local upload reservation."), { statusCode: 409 });
        }
        return await existing.starting;
      }

      assertQueueSpace();
      const upload = { fingerprint, jobId: "", expiresAt: Infinity };
      upload.starting = enqueueUpload(reservation, session, key, upload);
      uploadsByAsset.set(key, upload);
      try {
        return await upload.starting;
      } catch (error) {
        if (uploadsByAsset.get(key) === upload) uploadsByAsset.delete(key);
        throw error;
      }
    } catch (error) {
      const status = options.statusCodeForError(error);
      options.sendJson(request, response, options.config, status, {
        ok: false,
        error: options.publicErrorMessage(error),
      }, status === 429 ? { "retry-after": "5" } : undefined);
      return null;
    }
  }

  return { createJob };
}
