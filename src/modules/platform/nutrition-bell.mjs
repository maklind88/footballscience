import { platformDefaultTeamId } from "../../core/app-runtime-constants.mjs";
import { formatHomeDate } from "../home/home-season-dates.mjs";

const teamKey = id => id === "team-ncc-first" ? platformDefaultTeamId : id;

// Only Nutrition can grant access or confirm a read. Keep the bell snapshot
// in memory with only request keys and dates, never messages or meal plans.
export function createNutritionBell({ api, scope, onChange }) {
  const win = api.doc.defaultView;
  let snapshot;

  function current() {
    const owner = scope();
    const user = api.getUser();
    const auth = win.platformAuthStore;
    // getWorkspaces only includes Nutrition after its server assignment check.
    if (!owner || !user?.id || auth?.getCurrentUser?.()?.id !== user.id || auth.isDevMode?.() ||
        !api.getWorkspaces().some(workspace => workspace.id === "nutrition")) return;
    const team = teamKey(api.getTeam(user)?.id);
    const account = teamKey(user.teamId || user.team_id);
    const teamId = team && team !== platformDefaultTeamId ? team : account || team;
    if (!teamId) return;
    return { actorId: user.id, teamId, key: JSON.stringify([owner, account, user.role, user.organizationId, user.clubId]) };
  }

  function clear() {
    if (!snapshot) return;
    snapshot = undefined;
    onChange();
  }

  win.addEventListener("pagehide", clear);
  win.addEventListener("platform:user-change", () => {
    if (snapshot && snapshot.key !== current()?.key) clear();
  });
  win.addEventListener("platform:nutrition-notices", ({ detail }) => {
    if (!snapshot && !detail?.rows?.length) return;
    const access = current();
    if (!access) return clear();
    if (access.actorId !== detail?.actorId || access.teamId !== teamKey(detail.teamId)) {
      if (snapshot && snapshot.key !== access.key) clear();
      return;
    }
    const unique = new Map();
    for (const row of Array.isArray(detail.rows) ? detail.rows : []) {
      if (!row || typeof row.id !== "string" || !row.id || typeof row.date !== "string") continue;
      const date = formatHomeDate(row.date);
      if (!date) continue;
      unique.set(row.id, {
        id: row.id, type: "nutrition", kind: "nutrition-adjustment", sticky: true, priority: 0,
        title: "Nutrition · Adjustment requested", detail: date, icon: "meal", action: "Open request",
      });
    }
    if (!unique.size) return clear();
    const items = [...unique.values()];
    if (access.key === snapshot?.key && JSON.stringify(items) === JSON.stringify(snapshot.items)) return;
    snapshot = { key: access.key, items };
    onChange();
  });

  function rows() {
    if (snapshot && snapshot.key !== current()?.key) snapshot = undefined;
    return snapshot?.items || [];
  }

  function open(id) {
    if (rows().some(item => item.id === id)) {
      win.dispatchEvent(new CustomEvent("platform:open-nutrition", { detail: { id } }));
    }
  }
  return { rows, open };
}
