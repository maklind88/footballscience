export const sidebarPinLimit = 3;

// Preserve the owner-only More entry and its module-managed reminder.
export function canPinSidebarItem(id) {
  return !["sdp", "season-review", "skunks", "home", "nutrition"].includes(id);
}

export function sidebarSections(workspaces) {
  const groups = new Map([
    ["Coaching", []], ["Squad & performance", []], ["Recruitment", []], ["Club", []],
  ]);
  for (const workspace of workspaces) {
    const id = workspace.id;
    let group = "Coaching";
    if (["player-profiles", "academy", "medical-team", "nutrition", "performance-room", "idp", "analysis-room"].includes(id)) group = "Squad & performance";
    if (["scouting", "transfer-room"].includes(id)) group = "Recruitment";
    if (["staff", "sdp", "season-review", "admin"].includes(id)) group = "Club";
    groups.get(group).push(workspace);
  }
  return [...groups].filter(([, items]) => items.length);
}

function applyChanges(saved, changes) {
  let next = saved;
  for (const { id, pinned } of changes) {
    next = next.filter(pin => pin !== id);
    if (pinned) next = [id, ...next].slice(0, sidebarPinLimit);
  }
  return next;
}

function samePins(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function createSidebarFavorites({ win, getCurrentUser, getActiveTeam, readAccount, onChange = () => {} }) {
  let current;
  let pins = [];
  let recent = [];

  function scope() {
    const userId = getCurrentUser?.()?.id;
    const teamId = userId && getActiveTeam?.()?.id;
    if (!userId || !teamId) return null;
    return { userId, teamId, key: "football-sidebar-pins-v1:" + JSON.stringify([userId, teamId]) };
  }

  function load(owner) {
    current = owner && { ...owner, pending: [], running: false, failed: false };
    pins = [];
    recent = [];
    if (!current) return;
    try {
      const stored = JSON.parse(win.localStorage.getItem(current.key));
      // v1 arrays are also the local fallback for a confirmed account save.
      if (Array.isArray(stored)) pins = stored;
      else if (Array.isArray(stored?.pins) && Array.isArray(stored.pending)) {
        pins = stored.pins;
        current.pending = stored.pending.filter(edit => typeof edit?.id === "string" && typeof edit.pinned === "boolean");
      }
    } catch {
      // Browser storage can be unavailable. Keep preferences in memory in that case.
    }
  }

  function cache() {
    const value = current.pending.length ? { pins, pending: current.pending } : pins;
    try { win.localStorage.setItem(current.key, JSON.stringify(value)); } catch { /* tab-local */ }
  }

  const isCurrent = state => state === current && state.key === scope()?.key;
  const visible = list => [...new Set(list)].filter(id => current.allowed.has(id)).slice(0, sidebarPinLimit);

  async function refresh() {
    const state = current;
    if (!readAccount || !state?.allowed?.size || state.running || !isCurrent(state)) return;
    state.running = true;
    try {
      do {
        const account = await readAccount(state);
        if (!isCurrent(state) || !account) return;
        // Replay only intentional edits on top of the current account list.
        // Missing permits first-time import. A saved [] means explicitly cleared.
        const batch = state.pending;
        const base = account.pins === undefined ? pins : visible(account.pins);
        const next = applyChanges(base, batch);
        const needsSave = account.pins === undefined ? next.length > 0 || batch.length > 0
          : batch.length > 0 && !samePins(next, base);
        if (needsSave) await account.save(next, () => isCurrent(state) && next.every(id => state.allowed.has(id)));
        if (!isCurrent(state)) return;
        state.pending = state.pending.filter(edit => !batch.includes(edit));
        const updated = visible(applyChanges(next, state.pending));
        const changed = !samePins(updated, pins);
        const redraw = state.failed || changed || (batch.length && !state.pending.length);
        state.failed = false;
        pins = updated;
        if (changed || batch.length) cache();
        if (redraw) onChange();
      } while (state.pending.length && isCurrent(state));
    } catch {
      if (isCurrent(state) && !state.failed) {
        state.failed = true;
        onChange();
      }
    } finally {
      state.running = false;
    }
  }

  function toggle(id, allowed) {
    if (!current || !isCurrent(current) || !current.allowed?.has(id) || !allowed.some(item => item.id === id)) return false;
    const edit = { id, pinned: !pins.includes(id) };
    if (edit.pinned && pins.length >= sidebarPinLimit) return false;
    pins = applyChanges(pins, [edit]);
    if (readAccount && !win?.platformAuthStore?.isDevMode?.()) {
      current.pending = [...current.pending.filter(item => item.id !== id), edit];
    }
    cache();
    void refresh();
    return true;
  }

  function arrange(primary, overflow, activeId) {
    const owner = scope();
    if (current?.key !== owner?.key) load(owner);
    const original = { primaryWorkspaces: primary, overflowWorkspaces: overflow };
    if (!current) return original;
    if (!overflow.length) {
      if (current.allowed) load(null);
      return original;
    }
    const all = [...primary, ...overflow];
    const byId = new Map(all.map(item => [item.id, item]));
    const available = id => byId.has(id) && canPinSidebarItem(id);
    const first = !current.allowed;
    current.allowed = new Set([...byId.keys()].filter(available));
    current.pending = current.pending.filter(edit => available(edit.id));
    pins = visible(pins);
    if (first) void refresh();
    recent = [...new Set([activeId, ...recent])].filter(available).slice(0, 3);
    // Keep Squad Room ahead of pins, even on accounts that already pinned it.
    const priority = new Set([
      ...primary.filter(item => item.id === "player-profiles"),
      ...pins.map(id => byId.get(id)),
    ]);
    const primaryWorkspaces = [...priority, ...primary.filter(item => !priority.has(item))]
      .slice(0, Math.max(primary.length, priority.size));
    return {
      primaryWorkspaces,
      overflowWorkspaces: all.filter(item => !primaryWorkspaces.includes(item)),
      favorites: {
        pins, all, syncFailed: current.failed, pending: current.pending.length > 0,
        recent: recent.filter(id => id !== activeId).slice(0, 2).map(id => byId.get(id)),
      },
    };
  }

  return { arrange, toggle, refresh, reset: () => load(null) };
}
