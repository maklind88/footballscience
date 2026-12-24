import { normalizeSquadAvailabilityPeriod } from "./squad-availability-period.mjs";

const initialState = { status: "idle", seasons: [], selectedId: "" };
const canonicalTeamId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function readSeasons(rows) {
  if (!Array.isArray(rows)) throw new Error("Invalid season catalogue.");
  const byId = new Map();
  for (const { id, label, startsOn, endsOn } of rows) {
    if (typeof id !== "string" || !id.trim() || typeof label !== "string" || !label.trim()
      || !normalizeSquadAvailabilityPeriod({ startDate: startsOn, endDate: endsOn }) || byId.has(id)) {
      throw new Error("Invalid team season.");
    }
    byId.set(id, { id, label, startsOn, endsOn });
  }
  return [...byId.values()].sort((a, b) => b.startsOn.localeCompare(a.startsOn) || a.label.localeCompare(b.label));
}

export function createSquadArchiveSeasons({ getScope, getTeamId, getAuthToken, fetchImpl, onChange }) {
  let scope = "";
  let state = initialState;
  let request;

  function snapshot() {
    const nextScope = getScope();
    if (scope !== nextScope) {
      request?.abort();
      request = undefined;
      scope = nextScope;
      state = initialState;
    }
    return state;
  }

  function select(id) {
    const current = snapshot();
    if (id === current.selectedId || (id !== "" && !current.seasons.some((season) => season.id === id))) return false;
    state = { ...current, selectedId: id };
    return true;
  }

  function selected() {
    const { selectedId, seasons } = snapshot();
    return seasons.find(({ id }) => id === selectedId);
  }

  async function refresh({ force = false } = {}) {
    const current = snapshot();
    if (!scope || request || (!force && current.status !== "idle")) return false;
    const expectedScope = scope;
    const teamId = getTeamId();
    const controller = new AbortController();
    request = controller;
    state = { ...current, status: "loading" };
    const stillCurrent = () => request === controller && getScope() === expectedScope;
    try {
      const token = await getAuthToken?.();
      if (!stillCurrent()) return false;
      if (!token) throw new Error("The season catalogue requires a staff session.");
      const response = await fetchImpl("/api/team-seasons", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
      });
      const result = await response.json();
      if (!stillCurrent()) return false;
      if (!response.ok || result?.ok !== true || typeof result.team?.id !== "string"
        || (canonicalTeamId.test(teamId) && result.team.id !== teamId)) throw new Error("Team seasons are unavailable.");
      const seasons = readSeasons(result.seasons);
      state = {
        status: "ready",
        seasons,
        selectedId: seasons.some(({ id }) => id === state.selectedId) ? state.selectedId : "",
      };
    } catch {
      if (!stillCurrent()) return false;
      state = { ...state, status: "error" };
    } finally {
      if (request === controller) request = undefined;
    }
    const before = current.seasons.find(({ id }) => id === current.selectedId);
    const after = state.seasons.find(({ id }) => id === state.selectedId);
    onChange(JSON.stringify(before) !== JSON.stringify(after));
    return true;
  }

  return { refresh, select, selected, snapshot };
}
