const { createHash } = require("node:crypto");
const { buildSupabaseKeyHeaders } = require("./supabase-admin.js");

function hashInviteCode(code) {
  return createHash("sha256").update(code).digest("hex");
}

async function callPlayerRequestRpc(config, name, fields, fetchImpl = fetch) {
  const response = await fetchImpl(`${config.url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: buildSupabaseKeyHeaders(config.serviceRoleKey, { contentType: "application/json" }),
    body: JSON.stringify(fields),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Player account request service unavailable.");
  return response.json();
}

module.exports = { callPlayerRequestRpc, hashInviteCode };
