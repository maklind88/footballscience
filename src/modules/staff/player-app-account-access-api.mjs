const endpoint = "/api/player-account-requests?view=accounts";

export function createPlayerAppAccountAccessApi({ win }) {
  async function request(body, { signal, isCurrent }) {
    const current = () => !signal.aborted && isCurrent();
    if (!current()) return null;
    try {
      const token = await win.platformAuthStore?.getAccessToken?.();
      if (!current()) return null;
      if (!token) throw new Error("Player App access is unavailable.");

      const response = await win.fetch(endpoint, {
        method: body ? "PATCH" : "GET",
        cache: "no-store",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      });
      if (!current()) return null;
      const result = await response.json();
      if (!current()) return null;
      if (!response.ok || result?.ok !== true) throw new Error("Player App access is unavailable.");
      return result;
    } catch (error) {
      if (!current()) return null;
      throw error;
    }
  }

  async function readLink(playerId, context) {
    const result = await request(null, context);
    if (!result) return null;
    if (!Array.isArray(result.accounts)) throw new Error("Invalid linked account list.");

    const links = result.accounts.filter((account) => account?.playerId === playerId);
    if (!links.length) return null;
    const { userId, linkedAt } = links[0];
    if (links.length !== 1 || typeof userId !== "string" || !userId ||
        typeof linkedAt !== "string" || !Number.isFinite(Date.parse(linkedAt))) {
      throw new Error("Invalid linked account.");
    }

    return { playerId, userId, linkedAt };
  }

  async function revokeLink({ playerId, userId, linkedAt }, context) {
    const result = await request({ action: "revoke", playerId, userId, linkedAt }, context);
    return result !== null;
  }

  return { readLink, revokeLink };
}
