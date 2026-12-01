const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");

const TYPING_TTL_MS = 6500;
const BROADCAST_TIMEOUT_MS = 3000;

async function broadcastChatTyping({ threadId, userId, active, sessionId }) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) {
    return false;
  }

  const messages = [{
    topic: `chat-typing:${threadId}`,
    event: "typing",
    private: true,
    payload: { userId, active, sessionId, expiresAt: active ? Date.now() + TYPING_TTL_MS : 0 },
  }];
  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: buildSupabaseKeyHeaders(serviceRoleKey, { contentType: "application/json" }),
      body: JSON.stringify({ messages }),
      signal: AbortSignal.timeout(BROADCAST_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

module.exports = { broadcastChatTyping };
