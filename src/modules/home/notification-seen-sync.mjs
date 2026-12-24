// The existing Home record is shared. Only the signed-in user's observed
// timestamp can be applied to a freshly read map after a revision conflict.
const key = "football-dashboard-notification-seen-v1";
const unverified = () => ({ ok: false, status: 409, payload: {
  reason: "Home notification read status could not be confirmed. The local change was kept.",
} });

function seenMap(raw) {
  try {
    const map = JSON.parse(raw);
    return map && typeof map === "object" && !Array.isArray(map) ? map : null;
  } catch { return null; }
}

function readTime(value) {
  if (typeof value !== "string") return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && time > 0 && new Date(time).toISOString() === value ? time : NaN;
}

export async function reconcileNotificationSeen({ actorId, value, minRevision, isCurrent, read, write }) {
  const local = seenMap(value);
  if (!actorId || !local || !Object.hasOwn(local, actorId) || !isCurrent()) return unverified();
  const observed = readTime(local[actorId]);
  if (!Number.isFinite(observed)) return unverified();
  const latest = await read();
  const { entries, metadata, deniedKeys, absentKeys } = latest.payload || {};
  const base = metadata?.[key], revision = base?.revision;
  if (!latest.ok || !isCurrent() || deniedKeys?.includes(key) || absentKeys?.includes(key) || base?.removed ||
      !Number.isSafeInteger(revision) || revision < 1 || revision < minRevision) return unverified();
  const team = seenMap(entries?.[key]);
  if (!team) return unverified();
  const existing = Object.hasOwn(team, actorId) ? readTime(team[actorId]) : 0;
  if (!Number.isFinite(existing)) return unverified();
  if (existing >= observed) {
    return { ok: true, status: 200, payload: { ok: true, key, value: entries[key], metadata: base, revision } };
  }
  // One compare-and-set attempt, never a resubmission of a stale team map.
  const result = await write({ key, value: JSON.stringify({ ...team, [actorId]: local[actorId] }),
    removed: false, baseRevision: revision, baseHash: base.hash || "", baseUpdatedAt: base.updatedAt || "" });
  if (!result.ok) return result;
  const receipt = result.payload;
  if (!isCurrent() || receipt?.ok !== true || receipt.key !== key ||
      !Number.isSafeInteger(receipt.metadata?.revision) || receipt.metadata.revision <= revision ||
      !(readTime(seenMap(receipt.value)?.[actorId]) >= observed)) return unverified();
  return result;
}
