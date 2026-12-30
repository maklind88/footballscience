const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");
const { isUuid } = require("./leaderboard-contract.js");

const bucket = "footballscience-presentation-media";
const maxSize = 50 * 1024 * 1024;
const expiresIn = 120;
const mediaKey = /^shared-v1-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const validId = id => typeof id === "string" && mediaKey.test(id);
const tag = (bytes, offset = 0) => bytes.toString("latin1", offset, offset + 4);
const avif = bytes => tag(bytes, 4) === "ftyp" && ["avif", "avis"].includes(tag(bytes, 8));
const signatures = new Map([
  ["image/jpeg", bytes => bytes.toString("hex", 0, 3) === "ffd8ff"],
  ["image/png", bytes => bytes.toString("hex", 0, 8) === "89504e470d0a1a0a"],
  ["image/webp", bytes => tag(bytes) === "RIFF" && tag(bytes, 8) === "WEBP"],
  ["image/gif", bytes => ["GIF87a", "GIF89a"].includes(bytes.toString("latin1", 0, 6))],
  ["image/avif", avif],
  ["video/mp4", bytes => tag(bytes, 4) === "ftyp" && !avif(bytes)],
  ["video/quicktime", bytes => ["ftyp", "moov", "mdat", "wide"].includes(tag(bytes, 4)) && !avif(bytes)],
  ["video/webm", bytes => bytes.toString("hex", 0, 4) === "1a45dfa3"],
]);

function validFile({ kind, mime, size }) {
  return signatures.has(mime) && mime.split("/")[0] === kind &&
    Number.isSafeInteger(size) && size >= 12 && size <= maxSize;
}

function path({ organizationId, teamId, type, date }, id) {
  if (!isUuid(organizationId) || !isUuid(teamId) || !["technical", "team"].includes(type) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || !validId(id)) throw Error("Invalid meeting file.");
  return [organizationId, teamId, type, date, id].join("/");
}

function endpoint(route) {
  const { url, serviceRoleKey } = readConfig();
  const { origin, protocol } = new URL(url);
  if (protocol !== "https:" || !serviceRoleKey) throw Error("Storage unavailable.");
  return { url: origin + "/storage/v1/" + route, headers: buildSupabaseKeyHeaders(serviceRoleKey) };
}

async function post(route, body) {
  const { url, headers } = endpoint(route);
  const response = await fetch(url, {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(12000), redirect: "error",
  });
  if (!response.ok) throw Error("Storage unavailable.");
  return { url, data: await response.json() };
}

// The upload goes directly to Storage, which must enforce the same limits.
async function checkUploadBucket(file) {
  const { url, headers } = endpoint("bucket/" + bucket);
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000), redirect: "error" });
  if (!response.ok) throw Error("Storage unavailable.");
  const { public: published, file_size_limit: rawLimit, allowed_mime_types: allowed } = await response.json();
  // Postgres bigint values may be represented as decimal strings.
  const limit = typeof rawLimit === "string" && /^\d+$/.test(rawLimit) ? Number(rawLimit) : rawLimit;
  if (published !== false || !Number.isSafeInteger(limit) || limit > maxSize || limit < file.size ||
      !Array.isArray(allowed) || !allowed.includes(file.mime) || allowed.some(mime => !signatures.has(mime))) {
    throw Error("Private storage settings unavailable.");
  }
}

async function sign(scope, mediaId, upload = false) {
  const route = "object/" + (upload ? "upload/sign/" : "sign/") + bucket + "/" + path(scope, mediaId);
  const { data, url } = await post(route, upload ? {} : { expiresIn });
  const raw = data.signedURL || data.signedUrl || data.url;
  const result = new URL(raw.startsWith("/object/") ? "/storage/v1" + raw : raw, url);
  const token = result.searchParams.get("token");
  if (!token || result.origin + result.pathname !== url) throw Error("Unexpected file URL.");
  return url + "?" + new URLSearchParams({ token });
}

// Do not trust a previous verification or a user-editable deck. Check the
// immutable object and its bounded header before every read or copy.
async function verify(scope, file) {
  const { url, headers } = endpoint("object/authenticated/" + bucket + "/" + path(scope, file.mediaId));
  const response = await fetch(url, {
    headers: { ...headers, Range: "bytes=0-31" }, signal: AbortSignal.timeout(8000), redirect: "error",
  });
  const length = Math.min(file.size, 32);
  if (response.status !== 206 ||
      response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== file.mime ||
      response.headers.get("content-range") !== `bytes 0-${length - 1}/${file.size}`) {
    await response.body?.cancel();
    if ([206, 400, 404, 416].includes(response.status)) return false;
    throw Error("File unavailable.");
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.length === length && signatures.get(file.mime)(bytes);
}

async function copy(scope, mediaId, targetDate, nextId) {
  await post("object/copy", {
    bucketId: bucket,
    sourceKey: path(scope, mediaId),
    destinationKey: path({ ...scope, date: targetDate }, nextId),
  });
}

module.exports = { validFile, validId, maxSize, checkUploadBucket, sign, verify, copy, expiresIn };
