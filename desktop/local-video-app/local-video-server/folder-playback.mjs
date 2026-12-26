import { createPublicKey, randomUUID, verify } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import { pipeline } from "node:stream/promises";
import { parseByteRange } from "./range-asset-response.mjs";
import { digest, fileStamp, locateVideo, readFolder } from "./video-folder.mjs";

const liveOrigin = "https://footballscience.xyz";
const challengeFor = token => digest("folder-playback:" + token);

function checkTicket(body, session, folder) {
  const { ticket, publicKey, signature } = body;
  if (typeof ticket !== "string" || !/^[\w-]{59}$/.test(publicKey) || !/^[\w-]{86}$/.test(signature)) return null;
  const der = Buffer.from(publicKey, "base64url");
  const key = createPublicKey({ key: der, format: "der", type: "spki" });
  if (key.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(ticket), key, Buffer.from(signature, "base64url"))) return null;
  const data = JSON.parse(ticket);
  const now = Date.now();
  if (data.version !== 1 || data.device !== folder.device || data.challenge !== challengeFor(session.token)
    || !Number.isSafeInteger(data.expires) || data.expires <= now || data.expires > now + 90000
    || !/^local-video-[a-f0-9]{40}$/.test(data.identifier)) return null;
  return { fingerprint: digest(der).slice(0, 32), identifier: data.identifier };
}

async function streamVideo(request, response, media, headers) {
  if (await fs.realpath(media.file) !== media.file) throw Error("File changed.");
  const handle = await fs.open(media.file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat({ bigint: true });
    if (!info.isFile() || fileStamp(info) !== media.stamp) throw Error("File changed.");
    const base = { ...headers, "accept-ranges": "bytes", "cache-control": "private, no-store",
      "content-type": media.type, "x-content-type-options": "nosniff" };
    const range = parseByteRange(request.headers.range, media.size);
    if (request.headers.range && !range) {
      response.writeHead(416, { ...base, "content-range": "bytes */" + media.size });
      return response.end();
    }
    const start = range?.start ?? 0;
    const end = range?.end ?? media.size - 1;
    if (range) base["content-range"] = "bytes " + start + "-" + end + "/" + media.size;
    response.writeHead(range ? 206 : 200, { ...base, "content-length": end - start + 1 });
    if (request.method === "HEAD") return response.end();
    await pipeline(handle.createReadStream({ start, end }), response);
  } finally {
    await handle.close();
  }
}

export function createFolderPlayback({ config, assets, authorizeSession, requestOrigin, corsHeaders, sendJson, folderConfig }) {
  const grants = new Map();
  async function sessionInfo(session) {
    if (session.origin !== liveOrigin) return {};
    const folder = await readFolder(folderConfig).catch(() => null);
    if (!folder) return {};
    return { folderPlayback: { device: folder.device, challenge: challengeFor(session.token) } };
  }
  async function handle(request, url, response) {
    const reply = (status, value) => sendJson(request, response, config, status, value);
    const unavailable = () => reply(404, { ok: false, error: "Local video unavailable." });
    try {
      const origin = requestOrigin(request);
      const folder = await readFolder(folderConfig);
      if (request.method === "POST" && url.pathname === "/folder/playback") {
        if (origin !== liveOrigin) return unavailable();
        const session = authorizeSession(request, response);
        if (!session) return;
        let body = "";
        for await (const chunk of request) {
          if (body.length + chunk.length > 2048) return unavailable();
          body += chunk;
        }
        const auth = checkTicket(JSON.parse(body), session, folder);
        if (!auth) return unavailable();
        if (!folder.owner) return reply(200, { pairing: auth.fingerprint });
        if (folder.owner !== auth.fingerprint) return unavailable();
        const media = await locateVideo(folder, auth.identifier);
        if (!media?.size) return unavailable();
        for (const [id, grant] of grants) if (grant.expires <= Date.now()) grants.delete(id);
        if (grants.size >= 512) return unavailable();
        const id = randomUUID();
        const access = assets.issue(id, origin);
        grants.set(id, { media, owner: folder.owner, device: folder.device,
          expires: Math.min(access.expiresAtMs, Date.now() + 6 * 60 * 60 * 1000) });
        return reply(200, { id, access: access.token, size: media.size, type: media.type, identifier: auth.identifier });
      }
      const id = url.pathname.match(/^\/folder\/([0-9a-f-]{36})\/video$/)?.[1];
      const grant = grants.get(id);
      if (!["GET", "HEAD"].includes(request.method) || (origin && origin !== liveOrigin)
        || !grant || grant.owner !== folder.owner || grant.device !== folder.device || grant.expires <= Date.now()
        || !assets.validate(id, url.searchParams.get("access"), origin)) return unavailable();
      await streamVideo(request, response, grant.media, corsHeaders(request, config));
    } catch {
      if (!response.headersSent && !response.destroyed) unavailable();
      else response.destroy();
    }
  }
  return { sessionInfo, handle };
}
