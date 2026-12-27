import { stringValue as text } from "../domain/videoValues.js";

const databaseName = "football-science-video-thumbnails";
const storeName = "clipThumbnails";
const databaseVersion = 1;
const thumbnailCacheMaxItems = 600;
const thumbnailCacheMaxBytes = 35 * 1024 * 1024;

function hasIndexedDb(win = window) {
  return Boolean(win?.indexedDB?.open);
}

function openDatabase(win = window) {
  if (!hasIndexedDb(win)) return Promise.reject(new Error("IndexedDB is not available in this browser."));
  return new Promise((resolve, reject) => {
    const request = win.indexedDB.open(databaseName, databaseVersion);
    request.onerror = () => reject(request.error || new Error("Could not open thumbnail cache."));
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = () => {
      const db = request.result;
      const store = db.objectStoreNames.contains(storeName)
        ? request.transaction.objectStore(storeName)
        : db.createObjectStore(storeName, { keyPath: "id" });
      if (!store.indexNames.contains("video")) store.createIndex("video", "localVideoIdentifier", { unique: false });
      if (!store.indexNames.contains("updated")) store.createIndex("updated", "updatedAt", { unique: false });
    };
  });
}

function requestPromise(request) {
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error || new Error("IndexedDB thumbnail request failed."));
    request.onsuccess = () => resolve(request.result);
  });
}

function transactionStore(db, mode = "readonly") {
  return db.transaction(storeName, mode).objectStore(storeName);
}

function dataUrlBytes(dataUrl = "") {
  const value = text(dataUrl);
  if (!value) return 0;
  const payload = value.includes(",") ? value.split(",").pop() : value;
  return Math.max(0, Math.round((payload.length * 3) / 4));
}

function allRecords(store) {
  if (typeof store.getAll === "function") return requestPromise(store.getAll());
  return new Promise((resolve, reject) => {
    const records = [];
    const request = store.openCursor();
    request.onerror = () => reject(request.error || new Error("Could not read thumbnail cache."));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(records);
        return;
      }
      records.push(cursor.value);
      cursor.continue();
    };
  });
}

export function clipThumbnailTimeMs(clip = {}) {
  const startMs = Number(clip.startMs ?? clip.start_ms ?? 0);
  const endMs = Number(clip.endMs ?? clip.end_ms ?? startMs + 1500);
  const offset = Math.min(1500, Math.max(0, endMs - startMs) / 3);
  return Math.max(0, Math.round((Number.isFinite(startMs) ? startMs : 0) + offset));
}

export function thumbnailCacheKey(videoRef = {}, clip = {}) {
  const identifier = text(videoRef.localVideoIdentifier || videoRef.local_video_identifier);
  const clipId = text(clip.id || clip.clipId || clip.clip_instance_id || clip.clipInstanceId);
  if (!identifier || !clipId) return "";
  return [identifier, clipId, clipThumbnailTimeMs(clip)].join("::");
}

export async function getCachedThumbnail(key = "", win = window) {
  if (!key) return "";
  const db = await openDatabase(win);
  try {
    const record = await requestPromise(transactionStore(db).get(key));
    if (record?.id) {
      await requestPromise(transactionStore(db, "readwrite").put({ ...record, accessedAt: new Date().toISOString() })).catch(() => null);
    }
    return record?.dataUrl || "";
  } finally {
    db.close?.();
  }
}

export async function saveCachedThumbnail(key = "", values = {}, win = window) {
  if (!key || !values.dataUrl) return null;
  const db = await openDatabase(win);
  try {
    const record = {
      id: key,
      localVideoIdentifier: text(values.localVideoIdentifier),
      clipId: text(values.clipId),
      timestampMs: Math.max(0, Math.round(Number(values.timestampMs || 0))),
      dataUrl: values.dataUrl,
      bytes: dataUrlBytes(values.dataUrl),
      accessedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await requestPromise(transactionStore(db, "readwrite").put(record));
    await pruneThumbnailCache(win).catch(() => null);
    return record;
  } finally {
    db.close?.();
  }
}

export async function thumbnailCacheStats(win = window) {
  const db = await openDatabase(win);
  try {
    const records = await allRecords(transactionStore(db));
    const bytes = records.reduce((sum, record) => sum + Math.max(0, Number(record.bytes || dataUrlBytes(record.dataUrl))), 0);
    return {
      count: records.length,
      bytes,
      maxItems: thumbnailCacheMaxItems,
      maxBytes: thumbnailCacheMaxBytes,
      oldestAccessedAt: records.reduce((oldest, record) => {
        const value = record.accessedAt || record.updatedAt || "";
        return !oldest || (value && value < oldest) ? value : oldest;
      }, ""),
    };
  } finally {
    db.close?.();
  }
}

export async function clearCachedThumbnails(win = window, localVideoIdentifier = "") {
  const db = await openDatabase(win);
  try {
    const records = await allRecords(transactionStore(db));
    const target = text(localVideoIdentifier);
    for (const record of records) {
      if (!target || record.localVideoIdentifier === target) {
        await requestPromise(transactionStore(db, "readwrite").delete(record.id));
      }
    }
    return true;
  } finally {
    db.close?.();
  }
}

export async function pruneThumbnailCache(win = window, options = {}) {
  const maxItems = Math.max(50, Math.round(Number(options.maxItems || thumbnailCacheMaxItems)));
  const maxBytes = Math.max(5 * 1024 * 1024, Math.round(Number(options.maxBytes || thumbnailCacheMaxBytes)));
  const db = await openDatabase(win);
  try {
    const records = await allRecords(transactionStore(db));
    let bytes = records.reduce((sum, record) => sum + Math.max(0, Number(record.bytes || dataUrlBytes(record.dataUrl))), 0);
    const sorted = records
      .map((record) => ({ ...record, bytes: Math.max(0, Number(record.bytes || dataUrlBytes(record.dataUrl))) }))
      .sort((a, b) => String(a.accessedAt || a.updatedAt || "").localeCompare(String(b.accessedAt || b.updatedAt || "")));
    while (sorted.length > maxItems || bytes > maxBytes) {
      const stale = sorted.shift();
      if (!stale?.id) break;
      bytes -= stale.bytes || 0;
      await requestPromise(transactionStore(db, "readwrite").delete(stale.id));
    }
    return true;
  } finally {
    db.close?.();
  }
}

function waitForEvent(target, eventName, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for ${eventName}.`));
    }, timeoutMs);
    function cleanup() {
      clearTimeout(timer);
      target.removeEventListener(eventName, onEvent);
      target.removeEventListener("error", onError);
    }
    function onEvent() {
      cleanup();
      resolve();
    }
    function onError() {
      cleanup();
      reject(new Error("Could not read local video thumbnail."));
    }
    target.addEventListener(eventName, onEvent, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
}

export async function generateClipThumbnail(videoRef = {}, clip = {}, win = window) {
  return generateFrameThumbnail(videoRef, clipThumbnailTimeMs(clip), win);
}

export async function generateFrameThumbnail(videoRef, timestampMs, win = window) {
  if (!videoRef?.objectUrl || !win?.document?.createElement) return "";
  const video = win.document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const loaded = waitForEvent(video, "loadeddata", 6000);
    video.src = videoRef.objectUrl;
    await loaded;
    const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.001) : Infinity;
    const target = Math.max(0, Math.min(end, timestampMs / 1000));
    if (target !== video.currentTime) {
      const seeked = waitForEvent(video, "seeked", 6000);
      video.currentTime = target;
      await seeked;
    }
    const canvas = win.document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 135;
    const context = canvas.getContext("2d");
    if (!context) return "";
    // A detached video can finish seeking before drawImage has a frame.
    // Check alpha before JPEG flattens the empty canvas to opaque black.
    for (let attempt = 0; attempt < 10; attempt++) {
      if (attempt) await new Promise(resolve => win.setTimeout(resolve, 40));
      if (video.seeking || video.readyState < video.HAVE_CURRENT_DATA) continue;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      if (pixels.some((value, index) => index % 4 === 3 && value > 0)) {
        return canvas.toDataURL("image/jpeg", 0.72);
      }
    }
    return "";
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}
