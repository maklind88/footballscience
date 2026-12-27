const { randomUUID } = require("node:crypto");
const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");
const { check } = require("./rehab-schedule.cjs");

const prefix = "data:image/jpeg;base64,";
const bucket = "footballscience-rtp-exercise-media";
const maxImage = 384 * 1024;

function storage(method, key, bytes) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) throw Error("Storage unavailable");
  const path = "schedule/" + key + ".jpg";
  return fetch(url + "/storage/v1/object/" + bucket + (method === "DELETE" ? "" : "/" + path), {
    method, redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { ...buildSupabaseKeyHeaders(serviceRoleKey), "Cache-Control": "no-store",
      ...(bytes ? { "Content-Type": "image/jpeg", "x-upsert": "false" } : {}),
      ...(method === "DELETE" ? { "Content-Type": "application/json" } : {}) },
    body: method === "DELETE" ? JSON.stringify({ prefixes: [path] }) : bytes,
  });
}

function decodePhoto(value) {
  const invalid = "Choose a valid image and try again.";
  check(typeof value === "string" && value.startsWith(prefix), invalid);
  const data = value.slice(prefix.length);
  check(data.length <= maxImage * 4 / 3, "Image too large.", 413);
  const bytes = Buffer.from(data, "base64");
  check(bytes.length > 32 && bytes.toString("base64") === data && bytes.readUIntBE(0, 3) === 0xffd8ff &&
    bytes.readUInt16BE(bytes.length - 2) === 0xffd9, invalid);
  // Only accept the bounded JPEG produced by the image picker, without EXIF or comments.
  for (let offset = 2; offset + 10 < bytes.length;) {
    const marker = bytes.readUInt16BE(offset);
    const length = bytes.readUInt16BE(offset + 2);
    check(length >= 2 && offset + 2 + length <= bytes.length, invalid);
    if (marker === 0xffc0 || marker === 0xffc2) {
      const height = bytes.readUInt16BE(offset + 5), width = bytes.readUInt16BE(offset + 7);
      check(length >= 11 && height && width && Math.max(height, width) <= 1440, invalid);
      return bytes;
    }
    check([0xffe0, 0xffe2, 0xffdb, 0xffc4, 0xffdd].includes(marker), invalid);
    offset += length + 2;
  }
  check(false, invalid);
}

// References come only from authorized rows or a new server-issued key, never the client.
function prepareMedia(body) {
  if (!["add", "edit"].includes(body.action) || body.media === undefined) return {};
  if (body.media === null) return { media: null };
  if (body.media?.kind === "video") {
    const video = body.media.video;
    check(typeof video === "string" && /^[a-zA-Z0-9_-]{11}$/.test(video), "Invalid YouTube video.");
    return { media: { video } };
  }
  check(body.media?.kind === "image", "Invalid demonstration.");
  return { media: { image: randomUUID() }, bytes: decodePhoto(body.media.data) };
}

async function saveWithMedia(upload, commit, store = storage) {
  if (!upload.bytes) return commit();
  const key = upload.media.image;
  const response = await store("POST", key, upload.bytes).catch(() => null);
  check(response?.ok, "Image upload failed. Try again.", 503);
  try {
    return await commit();
  } catch (error) {
    // A transport timeout can occur after commit. Clean up only known rollbacks.
    if (error.rehabStatus === 409 || error.code === "42501") await store("DELETE", key).catch(() => {});
    throw error;
  }
}

async function readImage(snapshot, body, store = storage) {
  const row = snapshot.days.find(x => x.planId === body.planId && x.day === body.day);
  const key = row?.exercises.find(x => x.id === body.exerciseId)?.media?.image;
  check(typeof key === "string" && /^[a-f0-9-]{36}$/.test(key), "Image not found.", 404);
  check(row.revision === body.revision, "Schedule changed. Reload the exercise.", 409);
  const response = await store("GET", key);
  check(response.ok && response.headers.get("content-type")?.split(";")[0] === "image/jpeg" &&
    Number(response.headers.get("content-length")) <= maxImage, "Image unavailable.", 503);
  const bytes = Buffer.from(await response.arrayBuffer());
  check(bytes.length && bytes.length <= maxImage, "Image unavailable.", 503);
  return { ok: true, image: prefix + bytes.toString("base64") };
}

module.exports = { readImage, prepareMedia, saveWithMedia };
