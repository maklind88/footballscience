import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { pinCacheEntry, pruneCache, removeCacheEntry } from "./cache-manager.mjs";
import { receiveRequestFile } from "./request-upload.mjs";
import { sealTrackingSourceFile, verifyTrackingFileSeal } from "./tracking-file-integrity.mjs";

const diskHeadroomBytes = 512 * 1024 * 1024;

function sourceError(message, statusCode) {
  return Object.assign(new Error(message), { statusCode });
}

function unavailableSource() {
  return sourceError("The prepared original video is no longer available in this local session.", 404);
}

function readSourceIdentifier(request) {
  const identifier = String(request.headers["x-football-science-source-identifier"] || "");
  if (!/^local-video-[a-f0-9]{40}$/.test(identifier)) {
    throw sourceError("A valid original video identifier is required.", 400);
  }
  return identifier;
}

export function createClipExportSourceStore(options) {
  const { config, jobs } = options;
  const records = new Map();
  const sourceTtlMs = config.sessionTtlMs;
  let registering = false;

  async function releaseExpiredSources() {
    const now = Date.now();
    for (const [id, source] of records) {
      if (source.expiresAt > now || source.leases) continue;
      records.delete(id);
      await removeCacheEntry(config.cacheDir, id);
    }
  }

  async function register(request, session) {
    const identifier = readSourceIdentifier(request);
    if (registering) {
      throw sourceError("The local video app is already preparing an original video. Try again when it finishes.", 429);
    }
    const sourceId = randomUUID();
    registering = true;
    const release = pinCacheEntry(config.cacheDir, sourceId);
    try {
      await releaseExpiredSources();
      const workDir = path.join(config.cacheDir, sourceId);
      const filePath = path.join(workDir, "original-video");
      const configuredLimit = Math.min(config.maxInputBytes, config.maxCacheBytes);
      const declaredBytes = Number(request.headers["content-length"] || 0);
      if (declaredBytes > configuredLimit) throw sourceError("The original video exceeds the local video cache limit.", 413);
      await pruneCache(config.cacheDir, {
        maxBytes: config.maxCacheBytes,
        reserveBytes: declaredBytes,
        protectedIds: jobs.activeIds(),
      });
      const disk = await fs.statfs(config.cacheDir);
      const availableBytes = disk.bavail * disk.bsize - diskHeadroomBytes;
      if (availableBytes <= 0 || declaredBytes > availableBytes) {
        throw sourceError("This computer needs more free disk space to prepare the original video.", 507);
      }
      const maxBytes = Math.min(configuredLimit, availableBytes);
      await fs.mkdir(workDir, { mode: 0o700 });
      const { receivedBytes, sha256 } = await receiveRequestFile(request, filePath, { maxBytes });
      if (!receivedBytes) throw sourceError("Choose an original video file to prepare.", 400);
      // The receiver hashes the actual bytes as it writes the private file.
      const seal = await sealTrackingSourceFile(filePath, {
        expectedSha256: sha256,
        expectedBytes: receivedBytes,
        verifyChecksum: false,
      });
      await pruneCache(config.cacheDir, {
        maxBytes: config.maxCacheBytes,
        protectedIds: jobs.activeIds(),
      });
      records.set(sourceId, {
        identifier, filePath, seal, sessionToken: session.token, expiresAt: Date.now() + sourceTtlMs, leases: 0,
      });
      return sourceId;
    } catch (error) {
      await removeCacheEntry(config.cacheDir, sourceId).catch(() => {});
      throw error;
    } finally {
      release();
      registering = false;
    }
  }

  async function acquire(id, identifier, session) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)) {
      throw sourceError("A valid prepared original video reference is required.", 400);
    }
    const source = records.get(id);
    if (!source || source.sessionToken !== session.token || source.expiresAt <= Date.now()) {
      throw unavailableSource();
    }
    if (source.identifier !== identifier) {
      throw sourceError("The prepared original video does not match this clip.", 409);
    }

    const unpin = pinCacheEntry(config.cacheDir, id);
    source.leases += 1;
    function release() {
      if (unpin()) source.leases -= 1;
    }
    async function verify() {
      try {
        await fs.lstat(source.filePath);
        await verifyTrackingFileSeal(source.filePath, source.seal);
      } catch (error) {
        if (error?.code === "ENOENT") throw unavailableSource();
        throw sourceError("The prepared original video failed its local integrity check.", 409);
      }
    }

    try {
      await verify();
      return { filePath: source.filePath, verify, release };
    } catch (error) {
      release();
      throw error;
    }
  }

  return { register, acquire };
}
