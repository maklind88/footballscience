export function createPlayerProfileAgeHydration({
  options, win, getNow, fetchFn, getPlayerProfileAgeCacheState, setPlayerProfileAgeCacheState,
  ensurePlayerProfilesState, getRosterScope = () => null,
}) {
  let cacheScope = getRosterScope();
  let requestedScope;
  function readPlayerProfileAgeCache() {
    try {
      // The legacy cache is not account-scoped. Only standalone clients can reuse it.
      const raw = getRosterScope() === null ? win.localStorage.getItem(options.playerProfileAgeCacheStorageKey) : null;
      const parsed = raw ? JSON.parse(raw) : {};
      const sourcePlayers = parsed?.players && typeof parsed.players === "object" ? parsed.players : {};
      const players = Object.entries(sourcePlayers).reduce((result, [key, entry]) => {
        const normalizedKey = String(key || "").trim();
        if (!normalizedKey) {
          return result;
        }
        const normalizedEntry = options.normalizePlayerProfileAgeCacheEntry(entry);
        if (normalizedEntry.signature || normalizedEntry.checkedAt || normalizedEntry.birthDate || normalizedEntry.age) {
          result[normalizedKey] = normalizedEntry;
        }
        return result;
      }, {});
      return {
        schemaVersion: "football-squad-age-cache-v1",
        players,
        updatedAt: String(parsed?.updatedAt || "").trim(),
      };
    } catch {
      return { schemaVersion: "football-squad-age-cache-v1", players: {}, updatedAt: "" };
    }
  }
  function ensurePlayerProfileAgeCache() {
    const scope = getRosterScope();
    let cache = getPlayerProfileAgeCacheState();
    if (cacheScope !== scope) {
      cacheScope = scope;
      options.setPlayerProfileAgeHydrationLastFingerprint("");
      cache = null;
    }
    if (!cache) {
      cache = readPlayerProfileAgeCache();
      setPlayerProfileAgeCacheState(cache);
    }
    return cache;
  }
  function writePlayerProfileAgeCache(cache = getPlayerProfileAgeCacheState()) {
    if (!cache) {
      return;
    }
    const nextCache = {
      schemaVersion: "football-squad-age-cache-v1",
      players: cache.players && typeof cache.players === "object" ? cache.players : {},
      updatedAt: getNow(),
    };
    setPlayerProfileAgeCacheState(nextCache);
    if (getRosterScope() !== null) return;
    try {
      win.localStorage.setItem(options.playerProfileAgeCacheStorageKey, JSON.stringify(nextCache));
    } catch {
      options.logEvent("Squad age cache could not be written to local storage.");
    }
  }
  function getPlayerProfileAgeCacheEntry(player = {}, cache = ensurePlayerProfileAgeCache()) {
    const key = options.getPlayerProfileAgeCacheKey(player);
    const entry = key ? cache.players?.[key] : null;
    if (!entry) {
      return null;
    }
    const signature = options.getPlayerProfileAgeLookupSignature(player);
    if (entry.signature && entry.signature !== signature) {
      return null;
    }
    return entry;
  }

  function getPlayerProfileAgeHydrationCandidates(players = []) {
    const cache = ensurePlayerProfileAgeCache();
    const seenKeys = new Set();
    return (Array.isArray(players) ? players : [])
      .filter((player) => player?.id && player?.name)
      .filter((player) => {
        if (options.getPlayerProfileBirthDateValue(player)) {
          return false;
        }
        const cacheKey = options.getPlayerProfileAgeCacheKey(player);
        if (!cacheKey || seenKeys.has(cacheKey)) {
          return false;
        }
        const cachedEntry = getPlayerProfileAgeCacheEntry(player, cache);
        if (cachedEntry?.birthDate || cachedEntry?.birthDateCheckedAt || (cachedEntry?.checkedAt && !cachedEntry?.age)) {
          return false;
        }
        seenKeys.add(cacheKey);
        return true;
      })
      .map((player) => ({
        profileId: player.id,
        cacheKey: options.getPlayerProfileAgeCacheKey(player),
        signature: options.getPlayerProfileAgeLookupSignature(player),
        name: player.name,
        number: player.number,
        position: player.position,
      }));
  }

  function buildPlayerProfileAgeHydrationPayload(candidates = []) {
    const user = options.getCurrentPlatformUser();
    const platformStructure = options.getPlatformStructureState();
    const squadTeam = options.getPlatformTeamDisplayTeam(user, platformStructure);
    const teamName = squadTeam?.name || options.getPlatformTeamDisplayName(user, platformStructure);
    return {
      schemaVersion: "football-squad-age-hydration-request-v1",
      team: {
        id: squadTeam?.id || user?.teamId || "",
        name: teamName,
        clubId: squadTeam?.clubId || user?.clubId || "",
        clubName: user?.clubName || user?.club || "",
      },
      players: candidates.map((candidate) => ({
        profileId: candidate.profileId,
        name: candidate.name,
        number: candidate.number,
        position: candidate.position,
      })),
    };
  }

  function mergePlayerProfileAgeHydrationResult(candidates = [], payload = {}) {
    const cache = ensurePlayerProfileAgeCache();
    const now = getNow();
    const candidatesByProfileId = new Map(candidates.map((candidate) => [candidate.profileId, candidate]));
    candidates.forEach((candidate) => {
      if (!candidate.cacheKey) {
        return;
      }
      cache.players[candidate.cacheKey] = {
        ...(cache.players[candidate.cacheKey] || {}),
        signature: candidate.signature,
        checkedAt: now,
        birthDateCheckedAt: now,
        source: "squad_players",
      };
    });
    const hydratedPlayers = Array.isArray(payload?.players) ? payload.players : [];
    hydratedPlayers.forEach((entry) => {
      const profileId = String(entry?.profileId || "").trim();
      const candidate = candidatesByProfileId.get(profileId);
      if (!candidate?.cacheKey) {
        return;
      }
      const birthDate = options.normalizePlayerProfileBirthDate(entry.birthDate || entry.dateOfBirth || entry.date_of_birth);
      const age = options.normalizePlayerProfileAgeValue(entry.age);
      if (!birthDate && !age) {
        return;
      }
      cache.players[candidate.cacheKey] = {
        signature: candidate.signature,
        birthDate,
        age,
        databasePlayerId: String(entry.databasePlayerId || entry.playerId || "").trim(),
        source: String(entry.source || "squad_players").trim(),
        checkedAt: now,
        birthDateCheckedAt: now,
      };
    });
    writePlayerProfileAgeCache(cache);
    return hydratedPlayers.length > 0;
  }

  async function hydratePlayerProfileAgesOnce() {
    if (options.getHubState()?.activeWorkspaceId !== "player-profiles") return;
    const scope = getRosterScope();
    if (scope === "") return;
    requestedScope = scope;
    if (options.getPlayerProfileAgeHydrationPending()) return;
    const state = ensurePlayerProfilesState();
    const candidates = getPlayerProfileAgeHydrationCandidates(state.players);
    if (!candidates.length) {
      return;
    }
    const fingerprint = candidates.map((candidate) => `${candidate.cacheKey}:${candidate.signature}`).join(";");
    if (fingerprint && fingerprint === options.getPlayerProfileAgeHydrationLastFingerprint()) {
      return;
    }
    options.setPlayerProfileAgeHydrationLastFingerprint(fingerprint);
    options.setPlayerProfileAgeHydrationPending(true);
    try {
      const token = await options.getPlatformApiAccessToken();
      if (scope !== getRosterScope()) return;
      if (!token) {
        options.setPlayerProfileAgeHydrationLastFingerprint("");
        return;
      }
      const response = await fetchFn("/api/squad-ages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(buildPlayerProfileAgeHydrationPayload(candidates)),
      });
      const text = await response.text();
      if (scope !== getRosterScope()) return;
      let payload = {};
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = {};
        }
      }
      if (!response.ok || payload?.ok === false) {
        options.setPlayerProfileAgeHydrationLastFingerprint("");
        return;
      }
      const didHydrate = mergePlayerProfileAgeHydrationResult(candidates, payload);
      if (didHydrate && options.getHubState()?.activeWorkspaceId === "player-profiles") {
        options.renderPlayerProfilesRosterListOnly();
      }
    } catch {
      options.setPlayerProfileAgeHydrationLastFingerprint("");
    } finally {
      options.setPlayerProfileAgeHydrationPending(false);
      if (scope !== requestedScope && requestedScope === getRosterScope() && options.getHubState()?.activeWorkspaceId === "player-profiles") {
        queuePlayerProfileAgeHydration();
      }
    }
  }

  function queuePlayerProfileAgeHydration() {
    win.clearTimeout(options.getPlayerProfileAgeHydrationTimer());
    const scope = getRosterScope();
    const timer = win.setTimeout(() => {
      options.setPlayerProfileAgeHydrationTimer(0);
      if (scope === getRosterScope()) hydratePlayerProfileAgesOnce();
    }, 80);
    options.setPlayerProfileAgeHydrationTimer(timer);
  }

  return {
    readPlayerProfileAgeCache, ensurePlayerProfileAgeCache, writePlayerProfileAgeCache,
    getPlayerProfileAgeCacheEntry, getPlayerProfileAgeHydrationCandidates,
    buildPlayerProfileAgeHydrationPayload, mergePlayerProfileAgeHydrationResult,
    hydratePlayerProfileAgesOnce, queuePlayerProfileAgeHydration,
  };
}
