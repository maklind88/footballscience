const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");

const profileBatchSize = 48;

function normalizeSenderName(value) {
  if (typeof value !== "string" || value.length > 128 || /[^\p{L}\p{M}\p{Zs}.'’‐‑-]/u.test(value)) return undefined;
  const name = value.normalize("NFC").replace(/\p{Zs}+/gu, " ").trim();
  const namePart = /^\p{L}[\p{L}\p{M}]*(?:['’‐‑-]\p{L}[\p{L}\p{M}]*)*$/u;
  const initial = /^\p{L}\p{M}*\.$/u;
  return [...name].length <= 64 && name.split(" ").every(part => namePart.test(part) || initial.test(part)) ? name : undefined;
}

async function readSenderProfiles(ownerIds, queryRows) {
  try {
    const profiles = await queryRows("platform_user_profiles", new URLSearchParams({
      select: "user_id,display_name,first_name,last_name,status,deleted_at",
      user_id: `in.(${ownerIds.join(",")})`, status: "eq.active", deleted_at: "is.null",
      limit: String(ownerIds.length),
    }));
    return profiles.ok && Array.isArray(profiles.payload) ? profiles.payload : [];
  } catch {
    // A missing profile must not block videos or their notifications.
    return [];
  }
}

async function readSenderNames(ids, queryRows) {
  const ownerIds = [...new Set(ids
    .filter(id => isUuid(id) && id.length === 36).map(id => id.toLowerCase()))];
  const names = new Map();
  for (let offset = 0; offset < ownerIds.length; offset += profileBatchSize) {
    const batch = ownerIds.slice(offset, offset + profileBatchSize);
    const profiles = await readSenderProfiles(batch, queryRows);
    for (const profile of profiles) {
      if (!batch.includes(profile?.user_id) || profile.status !== "active" || profile.deleted_at !== null) continue;
      const name = normalizeSenderName(profile.display_name)
        ?? normalizeSenderName([profile.first_name, profile.last_name].join(" "));
      if (name) names.set(profile.user_id, name);
    }
  }
  return names;
}

module.exports = { readSenderNames };
