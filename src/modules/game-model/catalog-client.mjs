const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const focusDatePattern = /^\d{4}-\d{2}-\d{2}$/;

function validateCatalog(catalog, scope) {
  if (!uuidPattern.test(catalog.teamId) || (scope.teamId && scope.teamId !== catalog.teamId) || !Array.isArray(catalog.items)) {
    throw new Error("The Game Model catalogue could not be read for this team.");
  }
}

export function createGameModelCatalogClient({ request, getAuthToken, getCurrentUser, getActiveTeam }) {
  let snapshot = null;
  let pending = null;

  function currentScope() {
    const userId = String(getCurrentUser()?.id || "");
    const activeTeamId = String(getActiveTeam()?.id || "");
    const teamId = uuidPattern.test(activeTeamId) ? activeTeamId : "";
    return { userId, teamId, key: userId ? `${userId}:${activeTeamId}` : "" };
  }

  function getSnapshot() {
    return snapshot?.scope === currentScope().key ? snapshot.catalog : null;
  }

  async function send(url, options, scope) {
    const token = await getAuthToken();
    if (!token || !scope.userId || currentScope().key !== scope.key) {
      throw new Error("Sign in to open Game Model.");
    }
    const response = await request(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...options?.headers },
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null);
    if (currentScope().key !== scope.key) throw new Error("Your active team changed.");
    if (!response.ok || !payload?.ok) {
      const error = new Error(payload?.reason || "Game Model could not be reached. Try again.");
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function getCatalog(includeSkills = false) {
    const scope = currentScope();
    if (pending?.scope === scope.key) {
      if (!includeSkills || pending.includeSkills) return pending.promise;
      return pending.promise.then(() => {
        if (scope.key !== currentScope().key) throw new Error("Your active team changed.");
        return getCatalog(true);
      });
    }
    const params = new URLSearchParams();
    if (scope.teamId) params.set("teamId", scope.teamId);
    if (includeSkills) params.set("includeSkills", "1");
    const path = params.size ? `/api/game-model?${params}` : "/api/game-model";
    const promise = send(path, {}, scope).then(async (catalog) => {
      validateCatalog(catalog, scope);
      if (includeSkills) {
        const { mergeSkillEdits } = await import("./skill-index.mjs");
        if (scope.key !== currentScope().key) throw new Error("Your active team changed.");
        catalog.technicalSkills = mergeSkillEdits(catalog.skillEdits);
      }
      snapshot = { scope: scope.key, catalog };
      return catalog;
    }).finally(() => {
      if (pending?.promise === promise) pending = null;
    });
    pending = { scope: scope.key, includeSkills, promise };
    return promise;
  }

  async function getSessionCatalog(focusDate, activityId) {
    const scope = currentScope();
    if (!focusDatePattern.test(focusDate)) throw new Error("Choose a session date.");
    const params = new URLSearchParams({ focusDate, includePlayers: "1" });
    if (scope.teamId) params.set("teamId", scope.teamId);
    if (activityId) params.set("activityId", activityId);
    const catalog = await send(`/api/game-model?${params}`, {}, scope);
    validateCatalog(catalog, scope);
    const schedule = catalog.focusSchedule;
    if (schedule?.date !== focusDate || !Array.isArray(schedule.activities)
        || (schedule.activityId !== null && !schedule.activities.some(({ id }) => id === schedule.activityId))
        || (activityId && schedule.activityId !== null && schedule.activityId !== activityId) || !Array.isArray(catalog.positionFocuses)
        || (schedule.activityId === null && catalog.positionFocuses.length)) {
      throw new Error("Position focus could not be read for the selected session.");
    }
    if (catalog.focusPlayers !== undefined || catalog.playerFocuses !== undefined) {
      const { focusPlayers, playerFocuses } = catalog;
      if (!schedule.activityId || !Array.isArray(focusPlayers) || !Array.isArray(playerFocuses)
        || focusPlayers.some(row => typeof row?.id !== "string" || !row.id.trim() || row.id.length > 193
          || typeof row.name !== "string" || !row.name.trim() || !row.positionId || typeof row.linked !== "boolean")
        || new Set(focusPlayers.map(row => row.id)).size !== focusPlayers.length
        || playerFocuses.some(row => !Array.isArray(row?.items) || !focusPlayers.some(player =>
          row.playerId === player.id && row.positionId === player.positionId))) {
        throw new Error("Player focus could not be read for the selected session.");
      }
    }
    return catalog;
  }

  async function saveItem(item, teamId) {
    const scope = currentScope();
    const current = getSnapshot();
    if (!current?.canEdit || current.teamId !== teamId) {
      throw new Error("Reload Game Model for your active team.");
    }
    // A read started before this edit must settle before the new row is cached.
    if (pending?.scope === scope.key) await pending.promise;
    // Editing wording or archiving a row must not opt a team out of future
    // catalogue updates. A changed selection (including []) still saves.
    const before = current.items.find((entry) => entry.id === item.id);
    const outgoing = { ...item };
    if (before?.kind === "individual-action" && !uuidPattern.test(item.id) && before.revision === item.revision
      && Array.isArray(before.technicalSkillIds) && Array.isArray(item.technicalSkillIds)
      && before.technicalSkillIds.length === item.technicalSkillIds.length
      && before.technicalSkillIds.every((id, index) => id === item.technicalSkillIds[index])) {
      delete outgoing.technicalSkillIds;
    }
    const result = await send("/api/game-model", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teamId, item: outgoing }),
    }, scope);
    const latest = getSnapshot();
    if (latest?.teamId === teamId) {
      const items = latest.items.filter((entry) => entry.id !== result.item.id).concat(result.item);
      snapshot = { scope: scope.key, catalog: { ...latest, items } };
    }
    return result;
  }

  async function saveSkill(skill, teamId) {
    const scope = currentScope();
    if (pending?.scope === scope.key) await pending.promise;
    const current = getSnapshot();
    if (scope.key !== currentScope().key || !current?.canEdit || current.teamId !== teamId) {
      throw new Error("Reload Game Model for your active team.");
    }
    const result = await send("/api/game-model", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teamId, skill }),
    }, scope);
    if (result.skill?.id !== skill.id || result.skill.revision !== skill.revision + 1) {
      throw new Error("The saved skill could not be verified.");
    }
    const latest = getSnapshot();
    if (latest?.teamId === teamId && latest.technicalSkills) {
      const technicalSkills = latest.technicalSkills.map((entry) => entry.id === skill.id ? result.skill : entry);
      snapshot = { scope: scope.key, catalog: { ...latest, technicalSkills } };
    }
    return result;
  }

  async function savePositionFocus(positionFocus, teamId) {
    const scope = currentScope();
    const current = getSnapshot();
    if (!current?.canEdit || current.teamId !== teamId || !Array.isArray(current.positionFocuses)) {
      throw new Error("Reload Game Model for your active team.");
    }
    if (pending?.scope === scope.key) await pending.promise;
    const result = await send("/api/game-model", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teamId, positionFocus }),
    }, scope);
    const saved = result.positionFocus;
    if (saved?.positionId !== positionFocus.positionId || !Array.isArray(saved.items)) {
      throw new Error("Game Model returned a different position.");
    }
    const latest = getSnapshot();
    if (latest?.teamId === teamId) {
      const positionFocuses = latest.positionFocuses.filter(({ positionId }) => positionId !== saved.positionId).concat(saved);
      snapshot = { scope: scope.key, catalog: { ...latest, positionFocuses } };
    }
    return result;
  }

  async function saveSessionPositionFocus(positionFocus, teamId, focusDate, activityId) {
    const scope = currentScope();
    if (!focusDatePattern.test(focusDate) || !activityId || !uuidPattern.test(teamId) || (scope.teamId && scope.teamId !== teamId)) {
      throw new Error("Reload position focus for the selected session.");
    }
    const result = await send("/api/game-model", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teamId, focusDate, activityId, positionFocus }),
    }, scope);
    if (result.activityId !== activityId || result.positionFocus?.positionId !== positionFocus.positionId
        || result.positionFocus?.playerId !== positionFocus.playerId
        || !Array.isArray(result.positionFocus.items)) {
      throw new Error("Game Model returned a different session or position.");
    }
    return result;
  }

  return { getCatalog: () => getCatalog(), getSkillsCatalog: () => getCatalog(true),
    getSessionCatalog, getSnapshot, saveItem, saveSkill, savePositionFocus, saveSessionPositionFocus,
    getScopeKey: () => currentScope().key };
}
