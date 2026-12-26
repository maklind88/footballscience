import { createVideoRepository } from "../repositories/videoRepository.js";
import { openLocalBridgeSession } from "./localPlaybackTranscodeService.js";

const bridge = "http://127.0.0.1:47831";
const nonce = /^[a-f0-9]{64}$/;

// A missing Companion, a rejected local network prompt or an old installation
// must leave the original browser picker usable. Never send it the login token.
export async function companionPlayback(context, { matchId, videoId, identifier, durationMs, displayName }, current = () => true) {
  const win = context?.win || globalThis.window;
  if (win?.location?.origin !== "https://footballscience.xyz" || !context?.getAuthToken
    || !matchId || !videoId || !/^local-video-[a-f0-9]{40}$/.test(identifier) || !current()) return null;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 12000);
  try {
    let session = await openLocalBridgeSession(bridge);
    const request = async () => {
      const { device, challenge } = session.folderPlayback || {};
      if (!nonce.test(device) || !nonce.test(challenge) || !current()) return null;
      const proof = await createVideoRepository(context).localPlaybackTicket({
        device, challenge, matchId, videoId,
      }, timeout.signal);
      if (!current() || !proof.signature || !proof.ticket || !proof.publicKey) return null;
      return fetch(bridge + "/folder/playback", {
        method: "POST", cache: "no-store", credentials: "omit", redirect: "error", signal: timeout.signal,
        headers: { "content-type": "application/json", "x-football-science-session": session.sessionToken },
        body: JSON.stringify({ publicKey: proof.publicKey, ticket: proof.ticket, signature: proof.signature }),
      });
    };
    let response = await request();
    if (response?.status === 401 && current()) {
      session = await openLocalBridgeSession(bridge, { rejectedSession: session });
      response = await request();
    }
    if (!response?.ok || !current()) return null;
    const media = await response.json();
    if (/^[0-9a-f]{32}$/.test(media.pairing)) return { pairing: media.pairing };
    if (media.identifier !== identifier || !/^[0-9a-f-]{36}$/.test(media.id)
      || !/^[A-Za-z0-9_-]{43}$/.test(media.access) || !Number.isSafeInteger(media.size) || media.size <= 0) return null;
    return { reference: {
      objectUrl: bridge + "/folder/" + media.id + "/video?access=" + media.access,
      localVideoIdentifier: identifier, durationMs: Number(durationMs) || 0, displayName, fileSizeBytes: media.size,
      mimeType: media.type, folderPlayback: true,
    } };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
