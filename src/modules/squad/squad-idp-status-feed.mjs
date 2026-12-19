import { createIdpApiService } from "../idp/services/idp-api-service.mjs";

const refreshIntervalMs = 30_000;

export function createSquadIdpStatusFeed({ getScope, getAuthToken, getSquadState, onUpdate }) {
  const api = createIdpApiService({ getAuthToken });
  let current;

  function getScopedFeed() {
    const scope = getScope();
    if (!current || current.scope !== scope) {
      current = { scope, payload: null, squadPlayers: null, statuses: new Map(), checkedAt: 0, loading: false };
    }
    return current;
  }

  function getStatuses() {
    const feed = getScopedFeed();
    if (feed.payload) {
      const state = getSquadState() || {};
      if (feed.squadPlayers !== state.players) {
        feed.statuses = feed.getStatuses(feed.payload, state);
        feed.squadPlayers = state.players;
      }
    }
    return feed.statuses;
  }

  async function refresh({ force = false } = {}) {
    const feed = getScopedFeed();
    if (!feed.scope || feed.loading || (!force && Date.now() - feed.checkedAt < refreshIntervalMs)) return;
    feed.loading = true;
    try {
      const [payload, { getIdpDashboardStatuses }] = await Promise.all([
        api.loadDashboard(),
        import("../idp/idp-actions.mjs"),
      ]);
      if (getScopedFeed() !== feed) return;
      feed.getStatuses = getIdpDashboardStatuses;
      feed.payload = payload;
      feed.squadPlayers = null;
      onUpdate();
    } catch {
      if (getScopedFeed() !== feed || !feed.payload) return;
      feed.payload = null;
      feed.statuses = new Map();
      onUpdate();
    } finally {
      feed.loading = false;
      feed.checkedAt = Date.now();
    }
  }

  return { refresh, getStatuses };
}
