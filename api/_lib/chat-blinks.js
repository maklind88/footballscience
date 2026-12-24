const { randomUUID } = require("node:crypto");
const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");

const bucket = "footballscience-chat-blinks";
const unavailable = { ok: false, status: 410, reason: "This Blink is no longer available." };
const busy = { ok: false, status: 503, reason: "Blink is temporarily unavailable. Try again." };

function validMedia(file) {
  const bytes = file?.buffer;
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > 3_000_000) return false;
  switch (file.mimeType) {
    case "image/jpeg": return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    case "video/webm": return bytes.readUInt32BE(0) === 0x1a45dfa3;
    case "video/mp4": return bytes.toString("latin1", 4, 8) === "ftyp";
    default: return false;
  }
}

function storage(method, key, file) {
  const { url, serviceRoleKey } = readConfig();
  const path = method === "DELETE" ? "" : `/${encodeURIComponent(key)}`;
  return fetch(`${url}/storage/v1/object/${bucket}${path}`, {
    method,
    headers: {
      ...buildSupabaseKeyHeaders(serviceRoleKey),
      "Cache-Control": "no-store",
      ...(file ? { "Content-Type": file.mimeType, "x-upsert": "false" } : {}),
      ...(method === "DELETE" ? { "Content-Type": "application/json" } : {}),
    },
    body: method === "DELETE" ? JSON.stringify({ prefixes: [key] }) : file?.buffer,
    signal: AbortSignal.timeout(10000),
  });
}

function createChatBlinks({ isUuid, selectOne, selectMany, deleteRows, dbRequest, requestObject = storage }) {
  let nextSweep = 0;

  async function purge(key) {
    if (!isUuid(key)) return;
    const result = await requestObject("DELETE", key);
    if (result.ok || result.status === 404) await deleteRows("chat_blinks", `object_key=eq.${key}`);
  }

  // Expiry is enforced on every claim, independently of when storage cleanup runs.
  async function sweep() {
    if (Date.now() < nextSweep) return;
    nextSweep = Date.now() + 300_000;
    const result = await dbRequest("/rpc/chat_blink_cleanup_keys", { method: "POST", body: {} });
    if (!result.ok) return;
    const rows = result.payload;
    await Promise.allSettled(rows.map(({ object_key }) => purge(object_key)));
  }

  async function send(actor, thread, clientId, file) {
    if (!isUuid(clientId) || !validMedia(file)) {
      return { ok: false, status: 400, reason: "Choose a JPEG, MP4 or WebM up to 3 MB." };
    }
    const key = randomUUID();
    const uploaded = await requestObject("POST", key, file);
    if (!uploaded.ok) return busy;
    const result = await dbRequest("/rpc/chat_create_blink", {
      method: "POST",
      body: {
        p_thread_id: thread.id, p_actor_id: actor.id, p_client_id: clientId, p_object_key: key,
        p_mime_type: file.mimeType,
        p_author_name: (`${actor.firstName || ""} ${actor.lastName || ""}`.trim() || actor.username || "Staff").slice(0, 240),
        p_author_role: actor.role,
      },
    }).catch(() => null);
    const data = result?.payload;
    // On timeout the transaction may still commit. Only discard confirmed duplicates
    // or denials immediately. The delayed sweep handles truly orphaned objects.
    if (!result?.ok) return busy;
    if (!data?.message || data.duplicate) await requestObject("DELETE", key).catch(() => {});
    if (!data?.message) return { ok: false, status: 403, reason: "Blink needs an active recipient in this chat." };
    return { ok: true, message: data.message, duplicate: Boolean(data.duplicate) };
  }

  async function states(messages, actorId) {
    const ids = messages.filter(m => m.metadata?.blink && isUuid(m.id)).map(m => m.id);
    if (!ids.length || !isUuid(actorId)) return messages;
    const rows = await selectMany("chat_blinks", `select=message_id,expires_at,remaining,recipients,author_id&message_id=in.(${ids.join(",")})`).catch(() => null);
    const lookup = new Map((rows || []).map(row => [row.message_id, row]));
    for (const message of messages) {
      if (!message.metadata?.blink) continue;
      const row = lookup.get(message.id);
      let state = rows ? "gone" : "unknown";
      if (row && Date.parse(row.expires_at) > Date.now()) {
        if (row.author_id === actorId) state = "sent";
        else if (row.recipients.includes(actorId)) state = row.remaining.includes(actorId) ? "ready" : "opened";
      }
      message.metadata = { ...message.metadata, blink: { ...message.metadata.blink, threadId: message.thread_id, state } };
    }
    return messages;
  }

  async function open(actorId, messageId, threadId) {
    if (![actorId, messageId, threadId].every(isUuid)) return unavailable;
    const clip = await selectOne("chat_blinks", [
      "select=object_key,mime_type", `message_id=eq.${messageId}`, `thread_id=eq.${threadId}`,
      `remaining=cs.{${actorId}}`, "expires_at=gt.now",
    ].join("&"));
    if (!clip || !isUuid(clip.object_key)) return unavailable;
    // Buffer before the atomic claim so a failed read does not consume the view.
    const response = await requestObject("GET", clip.object_key);
    if (!response.ok) return response.status === 404 ? unavailable : busy;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!validMedia({ buffer, mimeType: clip.mime_type })) return busy;
    const claim = await dbRequest("/rpc/chat_claim_blink", {
      method: "POST", body: { p_message_id: messageId, p_actor_id: actorId, p_object_key: clip.object_key },
    });
    if (!claim.ok) return busy;
    if (!claim.payload?.claimed) return unavailable;
    if (claim.payload.last) await purge(clip.object_key).catch(() => {});
    return { ok: true, buffer, mimeType: clip.mime_type };
  }

  return { send, open, states, sweep };
}

module.exports = { createChatBlinks };
