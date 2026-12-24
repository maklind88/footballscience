const feeds = [
  { path: "/api/idp", query: { action: "player-history" }, playerKey: "playerId", label: "IDP" },
  { path: "/api/video-analysis", query: { action: "player-clip-history" },
    archivedQuery: { action: "player-clip-history", view: "archived" }, playerKey: "recipientId", label: "Shared clips", squadOnly: true },
  { path: "/api/performance-load-plan", query: { view: "player-history" }, archivedQuery: { view: "archived-player-history" },
    playerKey: "playerId", label: "Player App check-ins", squadOnly: true },
];

export const squadHistoryPageSize = 80;

function createFeedState(scope, playerId, squadMember, archived) {
  return {
    scope, playerId, squadMember, archived, entries: new Map(), limit: squadHistoryPageSize, request: null,
    sources: feeds.filter((feed) => squadMember || !feed.squadOnly)
      .map((feed) => ({ ...feed, nextCursor: null, status: "idle" })),
  };
}

export function createSquadPlayerActivityFeed({ getScope, getAuthToken, onChange, fetchImpl = globalThis.fetch }) {
  let current;

  const isCurrent = (state) => current === state && getScope() === state.scope;

  function open(playerId, squadMember = true, archived = false) {
    const scope = getScope();
    if (current && current.playerId === playerId && current.scope === scope &&
        current.squadMember === squadMember && current.archived === archived) return;
    current?.request?.abort();
    current = playerId && scope ? createFeedState(scope, playerId, squadMember, archived) : null;
    if (current) void load(current, current.sources);
  }

  function snapshot(playerId) {
    if (!current || current.playerId !== playerId || !isCurrent(current)) return {};
    return {
      activity: [...current.entries.values()],
      limit: current.limit,
      loading: Boolean(current.request),
      failedSources: current.sources.filter(({ status }) => status === "error").map(({ label }) => label),
      limitedFeedback: current.sources.some(({ limitedFeedback }) => limitedFeedback),
      feedbackUnavailable: current.sources.some(({ feedbackUnavailable }) => feedbackUnavailable),
      hasOlderActivity: current.sources.some(({ nextCursor }) => Boolean(nextCursor)),
    };
  }

  async function readPage(state, source, token, signal) {
    const params = state.archived && source.archivedQuery ? source.archivedQuery : source.query;
    const query = new URLSearchParams({ ...params, [source.playerKey]: state.playerId });
    if (source.nextCursor) query.set("cursor", source.nextCursor);
    try {
      const response = await fetchImpl(`${source.path}?${query}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      });
      if (!isCurrent(state) || signal.aborted) return;
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        source.status = "denied";
        source.nextCursor = null;
        source.limitedFeedback = false;
        source.feedbackUnavailable = false;
        for (const [id, entry] of state.entries) {
          if (entry.feedPath === source.path) state.entries.delete(id);
        }
        return;
      }
      if (!response.ok) throw new Error("History source unavailable");
      const result = await response.json();
      if (!isCurrent(state) || signal.aborted) return;
      if (result?.ok !== true || !Array.isArray(result.events)) throw new Error("Invalid history response");
      for (const entry of result.events) {
        if (typeof entry?.id !== "string" || !entry.id || !["idp", "player-app"].includes(entry.source)) continue;
        const { id, kind, title, createdAt, actorId, summary } = entry;
        state.entries.set(`${source.path}:${id}`, {
          id, source: entry.source, kind, title, createdAt, actorId, summary, feedPath: source.path,
        });
      }
      const cursor = result.nextCursor;
      source.nextCursor = typeof cursor === "string" && cursor.length <= 2048 && cursor !== source.nextCursor ? cursor : null;
      source.limitedFeedback = result.feedback?.limited === true;
      source.feedbackUnavailable = result.feedback?.status === "unavailable";
      source.status = "ready";
    } catch {
      if (isCurrent(state) && !signal.aborted) source.status = "error";
    }
  }

  async function load(state, sources, { extend = false } = {}) {
    if (!isCurrent(state) || state.request) return;
    if (extend) state.limit += squadHistoryPageSize;
    if (!sources.length || typeof getAuthToken !== "function") {
      onChange(state.playerId);
      return;
    }
    const request = new AbortController();
    state.request = request;
    try {
      const token = await getAuthToken();
      if (!token || !isCurrent(state) || request.signal.aborted) return;
      onChange(state.playerId);
      await Promise.all(sources.map((source) => readPage(state, source, token, request.signal)));
    } catch {
      if (isCurrent(state) && !request.signal.aborted) {
        sources.forEach((source) => { source.status = "error"; });
      }
    } finally {
      if (isCurrent(state)) {
        state.request = null;
        onChange(state.playerId);
      }
    }
  }

  function loadOlder() {
    if (current) return load(current, current.sources.filter(({ nextCursor }) => Boolean(nextCursor)), { extend: true });
  }

  function retry() {
    if (current) return load(current, current.sources.filter(({ status }) => status === "error"));
  }

  return { open, snapshot, loadOlder, retry };
}
