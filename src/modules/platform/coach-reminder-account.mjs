import { reminderKey } from "./coach-reminders.mjs";

// Only send opaque receipts. The same event in another account or team hashes differently.
async function digest(win, state, key) {
  const value = JSON.stringify(["bell-v1", state.userId, state.teamId, key]);
  const bytes = await win.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function canImport(key, today) {
  try {
    const [type, id, revision, eventId] = JSON.parse(key);
    if (type === "update") return id >= today && /^[a-f0-9]{64}$/.test(revision);
    if (type === "private") return typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
    // Old date-only keys are upgraded locally when their event first becomes visible.
    return Boolean(id) && (type === "task" || (type === "date" && id >= today && eventId));
  } catch { return false; }
}

export function createReminderAccount({ win, scope, history, today, onChange }) {
  let current;
  const store = () => win.platformAuthStore;
  const isCurrent = state => state === current && scope() === state.scope
    && store()?.getCurrentUser?.()?.id === state.userId;

  async function request(state, token, additions) {
    const response = await win.fetch("/api/notification-receipts?teamId=" + encodeURIComponent(state.localTeamId), {
      method: additions ? "POST" : "GET", credentials: "omit", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + token, ...(additions ? { "Content-Type": "application/json" } : {}) },
      ...(additions ? { keepalive: true, body: JSON.stringify({ teamId: state.teamId, receipts: additions }) } : {}),
    });
    const data = response.ok && await response.json();
    if (!isCurrent(state) || !data?.ok || data.userId !== state.userId || typeof data.teamId !== "string" || !data.teamId
      || (state.teamId && data.teamId !== state.teamId) || !Array.isArray(data.receipts)
      || !data.receipts.every(id => typeof id === "string" && /^[a-f0-9]{64}$/.test(id))) {
      throw new Error("Unconfirmed notification history");
    }
    state.teamId = data.teamId;
    state.remote = new Set(data.receipts);
    if (additions?.some(id => !state.remote.has(id))) throw new Error("Unconfirmed receipt");
  }

  async function reconcile(state, reload) {
    const token = await store().getAccessToken();
    if (!token || !isCurrent(state)) throw new Error("Account unavailable");
    // The same verified token must own both the read and any following write.
    if (reload || state.token !== token) {
      await request(state, token);
      state.token = token;
    }
    const date = today();
    const local = [...history.read(state.scope)].filter(key => canImport(key, date));
    const rows = state.rows;
    const keys = new Set([...local, ...rows.map(reminderKey)]);
    await Promise.all([...keys].map(async key => {
      if (!state.hashes.has(key)) state.hashes.set(key, await digest(win, state, key));
    }));
    if (!isCurrent(state)) return;
    const additions = local.map(key => state.hashes.get(key)).filter(id => !state.remote.has(id));
    for (let i = 0; i < additions.length; i += 256) {
      if (!isCurrent(state)) return;
      await request(state, token, additions.slice(i, i + 256));
    }
    if (!isCurrent(state)) return;
    const imported = history.unread(state.scope, rows).filter(row => state.remote.has(state.hashes.get(reminderKey(row))));
    if (imported.length) {
      history.acknowledge(state.scope, imported, date);
      state.changed = true;
    }
    state.lastRead = Date.now();
  }

  // Serialize local changes with refreshes. Local receipts survive failures and are
  // compared again on reconnect or the next sign-in, without a separate write queue.
  async function queue(reload = false) {
    const state = current;
    if (!state || !isCurrent(state)) return;
    state.dirty = true;
    state.reload ||= reload;
    if (state.running) return;
    state.running = true;
    win.clearTimeout(state.retry);
    try {
      while (state.dirty && isCurrent(state)) {
        const refresh = state.reload;
        state.dirty = state.reload = false;
        await reconcile(state, refresh);
      }
      state.failures = 0;
    } catch {
      state.token = null;
      if (isCurrent(state) && ++state.failures <= 2) {
        state.retry = win.setTimeout(() => {
          if (isCurrent(state)) void queue(true);
        }, state.failures * 30000);
      }
    } finally {
      state.running = false;
      if (isCurrent(state) && (state.waiting || state.changed)) {
        state.waiting = state.changed = false;
        onChange();
      }
    }
  }

  function reset() {
    if (current) win.clearTimeout(current.retry);
    current = null;
  }

  function observe(owner, rows) {
    if (current?.scope !== owner) reset();
    if (!owner) return false;
    if (!current) {
      const [userId, localTeamId] = JSON.parse(owner);
      const auth = store();
      if (!localTeamId || !auth?.getAccessToken || auth.isDevMode?.() || auth.getCurrentUser?.()?.id !== userId) return false;
      current = { scope: owner, userId, localTeamId, hashes: new Map(), failures: 0 };
    }
    const signature = JSON.stringify(rows.map(reminderKey));
    if (current.signature !== signature) {
      current.signature = signature;
      current.rows = rows;
      current.waiting = true;
      void queue();
    }
    return current.waiting;
  }

  function refresh() {
    if (!current) return onChange();
    if (!current.running) void queue(true);
  }
  win.addEventListener("focus", refresh);
  win.addEventListener("online", refresh);
  win.document.addEventListener("visibilitychange", () => {
    if (win.document.visibilityState === "visible") refresh();
  });
  win.addEventListener("platform:user-change", event => {
    if (!event.detail?.user || current?.userId !== event.detail.user.id) reset();
    queueMicrotask(onChange);
  });
  win.addEventListener("footballscience:central-state-ready", onChange);
  return {
    observe,
    push: () => queue(),
    checkOnOpen() {
      if (current && !current.running && Date.now() - current.lastRead > 15000) {
        current.waiting = true;
        void queue(true);
      }
    },
  };
}
