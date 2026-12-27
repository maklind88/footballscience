const { randomUUID } = require("node:crypto");
const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");

const bucket = "footballscience-lift-media";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const types = new Map([
  ["image/jpeg", bytes => bytes.toString("hex", 0, 3) === "ffd8ff"],
  ["image/png", bytes => bytes.toString("hex", 0, 8) === "89504e470d0a1a0a"],
  ["image/webp", bytes => bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP"],
  ["video/webm", bytes => bytes.toString("hex", 0, 4) === "1a45dfa3"],
  ["video/mp4", bytes => bytes.toString("latin1", 4, 8) === "ftyp"],
  ["video/quicktime", bytes => ["ftyp", "moov", "mdat", "wide"].includes(bytes.toString("latin1", 4, 8))],
]);

function uploadKind(mime, size) {
  if (!types.has(mime) || !Number.isSafeInteger(size) || size < 12) return null;
  const kind = mime.split("/")[0];
  return size <= (kind === "image" ? 8 : 50) * 1024 * 1024 ? kind : null;
}

// Stored files have a server-assigned team. No signed URL or client path is persisted.
function validMedia(media, stored = false) {
  if (!media || typeof media.id !== "string") return false;
  if (media.kind === "youtube") return Object.keys(media).length === 2 && /^[a-zA-Z0-9_-]{11}$/.test(media.id);
  return ["image", "video"].includes(media.kind) && uuid.test(media.id)
    && (stored ? Object.keys(media).length === 3 && typeof media.teamId === "string" && uuid.test(media.teamId)
      : Object.keys(media).length === 2);
}

function storage({ teamId, id }, route) {
  if (!uuid.test(teamId) || !uuid.test(id)) throw Error();
  const { url, serviceRoleKey } = readConfig();
  const origin = new URL(url).origin;
  if (!origin.startsWith("https://") || !serviceRoleKey) throw Error();
  return { url: `${origin}/storage/v1/object/${route}/${bucket}/${teamId}/${id}`,
    headers: buildSupabaseKeyHeaders(serviceRoleKey) };
}

async function sign(file, upload = false) {
  const { url, headers } = storage(file, upload ? "upload/sign" : "sign");
  const response = await fetch(url, {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(upload ? {} : { expiresIn: 300 }), signal: AbortSignal.timeout(8000), redirect: "error",
  });
  if (!response.ok) throw Error();
  const data = await response.json();
  const raw = data.signedURL || data.signedUrl || data.url;
  const result = new URL(raw.startsWith("/object/") ? "/storage/v1" + raw : raw, url);
  if (result.origin + result.pathname !== url || !result.searchParams.get("token")) throw Error();
  return result.href;
}

async function upload(teamId, kind) {
  const media = { id: randomUUID(), kind };
  return { media, url: await sign({ ...media, teamId }, true) };
}

// Check the actual object, including bounded signature bytes, before committing a revision.
async function verify(file) {
  const { url, headers } = storage(file, "authenticated");
  const response = await fetch(url, { headers: { ...headers, Range: "bytes=0-31" },
    signal: AbortSignal.timeout(8000), redirect: "error" });
  if (response.status !== 206) {
    await response.body?.cancel();
    if ([400, 404, 416].includes(response.status)) return false;
    throw Error();
  }
  const mime = response.headers.get("content-type")?.split(";")[0];
  const size = Number(/^bytes 0-\d+\/(\d+)$/.exec(response.headers.get("content-range"))?.[1]);
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.length <= 32 && uploadKind(mime, size) === file.kind && types.get(mime)(bytes);
}

async function verifyFiles(exercises, store) {
  const files = new Map();
  for (const { media } of exercises || []) {
    if (media && media.kind !== "youtube") files.set(media.kind + media.id, media);
  }
  const queue = [...files.values()];
  while (queue.length) {
    const valid = await Promise.all(queue.splice(0, 4).map(file => store.verify(file)));
    if (valid.some(ok => !ok)) return false;
  }
  return true;
}

module.exports = { uploadKind, validMedia, verifyFiles, mediaStore: { upload, verify, sign } };
