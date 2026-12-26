const { createHmac, createPrivateKey, createPublicKey, sign } = require("node:crypto");
const { readConfig } = require("./supabase-admin.js");
const { actorScope, buildTeamParams, normalizeUuid, selectRows } = require("./video-analysis-database-core.js");
const { verifiedStaff } = require("./video-analysis-bench.js");

// Companion pins the public key once. No platform login token or reusable
// signing secret is sent to the device. A role-key rotation requires re-pairing.
function deviceSigner(scope, device, secret) {
  const seed = createHmac("sha256", secret).update(JSON.stringify([
    "fs-local-playback-ed25519-v1", scope.organizationId, scope.teamId, scope.actorId, device,
  ])).digest();
  // RFC 8410 PKCS#8 wrapping for Node's Ed25519 key importer.
  const prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  return createPrivateKey({ key: Buffer.concat([prefix, seed]), format: "der", type: "pkcs8" });
}

async function localPlaybackTicket(query, actor, {
  staff = verifiedStaff, select = selectRows, readSecret = () => readConfig().serviceRoleKey,
} = {}) {
  const { device, challenge, videoId, matchId } = query;
  const validNonce = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  if (!validNonce(device) || !validNonce(challenge) || !normalizeUuid(videoId) || !normalizeUuid(matchId)) {
    return { ok: false, status: 400, reason: "Invalid local playback request." };
  }
  const scope = actorScope(actor);
  const denied = { ok: false, status: 403, reason: "Local playback unavailable." };
  if (!scope.actorId || !actor.teamId || !actor.clubId || actor.playerOnly || !await staff(actor, scope, false)) return denied;
  const params = buildTeamParams(scope);
  params.set("select", "local_video_identifier");
  params.set("id", "eq." + normalizeUuid(videoId));
  params.set("match_id", "eq." + normalizeUuid(matchId));
  params.set("status", "eq.active");
  const row = await select("video_videos", params);
  const identifier = row.ok && row.payload?.[0]?.local_video_identifier;
  if (!/^local-video-[0-9a-f]{40}$/.test(identifier)) return denied;
  const secret = readSecret();
  if (!secret) return denied;
  const key = deviceSigner(scope, device, secret);
  const publicKey = createPublicKey(key).export({ type: "spki", format: "der" }).toString("base64url");
  const ticket = JSON.stringify({ version: 1, device, challenge, identifier, expires: Date.now() + 60000 });
  return { ok: true, payload: { publicKey, ticket, signature: sign(null, Buffer.from(ticket), key).toString("base64url") } };
}

module.exports = { localPlaybackTicket };
