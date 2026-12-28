import { noticeRows } from "./home-notice-rows.mjs";
import { createHomeReflections } from "./home-reflections.mjs";
import { createCoachReviewReader } from "./coach-review-reader.mjs";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

// Private previews live only in this login. No clinical or reflection text goes to storage.
export function createRoleNotices({ api, scope, onChange }) {
  const { doc } = api;
  const win = doc.defaultView;
  const auth = () => win.platformAuthStore;
  let current;
  const isCurrent = state => state && state === current && scope() === state.owner
    && api.getUser()?.role === state.role && auth()?.getCurrentUser?.()?.id === state.userId;

  function reset() {
    if (!current) return;
    win.clearTimeout(current.timer);
    current.controller.abort();
    current = null;
    reflections.reset();
    reader.reset();
  }

  async function request(state, path, date, body, readers = false) {
    if (!isCurrent(state)) throw new Error("Account changed");
    const token = await auth().getAccessToken();
    if (!token || !isCurrent(state)) throw new Error("Account changed");
    const query = new URLSearchParams({ teamId: state.localTeamId });
    if (date) query.set("date", date);
    if (readers) query.set("view", "coaches");
    const response = await win.fetch(path + "?" + query, {
      method: body ? "POST" : "GET", cache: "no-store", credentials: "omit", redirect: "error",
      signal: AbortSignal.any([state.controller.signal, AbortSignal.timeout(18000)]),
      headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
      ...(body && { body: JSON.stringify({ ...body, teamId: state.teamId, date }) }),
    });
    if (!response.ok) throw Object.assign(new Error("Service unavailable"), { status: response.status });
    const data = await response.json();
    if (!isCurrent(state) || !data?.ok || data.userId !== state.userId || !data.teamId
      || (state.teamId && data.teamId !== state.teamId)) throw new Error("Unconfirmed team");
    return data;
  }

  const reflections = createHomeReflections({
    doc,
    request: (date, body) => request(current, "/api/session-reflections", date, body),
    onSaved(date, mode) {
      if (!isCurrent(current)) return;
      current.notices = current.notices.filter(row => {
        if (row.kind !== "training-review" || row.date !== date) return true;
        row[mode === "personal" ? "personalPending" : "teamPending"] = false;
        return row.personalPending || row.teamPending;
      });
      current.version++;
      onChange();
      void refresh();
    },
  });

  const reader = createCoachReviewReader({
    doc,
    read: date => request(current, "/api/session-reflections", date, undefined, true),
    onDenied() {
      if (!isCurrent(current)) return;
      current.canReadCoaches = false;
      current.version++;
      onChange();
    },
  });
  win.addEventListener("pagehide", reader.reset);

  async function refresh(minAge = 0) {
    const state = current;
    if (!isCurrent(state) || state.busy || Date.now() - state.started < minAge) return;
    state.busy = true;
    const version = state.version;
    state.started = Date.now();
    win.clearTimeout(state.timer);
    let delay = 120000;
    try {
      const data = await request(state, "/api/home-notices");
      if (version !== state.version) return;
      if (data.role !== state.role || !Array.isArray(data.notices)) throw new Error("Role changed");
      state.teamId = data.teamId;
      state.today = data.today;
      state.notices = data.notices;
      state.canReflect = data.canReflect === true;
      state.canReadCoaches = data.canReadCoaches === true;
      const { write, read } = access();
      if (!write) reflections.reset();
      if (!read) reader.reset();
      state.partial = Boolean(data.partial);
      delay = Math.max(5000, Math.min(delay, Number(data.refreshMs) || delay));
      if (Number.isFinite(data.trainingRefreshMs) && (state.canReflect || state.notices.some(row => row.kind === "idp-training"))) {
        delay = Math.min(delay, Math.max(250, data.trainingRefreshMs));
      }
    } catch (error) {
      if (!isCurrent(state)) return;
      state.canReadCoaches = false;
      if ([401, 403].includes(error.status)) {
        state.canReflect = false;
        reflections.reset();
      }
      reader.reset();
      state.notices = state.canReflect ? state.notices.filter(row => row.kind === "training-review") : [];
      state.partial = true;
      delay = 45000;
    } finally {
      if (isCurrent(state)) {
        state.busy = state.loading = false;
        if (state.version !== version || state.pushPending) {
          state.pushPending = false;
          void refresh();
        }
        else {
          state.timer = win.setTimeout(() => {
            state.timer = null;
            if (!doc.hidden && isCurrent(state)) void refresh();
          }, delay);
          onChange();
        }
      }
    }
  }

  function rows() {
    if (!isCurrent(current)) reset();
    const owner = scope();
    if (!owner || !auth()?.getAccessToken || auth().isDevMode?.()) return [];
    if (!current) {
      const [userId, localTeamId] = JSON.parse(owner);
      if (!localTeamId || auth().getCurrentUser?.()?.id !== userId) return [];
      current = { owner, userId, localTeamId, role: api.getUser().role, version: 0, loading: true, notices: [],
        teamId: uuid.test(localTeamId) ? localTeamId : null, controller: new AbortController(), started: 0 };
      void refresh();
    }
    const active = api.getActive();
    if (active === "home" && current.active && current.active !== active) void refresh();
    current.active = active;
    return noticeRows(current, api);
  }

  function access() {
    if (!isCurrent(current)) return {};
    return { write: current.canReflect && api.getWorkspaces().some(w => w.id === "session-planner"),
      read: current.canReadCoaches && auth().canPreviewWorkspaces?.(api.getUser()) === false };
  }
  win.addEventListener("platform:user-change", () => {
    if (!isCurrent(current)) reset();
    queueMicrotask(onChange);
  });
  win.addEventListener("fs:idp-training-changed", () => {
    if (!isCurrent(current) || (!current.busy && !current.notices.some(row => row.kind === "idp-training"))) return;
    // Invalidate any in-flight snapshot and ask IDP which proposals still need a decision.
    current.version++;
    current.notices = current.notices.filter(row => row.kind !== "idp-training");
    onChange();
    void refresh();
  });
  win.addEventListener("idp:player-feedback-read", ({ detail }) => {
    if (!isCurrent(current) || (!current.busy && !current.notices.some(row => row.kind === "reflections"))) return;
    // A response already on its way may predate the confirmed IDP receipt.
    current.version++;
    const { playerId, userId, teamId } = detail || {};
    if (playerId && userId === current.userId && teamId && (teamId === current.localTeamId || teamId === current.teamId)) {
      // IDP has confirmed there is nothing left to read for this player only.
      current.notices = current.notices.flatMap(row => {
        if (row.kind !== "reflections" || !Array.isArray(row.playerIds) || row.playerIds.length !== row.count) return [row];
        const playerIds = row.playerIds.filter(id => id !== playerId);
        if (playerIds.length !== row.count - 1) return [row];
        return playerIds.length ? [{ ...row, playerIds, count: playerIds.length }] : [];
      });
      onChange();
    }
    void refresh();
  });
  win.addEventListener("online", () => refresh());
  win.navigator.serviceWorker?.addEventListener?.("message", event => {
    if (!event.source || event.source !== win.navigator.serviceWorker.controller ||
        event.data?.type !== "staff-notices-changed" || doc.hidden || !isCurrent(current)) return;
    if (current.busy) current.pushPending = true;
    else void refresh();
  });
  win.addEventListener("focus", () => refresh(10000));
  doc.addEventListener("visibilitychange", () => {
    if (!doc.hidden) void refresh(current?.timer ? 2000 : 0);
  });
  return {
    rows, checkOnOpen: () => refresh(15000),
    status() {
      const { read, write } = access();
      return { canReflect: write, canReadCoaches: read, loading: current?.loading, partial: current?.partial };
    },
    reflect(date) {
      if (access().write) return reflections.open(date);
    },
    reviewCoaches() {
      if (access().read) return reader.open();
    },
  };
}
