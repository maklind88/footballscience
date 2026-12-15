export const sidebarPinLimit = 3;

// Preserve the owner-only More entry and its module-managed reminder.
export function canPinSidebarItem(id) {
  return id !== "sdp" && id !== "home";
}

export function sidebarSections(workspaces) {
  const groups = new Map([
    ["Coaching", []], ["Squad & performance", []], ["Recruitment", []], ["Club", []],
  ]);
  for (const workspace of workspaces) {
    const id = workspace.id;
    let group = "Coaching";
    if (["player-profiles", "medical-team", "performance-room", "idp", "analysis-room"].includes(id)) group = "Squad & performance";
    if (["scouting", "transfer-room"].includes(id)) group = "Recruitment";
    if (["staff", "sdp", "admin"].includes(id)) group = "Club";
    groups.get(group).push(workspace);
  }
  return [...groups].filter(([, items]) => items.length);
}

export function createSidebarFavorites({ win, getCurrentUser, getActiveTeam }) {
  let key = "";
  let pins = [];
  let recent = [];

  function scope() {
    const userId = getCurrentUser?.()?.id;
    const teamId = userId && getActiveTeam?.()?.id;
    return userId && teamId ? "football-sidebar-pins-v1:" + JSON.stringify([userId, teamId]) : "";
  }

  function load(nextKey) {
    key = nextKey;
    pins = [];
    recent = [];
    if (!key) return;
    try {
      const stored = JSON.parse(win.localStorage.getItem(key));
      if (Array.isArray(stored)) pins = [...new Set(stored)];
    } catch {
      // Browser storage can be unavailable. Keep preferences in memory in that case.
    }
  }

  function toggle(id, allowed) {
    if (!key || key !== scope() || !canPinSidebarItem(id) || !allowed.some(item => item.id === id)) return false;
    if (pins.includes(id)) pins = pins.filter(item => item !== id);
    else if (pins.length < sidebarPinLimit) pins = [id, ...pins];
    else return false;
    try {
      win.localStorage.setItem(key, JSON.stringify(pins));
    } catch {
      // Continue with tab-local pins.
    }
    return true;
  }

  function arrange(primary, overflow, activeId) {
    const nextKey = scope();
    if (key !== nextKey) load(nextKey);
    const original = { primaryWorkspaces: primary, overflowWorkspaces: overflow };
    if (!key || !overflow.length) return original;
    const all = [...primary, ...overflow];
    const byId = new Map(all.map(item => [item.id, item]));
    const available = id => byId.has(id) && canPinSidebarItem(id);
    pins = pins.filter(available).slice(0, sidebarPinLimit);
    recent = [...new Set([activeId, ...recent])].filter(available).slice(0, 3);
    const primaryWorkspaces = [
      ...pins.map(id => byId.get(id)),
      ...primary.filter(item => !pins.includes(item.id)),
    ].slice(0, Math.max(primary.length, pins.length));
    return {
      primaryWorkspaces,
      overflowWorkspaces: all.filter(item => !primaryWorkspaces.includes(item)),
      favorites: {
        pins, all,
        recent: recent.filter(id => id !== activeId).slice(0, 2).map(id => byId.get(id)),
      },
    };
  }

  return { arrange, toggle };
}
