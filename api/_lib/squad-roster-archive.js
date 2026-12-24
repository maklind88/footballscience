const lifecycleTypes = new Set(["roster-archived", "roster-restored"]);
const legacyRemovalTypes = new Set(["player-removed", "player-deleted", "player-archived"]);

function exactPlayerId(player) {
  const id = player?.id;
  return typeof id === "string" && id === id.trim() ? id : "";
}

function archiveVersion(player) {
  const version = player?.archiveVersion;
  return Number.isSafeInteger(version) && version > 0 ? version : 0;
}

function indexPlayers(players) {
  const index = new Map();
  for (const player of Array.isArray(players) ? players : []) {
    const id = exactPlayerId(player);
    if (id) index.set(id, index.has(id) ? null : player);
  }
  return index;
}

function hasSquadArchiveHistory(state) {
  return Boolean(state?.archivedPlayers?.length ||
    (Array.isArray(state?.players) && state.players.some((player) => archiveVersion(player))));
}

function invalidTransition(reason = "Squad archive must use an established player and the next archive version.") {
  return { ok: false, status: 400, reason };
}

function isUtcTimestamp(value) {
  return typeof value === "string" && value.endsWith("Z") && Number.isFinite(Date.parse(value));
}

function isSquadMember(player) {
  return player?.countsInSquad !== false && (!player.rosterType || player.rosterType === "squad");
}

function reconcileSquadArchive(existing, incoming, {
  actor, removedIds = new Set(), stale = false, now = new Date().toISOString(),
} = {}) {
  const previousActive = indexPlayers(existing?.players);
  const previousArchived = indexPlayers(existing?.archivedPlayers);
  const nextActive = indexPlayers(incoming.players);
  const active = new Map();
  const archived = new Map(previousArchived);
  const protectedIds = new Set(previousArchived.keys());
  const keepExistingActive = new Set();
  const events = [];
  const canManage = actor?.role === "admin" && actor.appMetadataRole === "admin" && actor.status === "active";
  const unauthorized = { ok: false, status: 403, reason: "Only platform admins can archive or restore Squad players." };

  if ([...previousArchived.values()].some((player) => !player || !archiveVersion(player))) {
    return { ok: false, status: 409, reason: "The stored Squad archive could not be verified." };
  }
  if (Object.hasOwn(incoming, "archivedPlayers") && !Array.isArray(incoming.archivedPlayers)) {
    return invalidTransition("The Squad archive must be a list of players.");
  }
  const archiveClaims = incoming.archivedPlayers || [];
  const nextArchived = indexPlayers(archiveClaims);
  if (nextArchived.size !== archiveClaims.length || [...nextArchived.values()].some((claim) => !claim)) {
    return invalidTransition("Each archived Squad player must have a unique ID.");
  }

  function recordMove(type, player, from, to) {
    const actorName = [actor.firstName, actor.lastName].filter(Boolean).join(" ") || "Staff";
    events.push({
      id: `${type}:${player.id}:${player.archiveVersion}`,
      type,
      playerId: player.id,
      playerName: player.name,
      actor: actorName,
      summary: type === "roster-archived" ? `${player.name} archived` : `${player.name} restored to Squad Room`,
      changes: [{ field: "Roster membership", from, to }],
      createdAt: now,
    });
  }

  for (const [id, claim] of nextArchived) {
    const previous = previousArchived.get(id) || previousActive.get(id);
    const version = archiveVersion(claim);
    // Replayed snapshots may still contain a previous incarnation of this membership.
    if (previous && version > 0 && version <= archiveVersion(previous)) continue;
    if (!previous && stale) continue;
    if (!previous || previousArchived.has(id) || nextActive.has(id) ||
        version !== archiveVersion(previous) + 1 || !isUtcTimestamp(claim.archivedAt)) return invalidTransition();
    if (!isSquadMember(previous) || removedIds.has(id)) {
      return invalidTransition("Only active Squad members can be archived.");
    }
    if (!canManage) return unauthorized;
    const player = { ...previous, archiveVersion: version, archivedAt: now };
    archived.set(id, player);
    protectedIds.add(id);
    recordMove("roster-archived", player, "Active", "Archived");
  }

  for (const [id, previous] of previousArchived) {
    const claim = nextActive.get(id);
    if (!claim || archiveVersion(claim) <= archiveVersion(previous)) continue;
    if (nextArchived.has(id) || previousActive.has(id) ||
        archiveVersion(claim) !== archiveVersion(previous) + 1 || claim.archivedAt) return invalidTransition();
    if (!isSquadMember(previous) || removedIds.has(id)) {
      return invalidTransition("Only archived Squad members can be restored.");
    }
    if (!canManage) return unauthorized;
    const { archivedAt, ...profile } = previous;
    const player = { ...profile, archiveVersion: claim.archiveVersion };
    archived.delete(id);
    active.set(id, player);
    recordMove("roster-restored", player, "Archived", "Active");
  }

  for (const [id, previous] of previousActive) {
    if (!archiveVersion(previous)) continue;
    protectedIds.add(id);
    if (archived.has(id)) continue;
    const claim = nextActive.get(id);
    if (!claim || archiveVersion(claim) !== archiveVersion(previous) || claim.archivedAt) {
      keepExistingActive.add(id);
    }
  }

  const players = incoming.players.filter((player) => {
    const id = String(player?.id || "").trim();
    return !archived.has(id) && !active.has(id) && !keepExistingActive.has(id) &&
      (!protectedIds.has(id) || exactPlayerId(player) === id);
  });
  // archiveVersion is server-owned. A normal profile save cannot create or advance it.
  if (players.some((player) => archiveVersion(player) > archiveVersion(previousActive.get(exactPlayerId(player))))) {
    return invalidTransition();
  }

  const previousEvents = (Array.isArray(existing?.changeLog) ? existing.changeLog : [])
    .filter((entry) => lifecycleTypes.has(entry?.type));
  const lifecycleEventIds = new Set([...previousEvents, ...events].map(({ id }) => id));
  const filterChangeLog = (changeLog) => (Array.isArray(changeLog) ? changeLog : []).filter((entry) =>
    !lifecycleTypes.has(entry?.type) &&
    !lifecycleEventIds.has(entry?.id) &&
    !previousArchived.has(String(entry?.playerId || "").trim()) &&
    !(legacyRemovalTypes.has(entry?.type) && protectedIds.has(String(entry?.playerId || "").trim()))
  );

  const normalizedPlayers = players.map((player) => {
    if (!player || typeof player !== "object" || Array.isArray(player)) return player;
    if (!Object.hasOwn(player, "archivedAt") && !Object.hasOwn(player, "archiveVersion")) return player;
    const { archivedAt, archiveVersion: version, ...profile } = player;
    return archiveVersion(player) ? { ...profile, archiveVersion: version } : profile;
  });
  return { ok: true, active, archived, protectedIds, keepExistingActive, players: normalizedPlayers, events, filterChangeLog };
}

module.exports = { hasSquadArchiveHistory, reconcileSquadArchive };
