import { createPlayerAppAccountAccessApi } from "../staff/player-app-account-access-api.mjs";

export function createSquadArchiveAccountOption({
  win, getReviewerKey, getScope, isSquadActive, flushWrites, getAuthToken, rosterKey,
}) {
  const accountAccess = createPlayerAppAccountAccessApi({ win });
  const rosterUrl = `/api/app-state?keys=${encodeURIComponent(rosterKey)}&fresh=1`;

  return ({ id: playerId, archiveVersion = 0 }) => {
    const reviewerKey = getReviewerKey();
    const scope = getScope();
    if (!reviewerKey || !scope || !isSquadActive()) return null;

    const controller = new AbortController();
    const { signal } = controller;
    const isCurrent = () => !signal.aborted && isSquadActive()
      && getReviewerKey() === reviewerKey && getScope() === scope;
    const close = () => controller.abort();
    win.addEventListener("platform:user-change", () => { if (!isCurrent()) close(); }, { signal });
    const requestContext = { signal, isCurrent };

    async function isArchiveSaved() {
      try {
        await flushWrites();
        if (!isCurrent()) return false;
        const token = await getAuthToken();
        if (!isCurrent() || !token) return false;
        const response = await win.fetch(rosterUrl, {
          cache: "no-store",
          redirect: "error",
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
        });
        if (!response.ok || !isCurrent()) return false;
        const result = await response.json();
        const roster = result?.ok === true && typeof result.entries?.[rosterKey] === "string"
          ? JSON.parse(result.entries[rosterKey]) : null;
        return isCurrent() && Array.isArray(roster?.players) && Array.isArray(roster.archivedPlayers)
          && !roster.players.some((player) => player?.id === playerId)
          && roster.archivedPlayers.some((player) => player?.id === playerId
            && player.archivedAt && player.archiveVersion === archiveVersion + 1);
      } catch {
        return false;
      }
    }

    async function revoke(link) {
      if (!await isArchiveSaved()) return "archive-unconfirmed";
      try {
        return await accountAccess.revokeLink(link, requestContext) ? "revoked" : "revoke-unconfirmed";
      } catch {
        return "revoke-unconfirmed";
      }
    }

    return {
      signal,
      close,
      isCurrent,
      readLink: () => accountAccess.readLink(playerId, requestContext),
      revoke,
    };
  };
}
