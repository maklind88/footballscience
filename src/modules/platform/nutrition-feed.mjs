import { fetchNutritionUpdates } from "../nutrition/api.mjs";

// One feed per granted staff scope, shared by the platform bell and the
// planner. The planner fetches the full document only on revision changes.
export function createNutritionFeed({
  win, actorId, teamId, getAuthToken, isCurrent, revoke, openWorkspace,
  read = fetchNutritionUpdates,
}) {
  const controller = new AbortController();
  const { signal } = controller;
  let snapshot, timer, subscriber, targetId, busy = false, errors = 0;
  const current = () => !signal.aborted && isCurrent();
  const publish = rows => win.dispatchEvent(new win.CustomEvent("platform:nutrition-notices", {
    detail: { actorId, teamId, rows },
  }));
  function dispatch() {
    if (!current() || !subscriber || !snapshot) return;
    const target = targetId && snapshot.rows.find(row => row.id === targetId);
    targetId = undefined;
    subscriber({ version: snapshot.version, ...(target && { target }) });
  }

  async function check() {
    win.clearTimeout(timer);
    if (busy || !current() || win.document.hidden || win.navigator?.onLine === false) return;
    busy = true;
    try {
      const result = await read({ actorId, teamId, getAuthToken, signal });
      if (!current()) return;
      errors = 0;
      if (!snapshot || result.version >= snapshot.version) {
        snapshot = result;
        publish(snapshot.rows);
        dispatch();
      }
    } catch (error) {
      if (current() && [401, 403].includes(error.status)) return revoke();
      errors = Math.min(3, errors + 1);
    } finally {
      busy = false;
      if (current() && !win.document.hidden) {
        const delay = errors ? 10000 * 2 ** errors : subscriber ? 7000 : 15000;
        timer = win.setTimeout(check, delay);
      }
    }
  }
  win.document.addEventListener("visibilitychange", check, { signal });
  win.addEventListener("online", check, { signal });
  win.addEventListener("focus", check, { signal });
  win.addEventListener("platform:open-nutrition", ({ detail }) => {
    if (!current() || !snapshot?.rows.some(row => row.id === detail?.id)) return;
    targetId = detail.id;
    if (subscriber) dispatch();
    else if (openWorkspace() === false) targetId = undefined;
  }, { signal });
  void check();
  return {
    subscribeUpdates(handler) {
      subscriber = handler;
      queueMicrotask(dispatch);
      void check();
      return () => { if (subscriber === handler) subscriber = undefined; };
    },
    dispose() {
      controller.abort();
      win.clearTimeout(timer);
      snapshot = subscriber = targetId = undefined;
      publish([]);
    },
  };
}
