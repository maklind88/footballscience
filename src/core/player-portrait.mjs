import { hashString } from "./data-safety-hash.mjs";

const rosterKey = "football-player-profiles-v1";
const receiptKey = "fs-player-portrait-read-v1";

// These are the old embedded team sheets, not individual headshots. They can
// also be present in saved lineup snapshots. Never rewrite the source value.
export function portraitSource(value) {
  const url = String(value ?? "").trim();
  return /^(?:https?:)?\/\/images\.nccourage\.com\/[^?#]*\/players\/Roster(?:%20| )Graphics\//i.test(url) ? "" : url;
}

function indexPhotos(roster) {
  const photos = new Map();
  for (const list of [roster?.players, roster?.archivedPlayers]) {
    if (!Array.isArray(list)) continue;
    for (const player of list) {
      const id = String(player?.id ?? "").trim();
      if (!id) continue;
      // Empty is intentional, including after a photo has been removed.
      photos.set(id, photos.has(id) ? "" : portraitSource(player.photoUrl));
    }
  }
  if (Array.isArray(roster?.removedPlayerIds)) {
    for (const id of roster.removedPlayerIds) photos.set(String(id), "");
  }
  return photos;
}

// Keep only a receipt for the existing browser copy, never a second roster
// or image cache. The bridge also supports verified, memory-only rosters.
export function createPlayerPortraitReader(win) {
  let last;
  let batch;

  function readPhotos(bridge, scope) {
    const info = bridge.getCachedValueInfo(rosterKey);
    const verified = info.serverBacked && info.readScope === scope;
    const cold = info.value === undefined && !bridge.isKeyHydrated?.(rosterKey);
    if (!verified && !cold && info.source !== "local-write") return null;
    const raw = cold ? win.localStorage.getItem(rosterKey) : info.value;
    if (!raw || typeof raw !== "string") return null;
    const same = last?.raw === raw && last.scope === scope && last.source === info.source;

    if (!verified) {
      const receipt = JSON.parse(win.localStorage.getItem(receiptKey) || "null");
      const entry = JSON.parse(win.localStorage.getItem("football-data-safety-v1") || "{}")?.entries?.[rosterKey];
      if (entry?.deletedAt || entry?.localWritePrepared) return null;
      const proof = cold && !entry?.pendingCentralSync && receipt?.scope === scope ? receipt
        : entry?.principalScope === scope ? entry : null;
      if (proof?.size !== raw.length || proof.hash !== (same ? last.hash : hashString(raw))) return null;
      if (!same) last = { scope, raw, source: info.source, hash: proof.hash, photos: indexPhotos(JSON.parse(raw)) };
      return last.photos;
    }
    if (same) return last.photos;
    const photos = indexPhotos(JSON.parse(raw));
    last = { scope, raw, source: info.source, photos };
    try {
      if (info.durable) {
        win.localStorage.setItem(receiptKey, JSON.stringify({ scope, size: raw.length, hash: hashString(raw) }));
      } else {
        win.localStorage.removeItem(receiptKey);
      }
    } catch { /* Quota or blocked storage must not hide a verified live photo. */ }
    return photos;
  }

  return function playerPortraitUrl(player, value = player?.photoUrl) {
    const bridge = win.footballScienceCentralState;
    if (!bridge?.getCachedValueInfo || bridge.getStatus?.()?.localDev ||
        bridge.isCentralKey?.(rosterKey) === false) return portraitSource(value);
    const id = String(player?.squadPlayerId || player?.playerId || player?.profileId || player?.id || "").trim();
    const scope = bridge.getReadScope?.();
    if (last && last.scope !== scope) last = undefined;
    if (!scope) return "";
    // Look up the bridge once per synchronous render, not once per marker.
    if (batch?.scope !== scope || batch.bridge !== bridge) {
      let photos = null;
      try { photos = readPhotos(bridge, scope); } catch { /* Unreadable or unverified copy. */ }
      batch = { bridge, scope, photos };
      queueMicrotask(() => { batch = undefined; });
    }
    if (!batch.photos) return "";
    // Independent module records (for example a Medical guest) may be absent
    // from the roster. They retain their own photo and their own URL checks.
    return batch.photos.has(id) ? batch.photos.get(id) : portraitSource(value);
  };
}

export const playerPortraitUrl = createPlayerPortraitReader(globalThis);
